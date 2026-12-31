import type { DetectionConfig } from '../../../core/types';
import { clamp, coefficientOfVariation, mean } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Metronome timing: `score = 1 − CV / maxHumanCv`, with `CV = σ/μ` of the intervals.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class RegularitySignal implements SignalDetector {
  readonly name = 'regularity';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const cv = coefficientOfVariation(features.deltas);
    return {
      score: clamp(1 - cv / config.maxHumanCv),
      metrics: { coefficientOfVariation: cv, meanIntervalMs: mean(features.deltas) },
    };
  }
}
