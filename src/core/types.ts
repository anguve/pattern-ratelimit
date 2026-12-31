/**
 * Shared public types for the pattern-aware rate limiter.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/** What the caller should do with the request. */
export type Action = 'allow' | 'challenge' | 'block';

/** Why a decision was taken. */
export type DecisionReason =
  | 'ok'
  | 'allowlisted'
  | 'exempt-route'
  | 'rate-limit'
  | 'route-rate-limit'
  | 'bot-pattern'
  | 'coordinated-attack'
  | 'scanning'
  | 'suspicious-pattern'
  | 'blocked';

/**
 * State of the sliding-window counter (two adjacent fixed windows).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface WindowState {
  /** Start (epoch ms) of the current fixed window. */
  start: number;
  /** Requests counted in the current fixed window. */
  current: number;
  /** Requests counted in the previous fixed window. */
  previous: number;
}

/**
 * Everything persisted per client key (IP, IPv6 subnet or custom key).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface ClientState {
  /** Schema version, so persisted data can be migrated safely. */
  version: 1;
  /** Most recent request timestamps (epoch ms), ascending, capped to `historySize`. */
  timestamps: number[];
  /** Distinct epoch hours (`floor(ms / 3_600_000)`) in which the client was active, ascending. */
  activeHours: number[];
  /** Sliding-window counter. */
  window: WindowState;
  /** Number of times the client has been blocked (drives exponential back-off). */
  strikes: number;
  /** Epoch ms of the last strike (0 = never). */
  lastStrikeAt: number;
  /** Epoch ms until which the client is blocked (0 = not blocked). */
  blockedUntil: number;
  /** Long-horizon bursts of activity (optional for backward compatibility). */
  sessions?: SessionRecord[];
  /** Hashed routes of the latest requests (only when routes are reported). */
  routes?: string[];
  /** Latest responses as `"<routeHash>:<status>"` (only when responses are reported). */
  responses?: string[];
  /** Requests to paths that only scanners ask for (`/.env`, `/wp-admin`, `../`…). */
  probeHits?: number;
  /** Latest requests as `"<pathHash>:<METHOD>"` (aligned with `routes`). */
  methods?: string[];
  /** Counters and blocks of per-endpoint limits, by rule name. */
  routeLimits?: Record<string, RouteLimitState>;
}

/**
 * Strike bookkeeping shared by global and per-endpoint blocks.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface StrikeState {
  /** Consecutive blocks not yet forgiven. */
  strikes: number;
  /** Time of the last strike (epoch ms). */
  lastStrikeAt: number;
  /** End of the current block (epoch ms; `0` = not blocked). */
  blockedUntil: number;
}

/**
 * State of one per-endpoint limit for one client.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RouteLimitState extends StrikeState {
  /** Sliding-window counter of the endpoint. */
  window: WindowState;
}

/**
 * A burst of activity: requests separated by less than `sessions.gapMs`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface SessionRecord {
  start: number;
  end: number;
  count: number;
}

/**
 * Individual bot-likeness signals, each normalised to `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface SignalScores {
  /** Low coefficient of variation of inter-arrival times (metronome-like timing). */
  regularity: number;
  /** Low Shannon entropy of log-binned intervals (few distinct delays). */
  entropy: number;
  /** A repeating cycle of intervals was found (e.g. 5s → 1m → 2m → repeat). */
  periodicity: number;
  /** Strong autocorrelation of the interval series at some lag. */
  autocorrelation: number;
  /** Activity spread over (almost) every hour of the day — no human sleeps that little. */
  continuity: number;
  /** Low sample entropy of log-intervals: the series keeps repeating itself. */
  sampleEntropy: number;
  /** Low Lempel–Ziv complexity: hidden structure such as long scripted cycles. */
  complexity: number;
  /** The next delay is predictable from the previous one (Markov chain). */
  predictability: number;
  /** Requests are phase-locked to a clock (cron / setInterval), even with skipped beats. */
  phaseLock: number;
  /** Delays or timestamps cluster on whole seconds (`sleep(randint(a, b))`). */
  quantization: number;
  /** Delays fit a textbook generator (uniform or exponential) with no human memory. */
  syntheticRandomness: number;
  /** Bursts start on a regular, non-human cadence (e.g. every 2 h). */
  sessionCadence: number;
  /** Bursts always contain about the same number of requests. */
  sessionUniformity: number;
  /** Visited routes follow a scripted, predictable sequence. */
  navigation: number;
  /** Several clients (IPs) share the same timing fingerprint: a distributed attack. */
  coordination: number;
  /** The client repeats the same sequence of requests (A → B → A → B…), optionally with the same waits. */
  sequence: number;
  /** The client keeps hitting the same route (e.g. only `POST /login`). */
  routeFocus: number;
  /** Many clients fixated on the same route: a distributed attack on one endpoint. */
  routeSwarm: number;
  /** High share of distinct routes answered 404/405/410 (Wilson lower bound): route scanning. */
  notFound: number;
  /** Requests to paths that have nothing to do with the app (vulnerability probes). */
  probing: number;
  /** Same path tried with many HTTP methods, or methods normal clients never send. */
  methodTampering: number;
}

/**
 * A repeating cycle found in the interval series.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface CycleMatch {
  /** Number of intervals in one cycle (1 = fixed interval). */
  period: number;
  /** Fraction of `Δᵢ ≈ Δᵢ₋ₚ` comparisons that matched, in `[0, 1]`. */
  matchRatio: number;
  /** Median interval (ms) of every position of the cycle. */
  template: number[];
}

/**
 * Raw metrics computed by the detectors, useful for logging and tuning.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface PatternMetrics {
  meanIntervalMs: number;
  coefficientOfVariation: number;
  normalizedEntropy: number;
  cycle: CycleMatch | null;
  maxAutocorrelation: number;
  autocorrelationLag: number;
  activeHourRatio: number;
  observedHours: number;
  /** `SampEn(m, r)` of `ln Δ` (`Infinity` when undefined). */
  sampleEntropy: number;
  /** Entropy-normalised Lempel–Ziv complexity of the symbolised intervals. */
  lempelZiv: number;
  /** First-order Markov predictability of the symbolised intervals. */
  markovPredictability: number;
  /** Best phase-locking period found (Rayleigh test), if any. */
  phaseLock: { periodMs: number; resultantLength: number; adjustedPValue: number } | null;
  /** Best clock-quantisation result, if any. */
  quantization: { modulusMs: number; resultantLength: number; adjustedPValue: number } | null;
  /** KS distance `D·√n` to a uniform distribution. */
  uniformFit: number;
  /** KS distance `D·√n` to a shifted exponential distribution. */
  exponentialFit: number;
  /** Goh–Barabási burstiness `B`. */
  burstiness: number;
  /** Goh–Barabási memory coefficient `M` of `ln Δ`. */
  memory: number;
  /** Sessions tracked. */
  sessionCount: number;
  /** Distinct routes in the navigation history. */
  distinctRoutes: number;
  /** Fingerprint of the detected cycle (for coordination), if any. */
  fingerprint: string | null;
  /** Distinct clients that recently shared the fingerprint. */
  coordinatedClients: number;
  /** Length of the repeating request sequence (0 = none). */
  sequencePeriod: number;
  /** Share of requests matching the request made one unit earlier. */
  sequenceMatchRatio: number;
  /** Repetitions of the sequence in the history. */
  sequenceRepetitions: number;
  /** Mean per-step CV of the waits (≈ 0 ⇒ same pause before each step), or `null`. */
  sequenceRhythmCv: number | null;
  /** Rotation-invariant fingerprint of the repeated sequence, if strong. */
  sequenceFingerprint: string | null;
  /** Distinct clients repeating the same sequence. */
  sequenceClients: number;
  /** Share of the most requested route among the latest routes. */
  topRouteShare: number;
  /** Hash of the route the client is fixated on, if any. */
  focusedRoute: string | null;
  /** Distinct clients recently fixated on the same route. */
  routeSwarmClients: number;
  /** Distinct routes answered with a "not found" status / distinct routes answered. */
  notFoundRatio: number;
  /** Wilson 95% lower bound of `notFoundRatio`. */
  notFoundLowerBound: number;
  /** Vulnerability-probe requests seen. */
  probeHits: number;
  /** Requests with a non-standard method (TRACE, PROPFIND, made-up verbs…). */
  unusualMethods: number;
  /** Paths requested with many different methods. */
  enumeratedPaths: number;
  /** Most active methods seen on a single path. */
  maxMethodsPerPath: number;
}

/**
 * Full result of the statistical analysis of a client's request timing.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface PatternAnalysis {
  /** Number of inter-arrival intervals analysed. */
  samples: number;
  /** Final bot score in `[0, 1]` (noisy-OR of weighted signals × confidence). */
  score: number;
  /** Confidence in `[0, 1]` derived from the sample size. */
  confidence: number;
  /** Per-signal scores (built-in signals plus any custom detector). */
  signals: SignalScores & Record<string, number>;
  /** Raw metrics, useful for logging and tuning. */
  metrics: PatternMetrics;
}

/**
 * Decision returned for every checked request.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface Decision {
  action: Action;
  reason: DecisionReason;
  /** Normalised key the decision applies to. */
  key: string;
  /** Bot score in `[0, 1]` (0 when no analysis ran). */
  score: number;
  /** Configured request limit per window. */
  limit: number;
  /** Requests left in the current sliding window. */
  remaining: number;
  /** Epoch ms when the current window resets. */
  resetAt: number;
  /** Milliseconds the client must wait before retrying (only when blocked). */
  retryAfterMs?: number;
  /** Pattern analysis, when it was performed. */
  analysis?: PatternAnalysis;
  /** Epoch ms when the decision was taken. */
  timestamp: number;
  /** Name of the per-endpoint limit that applied (`limit`/`remaining` then refer to it). */
  rule?: string;
}

/**
 * A duration: milliseconds as a number, or a human-readable string such as
 * `"500ms"`, `"30s"`, `"1m"`, `"1h30m"`, `"7d"` or `"2w"`.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export type Duration = number | string;

/**
 * Rate-limit options as accepted from users and configuration files:
 * every `*Ms` field takes milliseconds or a {@link Duration} string (`"1m"`).
 *
 * @example
 * { maxRequests: 60, windowMs: '1m', blockDurationMs: '5m', maxBlockDurationMs: '1d' }
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RateLimitInput {
  /** Requests allowed per window. */
  maxRequests?: number;
  /** Window length. */
  windowMs?: Duration;
  /** First block duration. */
  blockDurationMs?: Duration;
  /** Cap of the exponential back-off. */
  maxBlockDurationMs?: Duration;
  /** Clean behaviour needed to forget strikes. */
  strikeDecayMs?: Duration;
}

/**
 * Classic volumetric limits.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RateLimitConfig {
  /** Sliding window length in ms. Default `60_000`. */
  windowMs: number;
  /** Max requests allowed per window. Default `100`. */
  maxRequests: number;
  /** Base block duration in ms; doubles with every strike. Default `60_000`. */
  blockDurationMs: number;
  /** Upper bound for the exponential back-off. Default `86_400_000` (24 h). */
  maxBlockDurationMs: number;
  /** Strikes are forgotten after this much clean time. Default `86_400_000`. */
  strikeDecayMs: number;
}

/**
 * Tuning knobs of the statistical detector.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface DetectionConfig {
  /** Turns pattern detection on/off. Default `true`. */
  enabled: boolean;
  /** Number of timestamps kept per client. Default `120`. */
  historySize: number;
  /** Minimum intervals before any score is produced. Default `8`. */
  minSamples: number;
  /** `n₀` in `confidence = 1 − e^(−n/n₀)`. Default `12`. */
  confidenceScale: number;
  /** Score at/above which the action is `challenge`. Default `0.6`. */
  challengeThreshold: number;
  /** Score at/above which the action is `block`. Default `0.85`. */
  blockThreshold: number;
  /** CV at/above which timing is considered fully human. Default `0.5`. */
  maxHumanCv: number;
  /** Resolution of the logarithmic histogram. Default `4` bins per octave. */
  binsPerOctave: number;
  /** Bins used to normalise entropy: `Hmax = log₂(min(n, bins))`. Default `16`. */
  entropyReferenceBins: number;
  cycle: {
    /** Longest cycle searched (in intervals). Default `12`. */
    maxPeriod: number;
    /** Relative tolerance when comparing intervals. Default `0.15`. */
    relativeTolerance: number;
    /** Absolute tolerance (ms) for very short intervals. Default `50`. */
    absoluteToleranceMs: number;
    /** A cycle must repeat at least this many times. Default `3`. */
    minRepetitions: number;
    /** Match ratio mapped to a score of 0. Default `0.5`. */
    minMatchRatio: number;
  };
  autocorrelation: {
    /** Largest lag evaluated. Default `12`. */
    maxLag: number;
    /** Autocorrelation mapped to a score of 0. Default `0.3`. */
    threshold: number;
  };
  continuity: {
    /** Minimum observed span (hours) before this signal counts. Default `24`. */
    minObservedHours: number;
    /** Active-hour ratio considered still human. Default `0.6`. */
    humanMaxRatio: number;
    /** Hours of history retained. Default `168` (one week). */
    maxTrackedHours: number;
  };
  /** Resolution of the symbols used by complexity/predictability tests. Default `2`. */
  symbolBinsPerOctave: number;
  sampleEntropy: {
    /** Template length `m`. Default `2`. */
    dimension: number;
    /** Radius `r` on `ln Δ` (≈ relative tolerance). Default `0.15`. */
    tolerance: number;
    /** Template matches required for a reliable estimate. Default `10`. */
    minMatches: number;
    /** SampEn at/below which the score is 1. Default `0.3`. */
    regularBelow: number;
    /** SampEn at/above which the score is 0. Default `1.5`. */
    humanAbove: number;
  };
  complexity: {
    /** Normalised LZ at/below which the score is 1. Default `0.35`. */
    regularBelow: number;
    /** Normalised LZ at/above which the score is 0. Default `0.75`. */
    humanAbove: number;
  };
  predictability: {
    /** Predictability mapped to 0. Default `0.5`. */
    humanBelow: number;
    /** Required transitions per cell of the Markov matrix. Default `2`. */
    samplesPerCell: number;
  };
  phase: {
    /** Relative search width around candidate periods. Default `0.05`. */
    searchWidth: number;
    /** Grid steps per candidate. Default `200`. */
    steps: number;
    /** Periods the data must span. Default `4`. */
    minCycles: number;
    /** `−log₁₀ p_adj` mapped to 0. Default `3`. */
    significance: number;
    /** `−log₁₀ p_adj` mapped to 1. Default `8`. */
    fullSignificance: number;
  };
  quantization: {
    /** Disable if your clock is not millisecond-precise. Default `true`. */
    enabled: boolean;
    /** Units tested, in ms. Default `[1000]`. */
    moduliMs: number[];
  };
  randomness: {
    /** Uniform-fit `D·√n` at/below which the score is 1. Default `1.0`. */
    uniformFitBelow: number;
    /** Uniform-fit `D·√n` at/above which the score is 0. Default `1.8`. */
    uniformNoFitAbove: number;
    /** Exponential-fit `D·√n` at/below which the score is 1. Default `0.9`. */
    exponentialFitBelow: number;
    /** Exponential-fit `D·√n` at/above which the score is 0. Default `1.5`. */
    exponentialNoFitAbove: number;
    /** Max contribution of the exponential test (it overlaps with humans). Default `0.75`. */
    exponentialMaxScore: number;
    /** `|M|` up to which delays count as memoryless. Default `0.1`. */
    memorylessBelow: number;
    /** `|M|` from which delays count as human-correlated. Default `0.3`. */
    memoryAbove: number;
    /** Intervals needed before the test counts at all. Default `60`. */
    minSamples: number;
    /** Intervals at which the test counts fully. Default `100`. */
    fullSamples: number;
  };
  sessions: {
    /** Inactivity that closes a session. Default 30 min. */
    gapMs: number;
    /** Sessions retained. Default `50`. */
    maxTracked: number;
    /** Sessions required before scoring. Default `6`. */
    minSessions: number;
    /** CV of session sizes mapped to 0. Default `0.3`. */
    maxSizeCv: number;
    /** Human rhythms ignored by the cadence test. Default 24 h and 7 d. */
    humanPeriodsMs: number[];
    /** Relative tolerance around human rhythms. Default `0.1`. */
    humanPeriodTolerance: number;
  };
  navigation: {
    /** Routes retained. Default `120`. */
    historySize: number;
    /** Distinct routes required before scoring. Default `3`. */
    minDistinctRoutes: number;
  };
  coordination: {
    /** Periodicity required to fingerprint a client. Default `0.5`. */
    minPeriodicity: number;
    /** Clients sharing a fingerprint for a full score. Default `3`. */
    clientsForFullScore: number;
  };
  sequence: {
    /** Longest repeating unit searched, in requests. Default `12`. */
    maxPeriod: number;
    /** Minimum repetitions before scoring (full strength at twice this). Default `4`. */
    minRepetitions: number;
    /** Chance-corrected match ratio mapped to 0, for loops of 3+ steps. Default `0.4`. */
    minExcess: number;
    /** Same for 2-step loops (A ↔ B), which humans produce more often. Default `0.6`. */
    minExcessTwoStep: number;
    /** Score of a route loop with no extra evidence. Default `0.65`. */
    baseScore: number;
    /** Per-step wait CV regarded as scripted. Default `0.15`. */
    regularRhythmCv: number;
    /** Per-step wait CV regarded as human. Default `0.5`. */
    humanRhythmCv: number;
    /** Match ratio mapped to 0 for the persistence evidence (1 ⇒ exact). Default `0.9`. */
    exactMatchRatio: number;
    /** Near-exact repetitions that are conclusive on their own. Default `24`. */
    fullRepetitions: number;
  };
  routeFocus: {
    /** Routes needed before the per-client focus counts. Default `20`. */
    minRoutes: number;
    /** Share of the top route mapped to 0 (1.0 ⇒ score 1). Default `0.8`. */
    focusShare: number;
    /** Routes never considered (health checks, favicon…), as `"METHOD /path"`. */
    ignoreRoutes: string[];
  };
  routeSwarm: {
    /** Requests a client needs before it can count toward a swarm. Default `5`. */
    minRequests: number;
    /** Wilson lower bound of the top-route share needed to count as fixated. Default `0.5`. */
    minFocusBound: number;
    /** Fixated clients on one route for a full score. Default `10`. */
    clientsForFullScore: number;
  };
  methods: {
    /** Methods regarded as normal. Default: GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS. */
    standard: string[];
    /** Methods browsers send on their own (never count toward enumeration). Default: HEAD, OPTIONS. */
    passive: string[];
    /** Distinct active methods on one path that count as enumeration. Default `5`. */
    minMethodsPerPath: number;
    /** Enumerated paths for a full score. Default `2`. */
    pathsForFullScore: number;
    /** Score of `n` unusual-method requests: `1 − base^n`. Default `0.35`. */
    unusualBase: number;
  };
  scanning: {
    /** Statuses meaning "this route does not exist". Default `[404, 405, 410]`. */
    notFoundStatuses: number[];
    /** Not-found lower bound still considered human. Default `0.15`. */
    humanRate: number;
    /** Not-found lower bound mapped to a full score. Default `0.5`. */
    scannerRate: number;
    /** z of the Wilson interval. Default `1.96` (95%). */
    z: number;
    /** Paths only scanners request. */
    probePatterns: readonly RegExp[];
    /** Score of `n` probes: `1 − base^n`. Default `0.35` (1 probe ⇒ challenge, 3 ⇒ block). */
    probeBase: number;
  };
  /** Weight of each signal in the noisy-OR, each in `[0, 1]`. */
  weights: SignalScores;
}

/** Recursively optional version of `T`. */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[] | RegExp
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};
