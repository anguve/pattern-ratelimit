import type { DetectionConfig } from '../../../core/types';
import type { FeatureSet } from '../../features';
import type { SignalDetector, SignalResult } from '../SignalDetector';

/**
 * Vulnerability probing: requests to paths that have nothing to do with the
 * application (`/.env`, `/.git/config`, `/wp-admin`, `/phpmyadmin`, `../`…).
 * Each probe is independent evidence: `score = 1 − base^probes`
 * (default base `0.35`: one probe ⇒ challenge, three ⇒ block).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class ProbingSignal implements SignalDetector {
  readonly name = 'probing';
  readonly immediate = true;

  /**
   * @param features - Shared features.
   * @param config - Detector configuration.
   * @returns The signal score and its metrics.
   */
  evaluate(features: FeatureSet, config: DetectionConfig): SignalResult {
    const probes = features.probeHits;
    return {
      score: probes > 0 ? 1 - config.scanning.probeBase ** probes : 0,
      metrics: { probeHits: probes },
    };
  }
}
