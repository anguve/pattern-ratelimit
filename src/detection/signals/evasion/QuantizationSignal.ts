import type { DetectionConfig } from '../../../core/types';
import { quantizationTest, significanceScore } from '../../../math/circular';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Randomised bots that `sleep(randint(a, b))`: Rayleigh test of `Δ mod 1 s` and
 * `t mod 1 s`. Requires a millisecond-precise clock (disable with
 * `quantization.enabled = false` otherwise).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class QuantizationSignal implements SignalDetector {
  readonly name = 'quantization';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    if (!config.quantization.enabled) return { score: 0, metrics: { quantization: null } };
    const result = quantizationTest([features.deltas, features.timestamps], config.quantization.moduliMs);
    if (!result) return { score: 0, metrics: { quantization: null } };
    return {
      score: significanceScore(
        result.adjustedPValue,
        config.phase.significance,
        config.phase.fullSignificance,
      ),
      metrics: { quantization: result },
    };
  }
}
