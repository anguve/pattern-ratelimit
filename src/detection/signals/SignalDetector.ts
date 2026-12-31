import type { DetectionConfig, PatternMetrics } from '../../core/types';
import type { FeatureSet } from '../features';

/**
 * Output of a single detector.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface SignalResult {
  /** Bot-likeness in `[0, 1]`. */
  score: number;
  /** Metrics the detector wants to expose in the analysis. */
  metrics?: Partial<PatternMetrics>;
}

/**
 * Strategy contract for one behavioural signal (Open/Closed principle: add a
 * new detector by implementing this interface; the analyzer never changes).
 *
 * @example
 * ```ts
 * const nightOwl: SignalDetector = {
 *   name: 'nightOwl',
 *   weight: 0.4,
 *   evaluate: (features) => ({ score: scoreNightActivity(features.timestamps) }),
 * };
 * new BotGuard({ detectors: [...createDefaultDetectors(), nightOwl] });
 * ```
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface SignalDetector {
  /** Unique signal name; used as key in `analysis.signals` and `config.weights`. */
  readonly name: string;
  /** Weight used when `config.weights` has no entry for `name`. Default `1`. */
  readonly weight?: number;
  /**
   * Immediate detectors run from the very first request and are not scaled by
   * the sample-size confidence (e.g. a request to `/.env` is suspicious on its
   * own). They must apply their own small-sample guards. Default `false`.
   */
  readonly immediate?: boolean;
  /** Computes the signal from the shared features. Must be pure and never throw. */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult;
}
