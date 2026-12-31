import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Repeating cycle of intervals (`Δᵢ ≈ Δᵢ₋ₚ`), e.g. 5 s → 1 min → 2 min → repeat.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class PeriodicitySignal implements SignalDetector {
  readonly name = 'periodicity';

  /**
   * @param features - Shared features.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet): SignalResult {
    return { score: features.cycleStrength, metrics: { cycle: features.cycle } };
  }
}
