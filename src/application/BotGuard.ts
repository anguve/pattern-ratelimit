import { resolveDetectionConfig, resolveRateLimitConfig } from '../config/resolve';
import type {
  ClientState,
  Decision,
  DecisionReason,
  DeepPartial,
  DetectionConfig,
  PatternAnalysis,
  RateLimitConfig,
  RateLimitInput,
  Duration,
} from '../core/types';
import type { FingerprintRegistry } from '../detection/coordination/FingerprintRegistry';
import { MemoryFingerprintRegistry } from '../detection/coordination/MemoryFingerprintRegistry';
import type { AnalysisInput } from '../detection/features';
import type { RouteClassifier } from '../detection/reconnaissance/probes';
import type { ScoreFusion } from '../detection/fusion/ScoreFusion';
import { PatternAnalyzer } from '../detection/PatternAnalyzer';
import type { SignalDetector } from '../detection/signals/SignalDetector';
import { ExponentialBackoffPolicy, type BlockPolicy } from '../limiter/BlockPolicy';
import { RouteLimits, type ResolvedRouteLimit, type RouteLimitRule } from '../limiter/RouteLimits';
import { slidingWindowHit } from '../limiter/slidingWindow';
import { parseDuration } from '../shared/duration';
import { toClientKey } from '../network/subnet';
import { ListExemptionPolicy, type Exemption, type ExemptionPolicy } from '../policy/ExemptionPolicy';
import { systemClock, type Clock } from '../shared/clock';
import { KeyedLock } from '../shared/KeyedLock';
import { createEmptyState } from '../storage/clientState';
import { MemoryStore } from '../storage/memory/MemoryStore';
import type { StateStore } from '../storage/StateStore';
import { HistoryRecorder } from './HistoryRecorder';

const DAY_MS = 86_400_000;

/**
 * Options accepted by {@link BotGuard}. Every collaborator is injectable
 * (Dependency Inversion): stores, registries, detectors, fusion, block policy
 * and clock all have sensible defaults.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface BotGuardOptions {
  /** Persistence backend. Default: a new {@link MemoryStore}. */
  store?: StateStore;
  /** Global volumetric limits (every `*Ms` accepts ms or `"30s"`, `"1m"`, `"1h"`…). */
  rateLimit?: RateLimitInput;
  /**
   * Per-endpoint limits, first match wins, e.g.
   * `[{ route: 'POST /login', maxRequests: 6, window: '1m' }, { route: '/api/**', maxRequests: 60, window: '1m' }]`.
   * Exceeding one blocks only those endpoints (reason `route-rate-limit`).
   */
  routeLimits?: readonly RouteLimitRule[];
  /** Pattern detector tuning. */
  detection?: DeepPartial<DetectionConfig>;
  /** Signal detectors. Default: the 21 built-in detectors. */
  detectors?: readonly SignalDetector[];
  /** Score fusion strategy. Default: weighted noisy-OR. */
  fusion?: ScoreFusion;
  /** Block duration policy. Default: exponential back-off. */
  blockPolicy?: BlockPolicy;
  /**
   * Shared registry used to detect distributed attacks (same timing script on
   * many IPs). Default: in-memory; use `RedisFingerprintRegistry` with several
   * instances, or `false` to disable.
   */
  fingerprints?: FingerprintRegistry | false;
  /** Classifies vulnerability-probe routes. Default: `detection.scanning.probePatterns`. */
  routeClassifier?: RouteClassifier;
  /**
   * IPs, CIDR ranges (`10.0.0.0/8`, `2001:db8::/32`) or keys that are never
   * limited nor analysed (health checks, monitors, partners, internal services).
   */
  allowlist?: Iterable<string>;
  /**
   * Endpoints that are never limited nor analysed, e.g. `GET /health`,
   * `/static/**`, `POST /webhooks/*` or `re:^/public/` (see `RouteMatcher`).
   * Requires the route in `check(ip, { route })` (the middleware passes it).
   */
  exemptRoutes?: Iterable<string>;
  /** Custom exemption policy; replaces `allowlist` and `exemptRoutes`. */
  exemptions?: ExemptionPolicy;
  /** IPv6 prefix used to group addresses. Default `64`. */
  ipv6SubnetBits?: number;
  /** How long an idle client's state is kept. Default 7 days. */
  stateTtlMs?: Duration;
  /** Clock (injectable for tests and simulations). Default `Date.now`. */
  now?: Clock;
  /** Hook invoked with every decision (logging, metrics, SIEM). Errors are swallowed. */
  onDecision?: (decision: Decision) => void;
}

/**
 * Optional per-request context passed to {@link BotGuard.check}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface CheckContext {
  /** Route of the request, e.g. `"GET /login"` (no query string). Enables navigation analysis. */
  route?: string;
}

/**
 * Pattern-aware rate limiter for backend services (application facade).
 *
 * Each call to {@link BotGuard.check} registers one request and returns whether
 * to `allow`, `challenge` (e.g. CAPTCHA) or `block` it, based on:
 * 1. an active block (with exponential back-off),
 * 2. a sliding-window volumetric limit,
 * 3. a behavioural analysis (15 statistical signals) that exposes automation that
 *    hides below volume limits: fixed intervals, cycles, clock phase locking,
 *    artificial randomness, periodic bursts, scripted navigation and botnets.
 *
 * @example
 * ```ts
 * const guard = new BotGuard({ rateLimit: { maxRequests: 60 } });
 * const decision = await guard.check('203.0.113.7', { route: 'GET /login' });
 * if (decision.action === 'block') reply(429);
 * ```
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class BotGuard {
  readonly rateLimit: Readonly<RateLimitConfig>;
  readonly detection: Readonly<DetectionConfig>;
  private readonly store: StateStore;
  private readonly analyzer: PatternAnalyzer;
  private readonly recorder: HistoryRecorder;
  private readonly blockPolicy: BlockPolicy;
  private readonly routeLimits: RouteLimits;
  private readonly fingerprints: FingerprintRegistry | undefined;
  private readonly exemptions: ExemptionPolicy;
  private readonly ipv6SubnetBits: number;
  private readonly stateTtlMs: number;
  private readonly now: Clock;
  private readonly onDecision: ((decision: Decision) => void) | undefined;
  private readonly lock = new KeyedLock();

  /**
   * @param options - Configuration and collaborators; every field is optional.
   * @throws {RangeError} When a configuration value is invalid.
   */
  constructor(options: BotGuardOptions = {}) {
    this.rateLimit = Object.freeze(resolveRateLimitConfig(options.rateLimit));
    this.detection = Object.freeze(resolveDetectionConfig(options.detection));
    this.stateTtlMs =
      options.stateTtlMs === undefined ? 7 * DAY_MS : parseDuration(options.stateTtlMs, 'stateTtlMs');
    this.ipv6SubnetBits = options.ipv6SubnetBits ?? 64;
    this.store = options.store ?? new MemoryStore();
    const analyzerOptions: ConstructorParameters<typeof PatternAnalyzer>[1] = {};
    if (options.detectors) analyzerOptions.detectors = options.detectors;
    if (options.fusion) analyzerOptions.fusion = options.fusion;
    this.analyzer = new PatternAnalyzer(this.detection, analyzerOptions);
    this.recorder = new HistoryRecorder(this.detection, options.routeClassifier);
    this.blockPolicy = options.blockPolicy ?? new ExponentialBackoffPolicy(this.rateLimit);
    this.routeLimits = new RouteLimits(options.routeLimits ?? [], this.rateLimit);
    this.fingerprints =
      options.fingerprints === false ? undefined : (options.fingerprints ?? new MemoryFingerprintRegistry());
    this.now = options.now ?? systemClock;
    this.onDecision = options.onDecision;
    this.exemptions =
      options.exemptions ??
      new ListExemptionPolicy({
        allowlist: options.allowlist ?? [],
        exemptRoutes: options.exemptRoutes ?? [],
        resolveKey: (identifier) => this.resolveKey(identifier),
      });
  }

  /**
   * Normalises an IP (or custom identifier) into the key used for storage.
   *
   * @param identifier - IP address or custom key.
   * @returns The normalised key.
   */
  resolveKey(identifier: string): string {
    return toClientKey(identifier, this.ipv6SubnetBits);
  }

  /**
   * Registers a request and decides what to do with it.
   *
   * @param identifier - Client IP (recommended) or any stable client key.
   * @param context - Optional request context (route).
   * @returns The decision.
   */
  async check(identifier: string, context: CheckContext = {}): Promise<Decision> {
    const key = this.resolveKey(identifier);
    const now = this.now();
    const exemption = this.exemptions.exemption(identifier, key, context.route);
    if (exemption) return this.emit(this.exempt(key, now, exemption));

    const decision = await this.lock.run(key, async () => {
      const state = (await this.store.get(key)) ?? createEmptyState(now);
      this.recorder.record(state, now, context.route);
      this.blockPolicy.decay(state, now);
      const result = await this.decide(state, key, now, context.route);
      await this.store.set(key, state, Math.max(this.stateTtlMs, latestBlock(state) - now));
      return result;
    });
    return this.emit(decision);
  }

  /**
   * Returns the stored state of a client without registering a request.
   *
   * @param identifier - Client IP or key.
   * @returns The state, or `undefined`.
   */
  inspect(identifier: string): Promise<ClientState | undefined> {
    return this.store.get(this.resolveKey(identifier));
  }

  /**
   * Analyses a client's stored history without registering a request.
   *
   * @param identifier - Client IP or key.
   * @returns The analysis, or `undefined` when the client is unknown.
   */
  async analyze(identifier: string): Promise<PatternAnalysis | undefined> {
    const state = await this.inspect(identifier);
    return state ? this.analyzer.analyze(this.inputOf(state)) : undefined;
  }

  /**
   * Reports the status the application answered, enabling scan detection
   * (many distinct routes answered 404). The middleware calls it automatically.
   *
   * @param identifier - Client IP or key (same as in {@link BotGuard.check}).
   * @param route - Route of the request, e.g. `"GET /admin"`.
   * @param status - HTTP status code.
   */
  async recordResponse(identifier: string, route: string, status: number): Promise<void> {
    const key = this.resolveKey(identifier);
    if (this.exemptions.exemption(identifier, key, route) || !Number.isFinite(status)) return;
    await this.lock.run(key, async () => {
      const state = await this.store.get(key);
      if (!state) return;
      this.recorder.recordResponse(state, route, status);
      await this.store.set(key, state, Math.max(this.stateTtlMs, latestBlock(state) - this.now()));
    });
  }

  /**
   * Forgets a client (unblocks it and clears its history).
   *
   * @param identifier - Client IP or key.
   */
  async reset(identifier: string): Promise<void> {
    const key = this.resolveKey(identifier);
    await this.lock.run(key, () => this.store.delete(key));
  }

  /** Applies the decision pipeline: active block → volume → behaviour. */
  private async decide(state: ClientState, key: string, now: number, route?: string): Promise<Decision> {
    const hit = slidingWindowHit(state.window, now, this.rateLimit.windowMs);
    state.window = hit.state;
    let base: DecisionBase = {
      key,
      limit: this.rateLimit.maxRequests,
      remaining: Math.max(0, Math.floor(this.rateLimit.maxRequests - hit.estimate)),
      resetAt: hit.resetAt,
      timestamp: now,
    };

    if (state.blockedUntil > now) {
      return {
        ...base,
        action: 'block',
        reason: 'blocked',
        score: 0,
        retryAfterMs: state.blockedUntil - now,
      };
    }
    if (hit.estimate > this.rateLimit.maxRequests) return this.block(state, now, base, 'rate-limit', 1);

    const limit = route === undefined ? null : this.routeLimits.match(route);
    if (limit) {
      const outcome = this.applyRouteLimit(state, limit, now, base);
      if (outcome.block) return outcome.block;
      base = outcome.base;
      if (!limit.detection) return { ...base, action: 'allow', reason: 'ok', score: 0 };
    }
    if (!this.detection.enabled) return { ...base, action: 'allow', reason: 'ok', score: 0 };

    const analysis = await this.analyzeWithCoordination(state, key, now);
    if (analysis.score >= this.detection.blockThreshold) {
      return this.block(state, now, base, reasonFor(analysis), analysis.score, analysis);
    }
    if (analysis.score >= this.detection.challengeThreshold) {
      return { ...base, action: 'challenge', reason: 'suspicious-pattern', score: analysis.score, analysis };
    }
    return { ...base, action: 'allow', reason: 'ok', score: analysis.score, analysis };
  }

  /**
   * Counts the request against a per-endpoint limit. Exceeding it blocks only
   * the endpoints of that rule, with its own exponential back-off.
   *
   * @returns `block` when the endpoint limit is exceeded or still active, and `base`
   *   (the decision fields rewritten with the rule's limit) otherwise.
   */
  private applyRouteLimit(
    state: ClientState,
    limit: ResolvedRouteLimit,
    now: number,
    base: DecisionBase,
  ): { base: DecisionBase; block?: Decision } {
    let counters = (state.routeLimits ??= {});
    if (Object.keys(counters).some((name) => !this.routeLimits.has(name))) {
      // A rule was renamed or removed from the configuration: forget its counters.
      counters = state.routeLimits = Object.fromEntries(
        Object.entries(counters).filter(([name]) => this.routeLimits.has(name)),
      );
    }
    const sub = (counters[limit.name] ??= {
      window: { start: now, current: 0, previous: 0 },
      strikes: 0,
      lastStrikeAt: 0,
      blockedUntil: 0,
    });
    limit.policy.decay(sub, now);
    const hit = slidingWindowHit(sub.window, now, limit.windowMs);
    sub.window = hit.state;
    const scoped = {
      ...base,
      limit: limit.maxRequests,
      remaining: Math.max(0, Math.floor(limit.maxRequests - hit.estimate)),
      resetAt: hit.resetAt,
      rule: limit.name,
    };
    if (sub.blockedUntil > now) {
      const retryAfterMs = sub.blockedUntil - now;
      return {
        base: scoped,
        block: { ...scoped, action: 'block', reason: 'blocked', score: 0, retryAfterMs },
      };
    }
    if (hit.estimate > limit.maxRequests) {
      const retryAfterMs = limit.policy.strike(sub, now);
      return {
        base: scoped,
        block: { ...scoped, action: 'block', reason: 'route-rate-limit', score: 1, retryAfterMs },
      };
    }
    return { base: scoped };
  }

  private inputOf(state: ClientState, shared: SharedCounts = {}): AnalysisInput {
    return {
      timestamps: state.timestamps,
      activeHours: state.activeHours,
      sessions: state.sessions ?? [],
      routes: state.routes ?? [],
      responses: state.responses ?? [],
      probeHits: state.probeHits ?? 0,
      ...(state.methods ? { methods: state.methods } : {}),
      ...shared,
    };
  }

  /**
   * Analyses the client and asks the shared registry how many other clients
   * show the same timing fingerprint or are fixated on the same route.
   */
  private async analyzeWithCoordination(
    state: ClientState,
    key: string,
    now: number,
  ): Promise<PatternAnalysis> {
    const analysis = this.analyzer.analyze(this.inputOf(state));
    if (!this.fingerprints) return analysis;
    const { fingerprint, focusedRoute, sequenceFingerprint } = analysis.metrics;
    const shared: SharedCounts = {};
    if (fingerprint) {
      const clients = await this.countShared(`timing:${fingerprint}`, key, now);
      if (clients > 1) shared.coordinatedClients = clients;
    }
    if (sequenceFingerprint) {
      const clients = await this.countShared(`sequence:${sequenceFingerprint}`, key, now);
      if (clients > 1) shared.sequenceClients = clients;
    }
    if (focusedRoute) {
      const clients = await this.countShared(`route:${focusedRoute}`, key, now);
      if (clients > 1) shared.routeSwarmClients = clients;
    }
    return Object.keys(shared).length > 0 ? this.analyzer.analyze(this.inputOf(state, shared)) : analysis;
  }

  /** A failing registry only disables the coordination signals; it never breaks a request. */
  private async countShared(fingerprint: string, key: string, now: number): Promise<number> {
    try {
      return await (this.fingerprints as FingerprintRegistry).record(fingerprint, key, now);
    } catch {
      return 1;
    }
  }

  private block(
    state: ClientState,
    now: number,
    base: Omit<Decision, 'action' | 'reason' | 'score'>,
    reason: DecisionReason,
    score: number,
    analysis?: PatternAnalysis,
  ): Decision {
    const duration = this.blockPolicy.strike(state, now);
    const decision: Decision = { ...base, action: 'block', reason, score, retryAfterMs: duration };
    if (analysis) decision.analysis = analysis;
    return decision;
  }

  private exempt(key: string, now: number, reason: Exemption): Decision {
    return {
      action: 'allow',
      reason,
      key,
      score: 0,
      limit: this.rateLimit.maxRequests,
      remaining: this.rateLimit.maxRequests,
      resetAt: now + this.rateLimit.windowMs,
      timestamp: now,
    };
  }

  private emit(decision: Decision): Decision {
    if (this.onDecision) {
      try {
        this.onDecision(decision);
      } catch {
        // A faulty logger must never break request handling.
      }
    }
    return decision;
  }
}

/** Decision fields known before the verdict (limit, remaining, reset…). */
type DecisionBase = Omit<Decision, 'action' | 'reason' | 'score'>;

/** Counts obtained from the shared registry. */
interface SharedCounts {
  coordinatedClients?: number;
  routeSwarmClients?: number;
  sequenceClients?: number;
}

/** Picks the most specific reason for a block. */
function reasonFor(analysis: PatternAnalysis): DecisionReason {
  const { signals, metrics } = analysis;
  if (signals.coordination >= 1 || signals.routeSwarm >= 1) return 'coordinated-attack';
  if (metrics.sequenceClients > 1 && signals.sequence >= 0.5) return 'coordinated-attack';
  if (signals.probing >= 0.5 || signals.notFound >= 0.5 || signals.methodTampering >= 0.5) {
    return 'scanning';
  }
  return 'bot-pattern';
}

/**
 * @param state - Client state.
 * @returns The latest end of any active block (global or per endpoint), for the store TTL.
 */
function latestBlock(state: ClientState): number {
  let latest = state.blockedUntil;
  for (const sub of Object.values(state.routeLimits ?? {})) latest = Math.max(latest, sub.blockedUntil);
  return latest;
}
