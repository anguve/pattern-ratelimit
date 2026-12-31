import type { Duration } from '../core/types';

export type { Duration };

/** Milliseconds per unit. */
const UNITS: Readonly<Record<string, number>> = Object.freeze({
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
});

/**
 * Converts a {@link Duration} to whole milliseconds.
 *
 * Strings are one or more `<number><unit>` parts (`ms`, `s`, `m`, `h`, `d`,
 * `w`), optionally separated by spaces: `"1h30m"`, `"1h 30m"`, `"1.5s"`. A
 * string of digits only is read as milliseconds (`"60000"`).
 *
 * @param value - Duration to convert.
 * @param name - Option name used in error messages.
 * @returns The duration in milliseconds (rounded, always `> 0`).
 * @throws {RangeError} When the value is not a positive, finite duration.
 *
 * @example
 * parseDuration('1m');    // 60000
 * parseDuration('1h30m'); // 5400000
 * parseDuration(250);     // 250
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function parseDuration(value: Duration, name = 'duration'): number {
  let ms: number;
  if (typeof value === 'number') {
    ms = value;
  } else if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) {
    ms = Number(value);
  } else if (typeof value === 'string') {
    const compact = value.trim().toLowerCase().replace(/\s+/g, '');
    const parts = [...compact.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d|w)/g)];
    if (compact.length === 0 || parts.map((part) => part[0]).join('') !== compact) {
      throw new RangeError(`${name} must be a duration like "30s", "1m", "1h30m" (received "${value}")`);
    }
    ms = parts.reduce((total, part) => total + Number(part[1]) * (UNITS[part[2] as string] as number), 0);
  } else {
    throw new RangeError(`${name} must be a number of milliseconds or a duration string`);
  }
  if (!Number.isFinite(ms) || ms <= 0) {
    throw new RangeError(`${name} must be a positive duration (received ${String(value)})`);
  }
  return Math.max(1, Math.round(ms));
}
