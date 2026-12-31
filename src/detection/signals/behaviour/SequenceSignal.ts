import type { DetectionConfig } from '../../../core/types';
import {
  canonicalRotation,
  detectSequenceCycle,
  phaseRhythmCv,
  type SequenceCycle,
} from '../../../math/sequences';
import { clamp } from '../../../math/statistics';
import { hashRoute } from '../../../shared/hash';
import type { FeatureSet } from '../../features';
import { ascending, descending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Repeated request sequences: the client makes request A, then B (then C…),
 * and repeats that same unit over and over — `GET /a → POST /b → GET /a →
 * POST /b…` — even when each individual wait looks human.
 *
 * 1. **Route cycle**: lag-`p` self-matching of the route sequence, corrected
 *    for chance (`κ = (match − q)/(1 − q)`), mapped from `minExcess` to 1 and
 *    scaled by the repetitions observed (`reps / minRepetitions`, capped).
 * 2. **Rhythm**: per-step coefficient of variation of the wait before each
 *    step of the unit (same pause before the same request ⇒ CV ≈ 0).
 * 3. **Persistence**: very long, near-exact runs of a unit of 3+ steps
 *    (`fullRepetitions`, match ratio above `exactMatchRatio`). Two-step loops
 *    are excluded: humans browsing list ↔ detail produce them too.
 * 4. **Shared script**: other IPs repeating the same unit (rotation-invariant
 *    fingerprint in the shared registry).
 *
 * `score = cycle · (base + (1 − base) · max(rhythm, persistence, shared))`,
 * where `base` keeps a pure route loop with random timing at `challenge`
 * level and the extra evidence pushes it to `block`.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class SequenceSignal implements SignalDetector {
  readonly name = 'sequence';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const options = config.sequence;
    const { routes } = features;
    // Analyse both `METHOD /path` and path-only tokens: a bot rotating methods on
    // the same loop (POST /a, PUT /a, PATCH /a → GET /b) breaks the first, not the second.
    const cycle = strongest(
      detectSequenceCycle(routes, options),
      detectSequenceCycle(features.paths, options),
    );
    if (!cycle) return { score: 0, metrics: emptyMetrics() };

    const strength =
      ascending(cycle.excess, cycle.period < 3 ? options.minExcessTwoStep : options.minExcess) *
      clamp(cycle.repetitions / (2 * options.minRepetitions));
    const rhythmCv = phaseRhythmCv(alignedDeltas(features.timestamps, routes.length), cycle.period);
    const rhythm = Number.isFinite(rhythmCv)
      ? descending(rhythmCv, options.regularRhythmCv, options.humanRhythmCv)
      : 0;
    // Long runs only count when the repetition is near-exact, and never for 2-step
    // loops: a person going back and forth between a list and a detail page produces
    // exactly A → B → A → B. Those stay at challenge unless the waits or other IPs agree.
    const persistence =
      cycle.period < 3
        ? 0
        : clamp(
            (cycle.repetitions - 2 * options.minRepetitions) /
              (options.fullRepetitions - 2 * options.minRepetitions),
          ) * ascending(cycle.matchRatio, options.exactMatchRatio);
    const shared =
      features.sequenceClients > 1
        ? clamp((features.sequenceClients - 1) / (config.coordination.clientsForFullScore - 1))
        : 0;
    const evidence = Math.max(rhythm, persistence, shared);
    const score = strength * (options.baseScore + (1 - options.baseScore) * evidence);

    return {
      score,
      metrics: {
        sequencePeriod: cycle.period,
        sequenceMatchRatio: cycle.matchRatio,
        sequenceRepetitions: cycle.repetitions,
        sequenceRhythmCv: Number.isFinite(rhythmCv) ? rhythmCv : null,
        sequenceFingerprint: strength >= 0.5 ? hashRoute(canonicalRotation(cycle.unit)) : null,
        sequenceClients: Math.max(1, features.sequenceClients),
      },
    };
  }
}

/** The cycle with the larger chance-corrected excess. */
function strongest<T>(a: SequenceCycle<T> | null, b: SequenceCycle<T> | null): SequenceCycle<T> | null {
  if (!a) return b;
  if (!b) return a;
  return b.excess > a.excess ? b : a;
}

/** Waits preceding each of the last `count` requests (routes are the tail of the timestamps). */
function alignedDeltas(timestamps: readonly number[], count: number): number[] {
  const offset = timestamps.length - count;
  return Array.from({ length: count }, (_, i) => {
    const index = offset + i;
    const current = timestamps[index];
    const previous = timestamps[index - 1];
    return index >= 1 && current !== undefined && previous !== undefined ? current - previous : Number.NaN;
  });
}

/**
 * @returns Metrics reported when no request sequence is found.
 */
function emptyMetrics() {
  return {
    sequencePeriod: 0,
    sequenceMatchRatio: 0,
    sequenceRepetitions: 0,
    sequenceRhythmCv: null,
    sequenceFingerprint: null,
    sequenceClients: 1,
  };
}
