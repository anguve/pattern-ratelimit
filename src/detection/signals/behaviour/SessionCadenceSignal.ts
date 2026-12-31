import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Attacks in bursts on a regular, non-human schedule (e.g. every 2 h).
 * Daily and weekly rhythms are ignored because people have them too.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class SessionCadenceSignal implements SignalDetector {
  readonly name = 'sessionCadence';

  /**
   * @param features - Shared features.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet): SignalResult {
    return {
      score: features.sessions.cadence,
      metrics: { sessionCount: features.sessions.sessionCount },
    };
  }
}
