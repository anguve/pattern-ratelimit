import type { DetectionConfig } from '../../../core/types';
import { clamp } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import { ascending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Computes the "24/7 activity" ratio from the list of active epoch hours:
 * `ratio = distinctActiveHours / (lastHour − firstHour + 1)`.
 *
 * @param activeHours - Ascending distinct epoch hours.
 * @returns The ratio and the observed span in hours.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function activeHourRatio(activeHours: readonly number[]): { ratio: number; observedHours: number } {
  if (activeHours.length === 0) return { ratio: 0, observedHours: 0 };
  const first = activeHours[0] ?? 0;
  const last = activeHours[activeHours.length - 1] ?? 0;
  const observedHours = last - first + 1;
  return { ratio: clamp(activeHours.length / observedHours), observedHours };
}

/**
 * Clients that never sleep: activity in (almost) every hour of the observed span.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class ContinuitySignal implements SignalDetector {
  readonly name = 'continuity';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const hours = activeHourRatio(features.activeHours);
    const { humanMaxRatio, minObservedHours } = config.continuity;
    return {
      score: hours.observedHours >= minObservedHours ? ascending(hours.ratio, humanMaxRatio) : 0,
      metrics: { activeHourRatio: hours.ratio, observedHours: hours.observedHours },
    };
  }
}
