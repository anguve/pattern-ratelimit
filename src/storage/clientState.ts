import type { ClientState } from '../core/types';

/**
 * Creates the state of a client never seen before.
 *
 * @param now - Current epoch ms.
 * @returns A fresh state.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function createEmptyState(now: number): ClientState {
  return {
    version: 1,
    timestamps: [],
    activeHours: [],
    window: { start: now, current: 0, previous: 0 },
    strikes: 0,
    lastStrikeAt: 0,
    blockedUntil: 0,
    sessions: [],
    routes: [],
    responses: [],
    probeHits: 0,
    methods: [],
  };
}

/**
 * @param value - Any value.
 * @returns Whether it is a map (≤ 256 rules) of `{ window, strikes, lastStrikeAt, blockedUntil }`.
 */
function isRouteLimitMap(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  return (
    entries.length <= 256 &&
    entries.every(([name, entry]) => {
      if (name.length > 1024 || typeof entry !== 'object' || entry === null) return false;
      const sub = entry as Record<string, unknown>;
      const window = sub['window'] as Record<string, unknown> | null | undefined;
      return (
        typeof window === 'object' &&
        window !== null &&
        isFiniteNumber(window['start']) &&
        isFiniteNumber(window['current']) &&
        isFiniteNumber(window['previous']) &&
        isFiniteNumber(sub['strikes']) &&
        isFiniteNumber(sub['lastStrikeAt']) &&
        isFiniteNumber(sub['blockedUntil'])
      );
    })
  );
}

/**
 * @param value - Any value.
 * @returns Whether it is a finite number.
 */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * @param value - Any value.
 * @param maxLength - Maximum accepted length.
 * @returns Whether it is a bounded array of finite numbers.
 */
function isNumberArray(value: unknown, maxLength: number): value is number[] {
  return Array.isArray(value) && value.length <= maxLength && value.every(isFiniteNumber);
}

/**
 * @param value - Any value.
 * @param maxLength - Maximum accepted length.
 * @returns Whether it is a bounded array of `{ start, end, count }` sessions.
 */
function isSessionArray(value: unknown, maxLength: number): boolean {
  return (
    Array.isArray(value) &&
    value.length <= maxLength &&
    value.every((item: unknown) => {
      if (typeof item !== 'object' || item === null) return false;
      const session = item as Record<string, unknown>;
      return (
        isFiniteNumber(session['start']) && isFiniteNumber(session['end']) && isFiniteNumber(session['count'])
      );
    })
  );
}

/**
 * @param value - Any value.
 * @param maxLength - Maximum accepted length (also the maximum string length).
 * @returns Whether it is a bounded array of bounded strings.
 */
function isStringArray(value: unknown, maxLength: number): boolean {
  return (
    Array.isArray(value) &&
    value.length <= maxLength &&
    value.every((item) => typeof item === 'string' && item.length <= 64)
  );
}

/**
 * Runtime guard for data coming from an external store (never trust it).
 *
 * @param value - Parsed value.
 * @param maxLength - Maximum accepted array length (defence against bloated payloads).
 * @returns Whether the value is a valid {@link ClientState}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function isClientState(value: unknown, maxLength = 10_000): value is ClientState {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const window = candidate['window'] as Record<string, unknown> | null | undefined;
  return (
    candidate['version'] === 1 &&
    isNumberArray(candidate['timestamps'], maxLength) &&
    isNumberArray(candidate['activeHours'], maxLength) &&
    typeof window === 'object' &&
    window !== null &&
    isFiniteNumber(window['start']) &&
    isFiniteNumber(window['current']) &&
    isFiniteNumber(window['previous']) &&
    isFiniteNumber(candidate['strikes']) &&
    isFiniteNumber(candidate['lastStrikeAt']) &&
    isFiniteNumber(candidate['blockedUntil']) &&
    (candidate['sessions'] === undefined || isSessionArray(candidate['sessions'], maxLength)) &&
    (candidate['routes'] === undefined || isStringArray(candidate['routes'], maxLength)) &&
    (candidate['responses'] === undefined || isStringArray(candidate['responses'], maxLength)) &&
    (candidate['probeHits'] === undefined || isFiniteNumber(candidate['probeHits'])) &&
    (candidate['methods'] === undefined || isStringArray(candidate['methods'], maxLength)) &&
    (candidate['routeLimits'] === undefined || isRouteLimitMap(candidate['routeLimits']))
  );
}
