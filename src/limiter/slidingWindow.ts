import type { WindowState } from '../core/types';

/** Result of registering one hit in the sliding window. */
export interface SlidingWindowResult {
  /** Updated window state (a new object; the input is not mutated). */
  state: WindowState;
  /** Weighted request estimate for the trailing window. */
  estimate: number;
  /** Epoch ms when the current fixed window ends. */
  resetAt: number;
}

/**
 * Registers a hit using the sliding-window-counter approximation:
 *
 * `estimate = previous · (1 − elapsed / windowMs) + current`
 *
 * It needs O(1) memory per client (two counters) yet avoids the burst at the
 * boundary that plain fixed windows allow.
 *
 * @param state - Previous window state, or `undefined` for a new client.
 * @param now - Current epoch ms.
 * @param windowMs - Window length in ms.
 * @returns The updated state, the estimate and the reset time.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function slidingWindowHit(
  state: WindowState | undefined,
  now: number,
  windowMs: number,
): SlidingWindowResult {
  const currentStart = Math.floor(now / windowMs) * windowMs;
  let next: WindowState;

  if (!state || currentStart - state.start > windowMs) {
    next = { start: currentStart, current: 0, previous: 0 };
  } else if (currentStart - state.start === windowMs) {
    next = { start: currentStart, current: 0, previous: state.current };
  } else if (currentStart === state.start) {
    next = { ...state };
  } else {
    // Clock moved backwards (multi-instance skew): keep counting in the stored window.
    next = { ...state };
  }

  next.current += 1;
  const elapsed = Math.min(1, Math.max(0, (now - next.start) / windowMs));
  const estimate = next.previous * (1 - elapsed) + next.current;
  return { state: next, estimate, resetAt: next.start + windowMs };
}
