import { readFileSync, statSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import type { DeepPartial, DetectionConfig, Duration, RateLimitInput } from '../core/types';
import { RouteLimits, type RouteLimitRule } from '../limiter/RouteLimits';
import { parseDuration } from '../shared/duration';
import { resolveDetectionConfig, resolveRateLimitConfig } from './resolve';

/** Default file name, resolved from the current working directory. */
export const DEFAULT_CONFIG_FILE = 'ratelimit.config.json';

/** Environment variable that overrides the config file path. */
export const CONFIG_FILE_ENV = 'RATELIMIT_CONFIG';

const MAX_FILE_BYTES = 1024 * 1024;

/**
 * Shape of `ratelimit.config.json`. Every section is optional.
 *
 * @example
 * {
 *   "allowlist": ["127.0.0.1", "10.0.0.0/8", "2001:db8::/32"],
 *   "exemptRoutes": ["GET /health", "GET /metrics", "/static/**", "POST /webhooks/*"],
 *   "rateLimit": { "maxRequests": 120, "windowMs": "1m" },
 *   "routeLimits": [
 *     { "route": "POST /login", "maxRequests": 6, "window": "1m", "blockDuration": "5m" },
 *     { "route": "/api/**", "maxRequests": 60, "window": "1m" }
 *   ],
 *   "middleware": { "trustedProxyCount": 1 }
 * }
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface FileConfig {
  /** IPs, CIDR ranges or keys that are never restricted. */
  allowlist?: string[];
  /** Endpoint patterns that are never restricted (`GET /health`, `/static/**`, `re:^/public/`). */
  exemptRoutes?: string[];
  /** IPv6 prefix used to group addresses. */
  ipv6SubnetBits?: number;
  /** How long an idle client's state is kept (ms). */
  /** How long an idle client's state is kept (ms or `"7d"`). */
  stateTtlMs?: Duration;
  /** Global limits; `*Ms` fields accept ms or durations such as `"1m"`. */
  rateLimit?: RateLimitInput;
  /** Per-endpoint limits, first match wins. */
  routeLimits?: RouteLimitRule[];
  /** Detection settings; `scanning.probePatterns` may be given as strings (case-insensitive regexes). */
  detection?: DeepPartial<DetectionConfig>;
  middleware?: FileMiddlewareConfig;
}

/**
 * Middleware settings that can be expressed in JSON.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface FileMiddlewareConfig {
  trustedProxyCount?: number;
  trackRoutes?: boolean;
  trackResponses?: boolean;
  standardHeaders?: boolean;
  statusCode?: number;
  failOpen?: boolean;
}

/**
 * A validated configuration file, split into the options of each component.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface LoadedConfig {
  /** Options for `new BotGuard(...)`. */
  guard: {
    allowlist: string[];
    exemptRoutes: string[];
    ipv6SubnetBits?: number;
    stateTtlMs?: Duration;
    rateLimit?: RateLimitInput;
    routeLimits: RouteLimitRule[];
    detection?: DeepPartial<DetectionConfig>;
  };
  /** Options for `createMiddleware(guard, ...)`. */
  middleware: FileMiddlewareConfig;
  /** Absolute path the configuration was read from. */
  path: string;
}

const TOP_LEVEL = new Set([
  '$schema',
  'allowlist',
  'exemptRoutes',
  'ipv6SubnetBits',
  'stateTtlMs',
  'rateLimit',
  'routeLimits',
  'detection',
  'middleware',
]);
/** Keys accepted in `rateLimit`. */
const RATE_LIMIT_KEYS = new Set([
  'maxRequests',
  'windowMs',
  'blockDurationMs',
  'maxBlockDurationMs',
  'strikeDecayMs',
]);
/** Keys accepted in each `routeLimits` rule. */
const ROUTE_LIMIT_KEYS = new Set([
  'route',
  'name',
  'maxRequests',
  'window',
  'blockDuration',
  'maxBlockDuration',
  'strikeDecay',
  'detection',
]);
/** Keys accepted in `middleware`, with their JSON type. */
const MIDDLEWARE_KEYS: Record<keyof FileMiddlewareConfig, 'number' | 'boolean'> = {
  trustedProxyCount: 'number',
  trackRoutes: 'boolean',
  trackResponses: 'boolean',
  standardHeaders: 'boolean',
  statusCode: 'number',
  failOpen: 'boolean',
};

/**
 * Reads and validates a JSON configuration file. Unknown keys are rejected so
 * a typo (`"alowlist"`) never silently disables a protection. The path is,
 * in order: the argument, `$RATELIMIT_CONFIG`, `./ratelimit.config.json`.
 *
 * @param path - Path to the file.
 * @returns The validated configuration.
 * @throws {Error} When the file is missing, too large, not JSON or invalid (the message names the field).
 *
 * @example
 * const config = loadConfigFile();
 * const guard = new BotGuard({ ...config.guard, store });
 * app.use(createMiddleware(guard, config.middleware));
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function loadConfigFile(path?: string): LoadedConfig {
  const file = resolvePath(path ?? process.env[CONFIG_FILE_ENV] ?? DEFAULT_CONFIG_FILE);
  let text: string;
  try {
    if (statSync(file).size > MAX_FILE_BYTES) throw new Error('file is larger than 1 MiB');
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read rate-limit config ${file}: ${(error as Error).message}`, { cause: error });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON in rate-limit config ${file}: ${(error as Error).message}`, {
      cause: error,
    });
  }
  try {
    return { ...parseConfig(json), path: file };
  } catch (error) {
    throw new Error(`Invalid rate-limit config ${file}: ${(error as Error).message}`, { cause: error });
  }
}

/**
 * Validates an already-parsed configuration object (same rules as
 * {@link loadConfigFile}, without touching the file system).
 *
 * @param value - Parsed JSON.
 * @returns The validated configuration (without `path`).
 * @throws {RangeError} Naming the first invalid field.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function parseConfig(value: unknown): Omit<LoadedConfig, 'path'> {
  if (!isObject(value)) throw new RangeError('the configuration must be a JSON object');
  for (const key of Object.keys(value)) {
    if (!TOP_LEVEL.has(key)) throw new RangeError(`unknown key "${key}"`);
  }
  const guard: LoadedConfig['guard'] = {
    allowlist: stringList(value['allowlist'], 'allowlist'),
    exemptRoutes: stringList(value['exemptRoutes'], 'exemptRoutes'),
    routeLimits: [],
  };
  if (value['ipv6SubnetBits'] !== undefined)
    guard.ipv6SubnetBits = number(value['ipv6SubnetBits'], 'ipv6SubnetBits');
  if (value['stateTtlMs'] !== undefined) {
    guard.stateTtlMs = value['stateTtlMs'] as Duration;
    parseDuration(guard.stateTtlMs, 'stateTtlMs');
  }
  const rateLimit = value['rateLimit'];
  if (rateLimit !== undefined) {
    if (!isObject(rateLimit)) throw new RangeError('"rateLimit" must be an object');
    for (const key of Object.keys(rateLimit)) {
      if (!RATE_LIMIT_KEYS.has(key)) throw new RangeError(`unknown key "rateLimit.${key}"`);
    }
    guard.rateLimit = rateLimit as RateLimitInput;
  }
  const resolved = resolveRateLimitConfig(guard.rateLimit);
  if (value['routeLimits'] !== undefined) {
    if (!Array.isArray(value['routeLimits'])) throw new RangeError('"routeLimits" must be an array');
    for (const [index, rule] of value['routeLimits'].entries()) {
      if (!isObject(rule)) throw new RangeError(`routeLimits[${index}] must be an object`);
      for (const key of Object.keys(rule)) {
        if (!ROUTE_LIMIT_KEYS.has(key)) throw new RangeError(`unknown key "routeLimits[${index}].${key}"`);
      }
    }
    guard.routeLimits = value['routeLimits'] as RouteLimitRule[];
    new RouteLimits(guard.routeLimits, resolved);
  }
  if (value['detection'] !== undefined) {
    if (!isObject(value['detection'])) throw new RangeError('"detection" must be an object');
    guard.detection = withRegexProbes(value['detection']);
    resolveDetectionConfig(guard.detection);
  }
  return { guard, middleware: middlewareConfig(value['middleware']) };
}

/**
 * Validates the `middleware` section: known keys, types and ranges.
 *
 * @param value - Raw section.
 * @returns The middleware options.
 * @throws {RangeError} On an unknown key or an invalid value.
 */
function middlewareConfig(value: unknown): FileMiddlewareConfig {
  if (value === undefined) return {};
  if (!isObject(value)) throw new RangeError('"middleware" must be an object');
  const out: Record<string, number | boolean> = {};
  for (const [key, entry] of Object.entries(value)) {
    const expected = MIDDLEWARE_KEYS[key as keyof FileMiddlewareConfig] as 'number' | 'boolean' | undefined;
    if (!expected) throw new RangeError(`unknown key "middleware.${key}"`);
    if (typeof entry !== expected || (expected === 'number' && !Number.isFinite(entry))) {
      throw new RangeError(`"middleware.${key}" must be a ${expected}`);
    }
    out[key] = entry as number | boolean;
  }
  const { trustedProxyCount, statusCode } = out as FileMiddlewareConfig;
  if (trustedProxyCount !== undefined && (!Number.isInteger(trustedProxyCount) || trustedProxyCount < 0)) {
    throw new RangeError('"middleware.trustedProxyCount" must be a non-negative integer');
  }
  if (statusCode !== undefined && (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599)) {
    throw new RangeError('"middleware.statusCode" must be an HTTP error status (400-599)');
  }
  return out as FileMiddlewareConfig;
}

/** JSON cannot hold RegExp: probe patterns given as strings become case-insensitive regexes. */
function withRegexProbes(detection: Record<string, unknown>): DeepPartial<DetectionConfig> {
  const scanning = detection['scanning'];
  if (!isObject(scanning) || scanning['probePatterns'] === undefined) {
    return detection as DeepPartial<DetectionConfig>;
  }
  const patterns = stringList(scanning['probePatterns'], 'detection.scanning.probePatterns').map((source) => {
    try {
      return new RegExp(source, 'i');
    } catch {
      throw new RangeError(`invalid regular expression in "detection.scanning.probePatterns": ${source}`);
    }
  });
  return { ...detection, scanning: { ...scanning, probePatterns: patterns } } as DeepPartial<DetectionConfig>;
}

/**
 * Validates an optional array of non-empty strings.
 *
 * @param value - Raw value.
 * @param name - Field name for error messages.
 * @returns The strings (empty when missing).
 * @throws {RangeError} When it is not an array of non-empty strings.
 */
function stringList(value: unknown, name: string): string[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    !value.every((entry) => typeof entry === 'string' && entry.trim().length > 0)
  ) {
    throw new RangeError(`"${name}" must be an array of non-empty strings`);
  }
  return value as string[];
}

/**
 * Validates a finite number.
 *
 * @param value - Raw value.
 * @param name - Field name for error messages.
 * @returns The number.
 * @throws {RangeError} When it is not a finite number.
 */
function number(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new RangeError(`"${name}" must be a number`);
  return value;
}

/**
 * @param value - Any value.
 * @returns Whether it is a plain (non-array, non-null) object.
 */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
