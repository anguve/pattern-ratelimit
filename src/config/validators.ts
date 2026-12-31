/**
 * Small assertion helpers used to validate configuration.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

export function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive integer (received ${String(value)})`);
  }
}

/**
 * Asserts a finite number `> 0`.
 *
 * @param name - Option name for the error message.
 * @param value - Value to check.
 * @throws {RangeError} When the value is not positive.
 */
export function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive number (received ${String(value)})`);
  }
}

/**
 * Asserts a finite number within `[0, 1]`.
 *
 * @param name - Option name for the error message.
 * @param value - Value to check.
 * @throws {RangeError} When the value is outside `[0, 1]`.
 */
export function assertUnit(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be within [0, 1] (received ${String(value)})`);
  }
}

/**
 * Asserts `0 ≤ low < high`, both finite.
 *
 * @param name - Option name for the error message.
 * @param low - Lower bound.
 * @param high - Upper bound.
 * @throws {RangeError} When the bounds are not ordered.
 */
export function assertRange(name: string, low: number, high: number): void {
  if (!Number.isFinite(low) || !Number.isFinite(high) || low < 0 || low >= high) {
    throw new RangeError(`${name}: lower bound must be >= 0 and below the upper bound`);
  }
}
