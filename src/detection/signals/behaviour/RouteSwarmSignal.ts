import type { DetectionConfig } from '../../../core/types';
import { clamp } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Distributed attack on one endpoint: many IPs, each making only a few
 * requests, all fixated on the same route (credential stuffing against
 * `POST /login`, card testing against `POST /checkout`…). Each IP alone looks
 * harmless; together they are a swarm.
 * `score = (clients − 1) / (clientsForFullScore − 1)`.
 *
 * It is *immediate* because swarm members rarely send enough requests for the
 * timing detectors to reach confidence.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class RouteSwarmSignal implements SignalDetector {
  readonly name = 'routeSwarm';
  readonly immediate = true;

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const { focusedRoute } = features.routeFocus;
    const clients = focusedRoute ? Math.max(1, features.routeSwarmClients) : 0;
    const score = clients > 1 ? clamp((clients - 1) / (config.routeSwarm.clientsForFullScore - 1)) : 0;
    return { score, metrics: { routeSwarmClients: clients, focusedRoute } };
  }
}
