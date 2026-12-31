import type { DetectionConfig } from '../../../core/types';
import { clamp } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Distributed attacks: several clients (IPs) share the same timing fingerprint.
 * `score = (clients − 1) / (clientsForFullScore − 1)`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class CoordinationSignal implements SignalDetector {
  readonly name = 'coordination';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const clients = features.fingerprint ? Math.max(1, features.coordinatedClients) : 0;
    const score = clients > 1 ? clamp((clients - 1) / (config.coordination.clientsForFullScore - 1)) : 0;
    return { score, metrics: { fingerprint: features.fingerprint, coordinatedClients: clients } };
  }
}
