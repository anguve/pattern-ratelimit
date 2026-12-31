import type { DetectionConfig } from '../../../core/types';
import { markovPredictability } from '../../../math/complexity';
import type { FeatureSet } from '../../features';
import { ascending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Scripted sequences: first-order Markov predictability `1 − H(Xₜ|Xₜ₋₁)/H(Xₜ)`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class PredictabilitySignal implements SignalDetector {
  readonly name = 'predictability';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const value = markovPredictability(features.symbols, config.predictability.samplesPerCell);
    return {
      score: ascending(value, config.predictability.humanBelow),
      metrics: { markovPredictability: value },
    };
  }
}
