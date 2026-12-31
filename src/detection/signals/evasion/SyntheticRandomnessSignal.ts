import type { DetectionConfig } from '../../../core/types';
import {
  burstiness,
  exponentialFitDistance,
  memoryCoefficient,
  uniformFitDistance,
} from '../../../math/distribution';
import { clamp } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import { descending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Bots that fake randomness with a textbook generator: Kolmogorov–Smirnov fit to
 * a uniform (`random(a, b)`) or exponential (Poisson) distribution, gated by the
 * absence of human memory (`|M| ≈ 0`, Goh–Barabási) and by sample size. The
 * exponential test overlaps with some humans, so its contribution is capped by
 * `randomness.exponentialMaxScore` (it can trigger a challenge, never a block alone).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class SyntheticRandomnessSignal implements SignalDetector {
  readonly name = 'syntheticRandomness';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const rnd = config.randomness;
    const uniformFit = uniformFitDistance(features.deltas);
    const exponentialFit = exponentialFitDistance(features.deltas);
    const memory = memoryCoefficient(features.logDeltas);
    const memoryless = descending(Math.abs(memory), rnd.memorylessBelow, rnd.memoryAbove);
    const sampleGate = clamp((features.samples - rnd.minSamples) / (rnd.fullSamples - rnd.minSamples));
    const uniformScore = descending(uniformFit, rnd.uniformFitBelow, rnd.uniformNoFitAbove);
    const exponentialScore =
      rnd.exponentialMaxScore *
      descending(exponentialFit, rnd.exponentialFitBelow, rnd.exponentialNoFitAbove);
    return {
      score: memoryless * sampleGate * Math.max(uniformScore, exponentialScore),
      metrics: { uniformFit, exponentialFit, memory, burstiness: burstiness(features.deltas) },
    };
  }
}
