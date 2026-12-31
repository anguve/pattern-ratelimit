import type { DetectionConfig } from '../../../core/types';
import { sampleEntropy } from '../../../math/complexity';
import type { FeatureSet } from '../../features';
import { descending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Self-repetition: low `SampEn(m, r)` of `ln Δ` (Richman & Moorman, 2000).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class SampleEntropySignal implements SignalDetector {
  readonly name = 'sampleEntropy';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const { dimension, tolerance, minMatches, regularBelow, humanAbove } = config.sampleEntropy;
    const value = sampleEntropy(features.logDeltas, dimension, tolerance, minMatches);
    return { score: descending(value, regularBelow, humanAbove), metrics: { sampleEntropy: value } };
  }
}
