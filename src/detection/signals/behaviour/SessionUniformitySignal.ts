import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Bursts that always contain about the same number of requests.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class SessionUniformitySignal implements SignalDetector {
  readonly name = 'sessionUniformity';

  /**
   * @param features - Shared features.
   * @returns The signal score.
   */
  evaluate(features: FeatureSet): SignalResult {
    return { score: features.sessions.uniformity };
  }
}
