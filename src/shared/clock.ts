/**
 * Time source abstraction (returns epoch milliseconds). Injecting it keeps the
 * domain deterministic in tests and simulations.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export type Clock = () => number;

/**
 * Default clock backed by `Date.now()` (millisecond precision, required by the
 * quantisation detector).
 *
 * @returns Current epoch milliseconds.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export const systemClock: Clock = () => Date.now();
