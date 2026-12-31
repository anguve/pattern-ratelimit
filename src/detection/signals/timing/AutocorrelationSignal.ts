import type { DetectionConfig } from '../../../core/types';
import { maxAutocorrelation } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import { ascending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Noisy cycles: maximum sample autocorrelation `r_k` of the interval series.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class AutocorrelationSignal implements SignalDetector {
  readonly name = 'autocorrelation';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const acf = maxAutocorrelation(features.deltas, config.autocorrelation.maxLag);
    return {
      score: ascending(acf.value, config.autocorrelation.threshold),
      metrics: { maxAutocorrelation: acf.value, autocorrelationLag: acf.lag },
    };
  }
}
