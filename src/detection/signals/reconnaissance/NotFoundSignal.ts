import type { DetectionConfig } from '../../../core/types';
import type { FeatureSet } from '../../features';
import { descending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Route scanning: the client asks for many **distinct** routes the application
 * does not have (404/405/410). The proportion is judged by its Wilson lower
 * bound, so the evidence must grow with the sample: 1 broken link out of 3
 * pages is ignored, 10 unknown routes out of 10 is a scan.
 * `score = (lowerBound − humanRate) / (scannerRate − humanRate)`.
 *
 * Requires response statuses (the middleware reports them automatically, or
 * call `BotGuard#recordResponse`).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class NotFoundSignal implements SignalDetector {
  readonly name = 'notFound';
  readonly immediate = true;

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const { ratio, lowerBound } = features.notFound;
    const { humanRate, scannerRate } = config.scanning;
    return {
      score: 1 - descending(lowerBound, humanRate, scannerRate),
      metrics: { notFoundRatio: ratio, notFoundLowerBound: lowerBound },
    };
  }
}
