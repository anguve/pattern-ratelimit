import type { DetectionConfig } from '../../../core/types';
import type { FeatureSet } from '../../features';
import { ascending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * A client that keeps hitting the same route (e.g. only `POST /login` or a
 * single search endpoint), however human its timing looks. Real users move
 * around the application. `score = (topShare − focusShare) / (1 − focusShare)`
 * once at least `routeFocus.minRoutes` routes were seen.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class RouteFocusSignal implements SignalDetector {
  readonly name = 'routeFocus';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const { topShare, considered, focusedRoute } = features.routeFocus;
    const score =
      considered >= config.routeFocus.minRoutes ? ascending(topShare, config.routeFocus.focusShare) : 0;
    return { score, metrics: { topRouteShare: topShare, focusedRoute } };
  }
}
