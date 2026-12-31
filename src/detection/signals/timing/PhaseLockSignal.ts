import type { DetectionConfig } from '../../../core/types';
import { scanPhaseLocking, significanceScore } from '../../../math/circular';
import { median } from '../../../math/statistics';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Clock-driven bots (cron / setInterval) even when they skip beats: Rayleigh test
 * of phase locking around the median interval (and the cycle length),
 * Bonferroni-corrected for the number of periods searched.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class PhaseLockSignal implements SignalDetector {
  readonly name = 'phaseLock';

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const candidates = [median(features.deltas)];
    if (features.cycle && features.cycle.period > 1 && features.cycleStrength > 0) {
      candidates.push(features.cycle.template.reduce((sum, value) => sum + value, 0));
    }
    const result = scanPhaseLocking(features.timestamps, candidates, config.phase);
    if (!result) return { score: 0, metrics: { phaseLock: null } };
    return {
      score: significanceScore(
        result.adjustedPValue,
        config.phase.significance,
        config.phase.fullSignificance,
      ),
      metrics: {
        phaseLock: {
          periodMs: result.periodMs,
          resultantLength: result.resultantLength,
          adjustedPValue: result.adjustedPValue,
        },
      },
    };
  }
}
