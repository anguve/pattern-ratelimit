/**
 * Strategy that merges per-signal scores into one probability.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface ScoreFusion {
  /**
   * @param scores - Signal scores in `[0, 1]`.
   * @param weights - Matching weights in `[0, 1]`.
   * @returns Combined score in `[0, 1]`.
   */
  combine(scores: readonly number[], weights: readonly number[]): number;
}
