import type { RateLimitConfig } from '../core/types';
import { RouteMatcher } from '../policy/RouteMatcher';
import { parseDuration, type Duration } from '../shared/duration';
import { ExponentialBackoffPolicy, type BlockPolicy } from './BlockPolicy';

/**
 * A per-endpoint limit, e.g. `POST /login` at 6 requests per minute.
 *
 * @example
 * { route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' }
 * { route: ['/api/**', '/graphql'], maxRequests: 60, window: '1m', detection: true }
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RouteLimitRule {
  /** One or more endpoint patterns (same syntax as `exemptRoutes`: `METHOD /path`, `*`, `**`, `re:`). */
  route: string | string[];
  /** Stable name, used to keep counters across restarts. Default: the patterns joined with `|`. */
  name?: string;
  /** Requests allowed per `window` on these endpoints. */
  maxRequests: number;
  /** Window length: ms or `"30s"`, `"1m"`, `"1h"`… */
  window: Duration;
  /** First block duration when exceeded. Default: global `rateLimit.blockDurationMs`. */
  blockDuration?: Duration;
  /** Cap of the exponential back-off. Default: global `rateLimit.maxBlockDurationMs` (or `blockDuration` if larger). */
  maxBlockDuration?: Duration;
  /** Clean behaviour needed to forget strikes. Default: global `rateLimit.strikeDecayMs`. */
  strikeDecay?: Duration;
  /** Run bot detection on these endpoints (`false` = volume limit only). Default `true`. */
  detection?: boolean;
}

/**
 * A validated {@link RouteLimitRule} with durations in milliseconds.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface ResolvedRouteLimit {
  name: string;
  maxRequests: number;
  windowMs: number;
  blockDurationMs: number;
  maxBlockDurationMs: number;
  strikeDecayMs: number;
  detection: boolean;
  /** Back-off applied when this limit is exceeded (blocks only these endpoints). */
  policy: BlockPolicy;
}

/** A resolved rule and the matcher of its patterns. */
interface CompiledRule {
  limit: ResolvedRouteLimit;
  matcher: RouteMatcher;
}

/**
 * Ordered list of per-endpoint limits: the **first** matching rule applies,
 * so put specific rules (`POST /login`) before broad ones (`/api/**`).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class RouteLimits {
  private readonly rules: CompiledRule[];
  private readonly names: Set<string>;

  /**
   * Validates and compiles the rules.
   *
   * @param rules - Per-endpoint rules, in priority order.
   * @param defaults - Global limits used for omitted block settings.
   * @throws {RangeError} On an invalid rule or a duplicated name.
   */
  constructor(rules: readonly RouteLimitRule[] = [], defaults: RateLimitConfig) {
    if (!Array.isArray(rules)) throw new RangeError('routeLimits must be an array of rules');
    this.rules = rules.map((rule, index) => compileRule(rule, index, defaults));
    this.names = new Set(this.rules.map((rule) => rule.limit.name));
    if (this.names.size !== this.rules.length) throw new RangeError('routeLimits names must be unique');
  }

  /** Number of rules. */
  get size(): number {
    return this.rules.length;
  }

  /**
   * @param route - Route of the request, e.g. `"POST /login"`.
   * @returns The first matching limit, or `null`.
   */
  match(route: string): ResolvedRouteLimit | null {
    return this.rules.find((rule) => rule.matcher.matches(route))?.limit ?? null;
  }

  /**
   * @param name - Rule name.
   * @returns Whether a rule with that name exists (used to drop counters of removed rules).
   */
  has(name: string): boolean {
    return this.names.has(name);
  }
}

/**
 * Validates one rule and converts its durations.
 *
 * @param rule - Raw rule.
 * @param index - Position, for error messages.
 * @param defaults - Global limits.
 * @returns The compiled rule.
 * @throws {RangeError} On any invalid field.
 */
function compileRule(rule: RouteLimitRule, index: number, defaults: RateLimitConfig): CompiledRule {
  const at = `routeLimits[${index}]`;
  if (typeof rule !== 'object' || rule === null) throw new RangeError(`${at} must be an object`);
  const patterns = Array.isArray(rule.route) ? rule.route : [rule.route];
  if (patterns.length === 0 || !patterns.every((pattern) => typeof pattern === 'string')) {
    throw new RangeError(`${at}.route must be a pattern or a non-empty array of patterns`);
  }
  if (!Number.isInteger(rule.maxRequests) || rule.maxRequests <= 0) {
    throw new RangeError(`${at}.maxRequests must be a positive integer`);
  }
  if (rule.detection !== undefined && typeof rule.detection !== 'boolean') {
    throw new RangeError(`${at}.detection must be a boolean`);
  }
  if (rule.name !== undefined && (typeof rule.name !== 'string' || rule.name.trim() === '')) {
    throw new RangeError(`${at}.name must be a non-empty string`);
  }
  const blockDurationMs =
    rule.blockDuration === undefined
      ? defaults.blockDurationMs
      : parseDuration(rule.blockDuration, `${at}.blockDuration`);
  const maxBlockDurationMs =
    rule.maxBlockDuration === undefined
      ? Math.max(defaults.maxBlockDurationMs, blockDurationMs)
      : parseDuration(rule.maxBlockDuration, `${at}.maxBlockDuration`);
  if (maxBlockDurationMs < blockDurationMs) {
    throw new RangeError(`${at}.maxBlockDuration must be >= blockDuration`);
  }
  const strikeDecayMs =
    rule.strikeDecay === undefined
      ? defaults.strikeDecayMs
      : parseDuration(rule.strikeDecay, `${at}.strikeDecay`);
  let matcher: RouteMatcher;
  try {
    matcher = new RouteMatcher(patterns);
  } catch (error) {
    throw new RangeError(`${at}.route: ${(error as Error).message}`, { cause: error });
  }
  return {
    matcher,
    limit: {
      name: rule.name?.trim() ?? patterns.join('|'),
      maxRequests: rule.maxRequests,
      windowMs: parseDuration(rule.window, `${at}.window`),
      blockDurationMs,
      maxBlockDurationMs,
      strikeDecayMs,
      detection: rule.detection ?? true,
      policy: new ExponentialBackoffPolicy({ blockDurationMs, maxBlockDurationMs, strikeDecayMs }),
    },
  };
}
