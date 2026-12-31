/**
 * pattern-ratelimit: backend rate limiting that detects machines pretending to be humans.
 *
 * Layers (dependencies point inwards):
 * - `core`        domain types
 * - `math`        pure statistical algorithms
 * - `config`      defaults and validation
 * - `detection`   features, signal detectors, fusion, analyzer, sessions, coordination
 * - `limiter`     sliding window and block policy
 * - `storage`     state schema and stores (memory, Redis)
 * - `network`     IP normalisation and extraction
 * - `application` BotGuard facade and history recording
 * - `http`        framework adapters (middleware)
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

// Application
export { BotGuard, type BotGuardOptions, type CheckContext } from './application/BotGuard';
export { HistoryRecorder } from './application/HistoryRecorder';
export {
  CONFIG_FILE_ENV,
  DEFAULT_CONFIG_FILE,
  loadConfigFile,
  parseConfig,
  type FileConfig,
  type FileMiddlewareConfig,
  type LoadedConfig,
} from './config/file';
export {
  ListExemptionPolicy,
  type Exemption,
  type ExemptionPolicy,
  type ListExemptionPolicyOptions,
} from './policy/ExemptionPolicy';
export { RouteMatcher } from './policy/RouteMatcher';
export { IpMatcher } from './network/IpMatcher';

// Configuration
export { DEFAULT_DETECTION, DEFAULT_RATE_LIMIT } from './config/defaults';
export { resolveDetectionConfig, resolveRateLimitConfig } from './config/resolve';

// Detection
export {
  analyzePattern,
  emptyMetrics,
  PatternAnalyzer,
  type PatternAnalyzerOptions,
} from './detection/PatternAnalyzer';
export { extractFeatures, type AnalysisInput, type FeatureSet } from './detection/features';
export * from './detection/signals';
export { NoisyOrFusion } from './detection/fusion/NoisyOrFusion';
export type { ScoreFusion } from './detection/fusion/ScoreFusion';
export { analyzeSessions, updateSessions, type SessionAnalysis } from './detection/sessions/sessions';
export { cycleFingerprint } from './detection/coordination/fingerprint';
export type {
  FingerprintRegistry,
  FingerprintRegistryOptions,
} from './detection/coordination/FingerprintRegistry';
export { MemoryFingerprintRegistry } from './detection/coordination/MemoryFingerprintRegistry';
export {
  ignoredPaths,
  INVALID_METHOD,
  measureMethods,
  parseRoute,
  pathTokens,
  type MethodStats,
  type ParsedRoute,
} from './detection/reconnaissance/methods';
export {
  DEFAULT_PROBE_PATTERNS,
  PatternProbeClassifier,
  type RouteClassifier,
} from './detection/reconnaissance/probes';
export {
  measureNotFound,
  measureRouteFocus,
  type NotFoundStats,
  type RouteFocus,
} from './detection/reconnaissance/routes';
export { RedisFingerprintRegistry } from './detection/coordination/RedisFingerprintRegistry';

// Limiter
export { ExponentialBackoffPolicy, type BlockPolicy } from './limiter/BlockPolicy';
export { slidingWindowHit, type SlidingWindowResult } from './limiter/slidingWindow';
export { RouteLimits, type ResolvedRouteLimit, type RouteLimitRule } from './limiter/RouteLimits';
export { parseDuration } from './shared/duration';

// Storage
export type { StateStore } from './storage/StateStore';
export { createEmptyState, isClientState } from './storage/clientState';
export { MemoryStore, type MemoryStoreOptions } from './storage/memory/MemoryStore';
export { RedisStore, type RedisStoreOptions } from './storage/redis/RedisStore';
export {
  fromIoRedis,
  fromNodeRedis,
  type IoRedisLike,
  type NodeRedisLike,
  type RedisAdapter,
} from './storage/redis/RedisAdapter';

// Network
export { expandIPv6, normalizeIp } from './network/normalize';
export { maskIPv6, toClientKey } from './network/subnet';
export { extractClientIp, type IpSource } from './network/extract';

// HTTP
export { createMiddleware, type MiddlewareOptions } from './http/middleware';
export type { HttpRequestLike, HttpResponseLike, NextFunction, RequestGuard } from './http/types';

// Math (pure algorithms)
export * from './math/statistics';
export * from './math/patterns';
export * from './math/complexity';
export * from './math/circular';
export * from './math/distribution';
export * from './math/sequences';

// Shared
export { KeyedLock } from './shared/KeyedLock';
export { hashRoute } from './shared/hash';
export { systemClock, type Clock } from './shared/clock';

// Types
export type * from './core/types';
