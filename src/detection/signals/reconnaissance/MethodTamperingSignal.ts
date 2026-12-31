import type { DetectionConfig } from '../../../core/types';
import { clamp } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * HTTP method tampering and enumeration: the same path requested with many
 * different methods (GET, POST, PUT, DELETE, PATCH… on `/api/users`) looking
 * for one that is not protected, or methods a normal client never sends
 * (`TRACE`, `TRACK`, `PROPFIND`, `DEBUG`, made-up verbs).
 *
 * `score = 1 − (1 − unusual)(1 − enumeration)` with
 * `unusual = 1 − base^requests` and
 * `enumeration = enumeratedPaths / pathsForFullScore`.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class MethodTamperingSignal implements SignalDetector {
  readonly name = 'methodTampering';
  readonly immediate = true;

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const { unusualRequests, enumeratedPaths, maxMethodsPerPath } = features.methods;
    const unusual = unusualRequests > 0 ? 1 - config.methods.unusualBase ** unusualRequests : 0;
    const enumeration = clamp(enumeratedPaths / config.methods.pathsForFullScore);
    return {
      score: 1 - (1 - unusual) * (1 - enumeration),
      metrics: { unusualMethods: unusualRequests, enumeratedPaths, maxMethodsPerPath },
    };
  }
}
