import type { DetectionConfig } from '../../../core/types';
import { normalizedLempelZiv } from '../../../math/complexity';
import type { FeatureSet } from '../../features';
import { descending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Hidden structure of any length (e.g. a 25-step script): low entropy-normalised
 * Lempel–Ziv complexity of the symbolised intervals.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class ComplexitySignal implements SignalDetector {
  readonly name = 'complexity';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const lempelZiv = normalizedLempelZiv(features.symbols);
    return {
      score: descending(lempelZiv, config.complexity.regularBelow, config.complexity.humanAbove),
      metrics: { lempelZiv },
    };
  }
}
