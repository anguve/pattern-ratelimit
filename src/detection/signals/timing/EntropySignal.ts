import type { DetectionConfig } from '../../../core/types';
import { normalizedIntervalEntropy } from '../../../math/patterns';
import { clamp } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Few distinct delays: `score = 1 − H/Hmax` of the log-binned intervals (Shannon entropy).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class EntropySignal implements SignalDetector {
  readonly name = 'entropy';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const normalizedEntropy = normalizedIntervalEntropy(
      features.deltas,
      config.binsPerOctave,
      config.entropyReferenceBins,
    );
    return { score: clamp(1 - normalizedEntropy), metrics: { normalizedEntropy } };
  }
}
