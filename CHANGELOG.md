# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.4.0] - 2026-12-31

### Added

- **Per-endpoint limits** (`routeLimits`), in the configuration file and in code. For example,
  `POST /login` at 6 per minute and `/api/**` at 60 per minute:
  - Each rule takes `route` (one pattern or a list), `maxRequests` and `window`, plus optional `name`,
    `blockDuration`, `maxBlockDuration`, `strikeDecay` and `detection`.
  - The first matching rule wins. Exceeding it blocks **only those endpoints**, with the new reason
    `route-rate-limit` and its own exponential back-off. The global limit still applies.
  - `Decision.rule` names the rule that applied, and `limit`, `remaining` and the `RateLimit-*` headers
    follow that rule.
  - `detection: false` turns an endpoint into a pure volume limit.
  - Counters of rules removed from the configuration are dropped automatically.
- **Readable durations** everywhere: `"500ms"`, `"30s"`, `"1m"`, `"1h30m"`, `"7d"`, `"2w"` or plain
  milliseconds. They apply to `rateLimit.*Ms`, `stateTtlMs` and every `routeLimits` duration. New exports:
  `parseDuration`, `Duration`, `RateLimitInput`, `RouteLimits`, `RouteLimitRule` and `ResolvedRouteLimit`.
- Official guides in five languages: [English](docs/en/README.md), [Español](docs/es/README.md),
  [한국어](docs/ko/README.md), [Русский](docs/ru/README.md) and [中文](docs/zh/README.md).
- API reference with TypeDoc (`npm run docs`, `npm run docs:check`) and a JSDoc audit of every
  declaration (`npm run docs:audit`). Both run in CI.

### Changed

- The configuration file and its JSON Schema accept `routeLimits` and duration strings. Unknown keys
  inside `rateLimit` and inside each rule are now errors.

## [2.3.0] - 2026-12-31

### Added

- **Configuration file** `ratelimit.config.json`, loaded by `loadConfigFile()` (argument → `$RATELIMIT_CONFIG`
  → working directory):
  - Sections: `allowlist`, `exemptRoutes`, `rateLimit`, `detection` and `middleware`.
  - Strict validation: unknown keys are an error.
  - Ships with `ratelimit.config.example.json` and a JSON Schema for editor autocompletion.
- `allowlist` accepts **CIDR ranges** (IPv4 and IPv6) through the new `IpMatcher`, backed by `net.BlockList`.
- `exemptRoutes`: endpoints that are never limited nor analysed. Patterns use globs (`*`, `**`), an
  optional method or `re:` regexes, through `RouteMatcher`. These requests get the new decision reason `exempt-route`.
- `ExemptionPolicy` interface (`ListExemptionPolicy` by default), injectable through `BotGuard({ exemptions })`.
- `methodTampering` detector (21 in total). It catches the same path tried with many HTTP methods, and
  methods normal clients never send (`TRACE`, `PROPFIND`, made-up verbs). Blocks are reported as `scanning`.

### Changed

- Route fixation, swarms and repeated sequences are also analysed **per path, ignoring the method**, so
  rotating `POST`/`PUT`/`PATCH` on the same endpoint no longer evades them. The method history is stored in the new
  optional `ClientState.methods` field.

## [2.2.0] - 2026-12-31

### Added

- `sequence` detector (20 in total) for repeated request sequences (`A → B → A → B…`,
  `login → search → cart → …`):
  - Lag-`p` self-matching of the route sequence, corrected for chance agreement (Cohen's κ form).
  - Per-step rhythm: the CV of the wait before each step.
  - Persistence of near-exact loops of 3+ steps.
  - A rotation-invariant fingerprint, so the same loop on several IPs is reported as `coordinated-attack`.
- `detectSequenceCycle`, `phaseRhythmCv` and `canonicalRotation` in the math module; `detection.sequence` configuration.

### Changed

- Two-step loops with human-like waits stay at `challenge`, because people browsing list ↔ detail produce
  them too. They are blocked when the waits also repeat or other IPs share the loop.

## [2.1.0] - 2026-12-31

### Added

- Reconnaissance detection (19 detectors in total):
  - `routeFocus`: one client fixated on a single route (e.g. only `POST /login`), whatever its timing.
  - `routeSwarm`: many clients, few requests each, all fixated on the same route. Fixation requires
    the Wilson lower bound of the top-route share, and clients are counted in the shared fingerprint registry.
  - `notFound`: route enumeration, measured as the Wilson lower bound of distinct routes answered 404/405/410.
  - `probing`: vulnerability probes (`/.env`, `/.git`, `/wp-admin`, `/phpmyadmin`, path traversal,
    script extensions, dumps), through an injectable `RouteClassifier`.
- _Immediate_ detectors (`SignalDetector.immediate`) that score from the first request, outside the
  sample-size confidence.
- `BotGuard#recordResponse(identifier, route, status)`, and automatic status reporting in the middleware (`trackResponses`).
- New decision reason `scanning`; `wilsonLowerBound` in the math module.
- Configuration: `detection.routeFocus`, `detection.routeSwarm`, `detection.scanning`.

### Changed

- Fingerprint registry keys are now namespaced (`timing:` / `route:`).
- `ClientState` gains the optional fields `responses` and `probeHits`; 2.0 states stay valid.

## [2.0.0] - 2026-12-30

### Added

- Ten new statistical detectors (15 in total):
  - **Timing**: sample entropy (`SampEn`), Lempel–Ziv complexity, Markov predictability, and
    phase locking (Rayleigh test with Bonferroni-corrected period scan, catches cron jobs that skip beats).
  - **Anti-evasion**: clock quantisation (`sleep(randint())`), synthetic randomness (Kolmogorov–Smirnov
    fit to uniform/exponential generators, gated by the Goh–Barabási memory coefficient).
  - **Behaviour**: session cadence and session size uniformity (periodic bursts), scripted navigation
    (route sequence predictability), and coordinated attacks across IPs (cycle fingerprints).
- `FingerprintRegistry` with in-memory and Redis implementations; new decision reason `coordinated-attack`.
- `check(identifier, { route })` and automatic `METHOD /path` route tracking in the middleware (`trackRoutes`).
- Extensibility points: custom `SignalDetector`s, `ScoreFusion`, `BlockPolicy` and `Clock`.
- Statistical acceptance test (false-positive rate and detection rate per attack family).

### Changed

- **Breaking:** source reorganised by layer following SOLID (`core`, `math`, `config`, `detection`,
  `limiter`, `storage`, `network`, `application`, `http`, `shared`). The package entry point is unchanged.
- **Breaking:** `emptyAnalysis()` replaced by `PatternAnalyzer#empty()`; `analyzePattern()` accepts
  sessions, routes and a coordination count as a fourth argument.
- `ClientState` gains optional `sessions` and `routes`; states stored by 1.x remain valid.
- The middleware depends on the `RequestGuard` abstraction instead of the concrete `BotGuard`.

### Fixed

- Small-sample guards prevent false positives on short histories (minimum template matches for
  SampEn, `2·k²` transitions for Markov chains, `n ≥ 60` for KS fits).

## [1.0.0] - 2026-12-30

### Added

- `BotGuard`: combined volumetric + behavioural rate limiter with `allow` / `challenge` / `block` decisions.
- Sliding-window-counter limiter (O(1) memory per client).
- Exponential back-off blocks (`base · 2^(strikes−1)`, capped) with strike decay.
- Statistical detector with five signals: regularity (coefficient of variation), log-binned Shannon
  entropy, repeating-cycle detection, autocorrelation and 24/7 continuity, fused by a weighted noisy-OR
  and scaled by a sample-size confidence.
- `MemoryStore` (bounded LRU with TTL) and `RedisStore` (driver-agnostic, with `ioredis` and
  `node-redis` adapters, validated payloads).
- IP normalisation (IPv4-mapped IPv6, ports, zones), IPv6 `/64` grouping and safe `X-Forwarded-For` parsing.
- Connect/Express/`node:http` middleware with IETF `RateLimit-*` and `Retry-After` headers, fail-open
  by default.
- Traffic simulation demo (`npm run demo`) and HTTP server example.
- Jest test suite with enforced coverage thresholds.
