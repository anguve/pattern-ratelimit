import { clamp } from '../../math/statistics';

/**
 * "Lower is more bot-like" linear scale: `≤ low → 1`, `≥ high → 0`.
 *
 * @param value - Measured value.
 * @param low - Value mapped to 1.
 * @param high - Value mapped to 0.
 * @returns Score in `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function descending(value: number, low: number, high: number): number {
  return clamp((high - value) / (high - low));
}

/**
 * "Higher is more bot-like" linear scale: `≤ low → 0`, `1 → 1`.
 *
 * @param value - Measured value in `[0, 1]`.
 * @param low - Value mapped to 0.
 * @returns Score in `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function ascending(value: number, low: number): number {
  return clamp((value - low) / (1 - low));
}
