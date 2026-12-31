import type { RateLimitConfig, StrikeState } from '../core/types';

/**
 * Decides how long a client stays blocked and when its record is forgiven.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface BlockPolicy {
  /** Forgets past strikes when appropriate (called on every request). */
  decay(state: StrikeState, now: number): void;
  /** Registers a strike, sets `blockedUntil` and returns the block duration (ms). */
  strike(state: StrikeState, now: number): number;
}

/**
 * Exponential back-off: `duration = min(base · 2^(strikes − 1), max)`.
 * Strikes are forgotten after `strikeDecayMs` without incidents, so a bot that
 * resumes its pattern after a block is punished twice as hard each time.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class ExponentialBackoffPolicy implements BlockPolicy {
  /**
   * Creates the policy.
   *
   * @param config - Block durations and strike decay.
   */
  constructor(
    private readonly config: Pick<
      RateLimitConfig,
      'blockDurationMs' | 'maxBlockDurationMs' | 'strikeDecayMs'
    >,
  ) {}

  /**
   * Resets the strike count once `strikeDecayMs` passed since the last strike.
   *
   * @param state - Client state (mutated).
   * @param now - Current epoch ms.
   */
  decay(state: StrikeState, now: number): void {
    if (state.strikes > 0 && now - state.lastStrikeAt > this.config.strikeDecayMs) state.strikes = 0;
  }

  /**
   * Adds a strike and blocks for `blockDurationMs · 2^(strikes − 1)`, capped.
   *
   * @param state - Client state (mutated).
   * @param now - Current epoch ms.
   * @returns The block duration in ms.
   */
  strike(state: StrikeState, now: number): number {
    state.strikes += 1;
    state.lastStrikeAt = now;
    const duration = Math.min(
      this.config.blockDurationMs * 2 ** (state.strikes - 1),
      this.config.maxBlockDurationMs,
    );
    state.blockedUntil = now + duration;
    return duration;
  }
}
