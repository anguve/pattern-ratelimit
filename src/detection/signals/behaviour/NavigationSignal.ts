import type { DetectionConfig } from '../../../core/types';
import { markovPredictability, normalizedLempelZiv } from '../../../math/complexity';
import type { FeatureSet } from '../../features';
import { ascending, descending } from '../scales';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Scripted navigation (e.g. /login → /search → /item → repeat), even with
 * human-like timing: Markov predictability and Lempel–Ziv complexity of the
 * hashed route sequence. Needs several distinct routes, so a user refreshing a
 * single page is never flagged by this signal.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class NavigationSignal implements SignalDetector {
  readonly name = 'navigation';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const { routes } = features;
    const distinctRoutes = new Set(routes).size;
    if (distinctRoutes < config.navigation.minDistinctRoutes || routes.length <= config.minSamples) {
      return { score: 0, metrics: { distinctRoutes } };
    }
    const predictability = ascending(markovPredictability(routes, config.predictability.samplesPerCell), 0.6);
    const lowComplexity = descending(
      normalizedLempelZiv(routes),
      config.complexity.regularBelow,
      config.complexity.humanAbove,
    );
    return { score: Math.max(predictability, lowComplexity), metrics: { distinctRoutes } };
  }
}
