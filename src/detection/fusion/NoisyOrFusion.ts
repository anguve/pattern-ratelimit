import { noisyOr } from '../../math/patterns';
import type { ScoreFusion } from './ScoreFusion';

/**
 * Weighted noisy-OR fusion `P = 1 − Π (1 − wᵢ sᵢ)`: one strong signal is
 * enough, because a bot only needs to give itself away in one dimension.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class NoisyOrFusion implements ScoreFusion {
  /**
   * @param scores - Signal scores.
   * @param weights - Signal weights.
   * @returns `1 − Π (1 − wᵢ sᵢ)`.
   */
  combine(scores: readonly number[], weights: readonly number[]): number {
    return noisyOr(scores, weights);
  }
}
