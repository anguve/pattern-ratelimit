# pattern-ratelimit

**Docs:** [English](docs/en/README.md) · [Español](docs/es/README.md) · [한국어](docs/ko/README.md) · [Русский](docs/ru/README.md) · [中文](docs/zh/README.md)

> Backend rate limiter that catches **machines pretending to be humans**, not just brute force.

Classic rate limiters count requests. Patient bots slip under them: one request every 5 s for a year,
`5 s → 1 min → 2 min → repeat`, or good bots that **fake randomness** and attack "every now and then".
`pattern-ratelimit` keeps a compact behavioural history per IP and runs **21 detectors**
(hypothesis tests, information theory and algorithmic complexity) to expose them, while leaving real
people alone. It also watches **what** clients ask for: request sequences repeated over and over (`A → B → A → B…`), IPs fixated on one route, swarms of IPs hitting
the same endpoint, route scans (404s) and vulnerability probes (`/.env`, `/wp-admin`…).

- 🔢 **Strong algorithms**: Rayleigh test, Kolmogorov–Smirnov, Lempel–Ziv complexity, sample entropy,
  Markov predictability, Shannon entropy, autocorrelation, Goh–Barabási burstiness/memory, Wilson score interval.
- 🕵️ **Anti-evasion**: catches cron jobs that skip beats, `sleep(randint())`, `random(a, b)` delays,
  periodic bursts, scripted navigation with human-like timing, and **botnets rotating IPs**.
- 🎯 **Calibrated**: 0 false positives over 600 simulated humans; see [Detection results](#detection-results).
- ⚙️ **Highly configurable**: a different `maxRequests` per endpoint (`POST /login` 6/min, `/api/**`
  60/min), readable durations (`"1m"`, `"1h30m"`), allowlists and exempt endpoints, all from one JSON file.
- 🚦 **Three outcomes**: `allow`, `challenge` (e.g. CAPTCHA) or `block` with exponential back-off.
- 🗄️ **Backend-ready**: in-memory LRU or Redis (`ioredis` / `node-redis`) for clusters; Express,
  Connect and `node:http` middleware; fail-open by default.
- 🧱 **SOLID architecture**: every detector, store, registry, fusion strategy, block policy and clock
  is an injectable abstraction.
- 📦 **Zero runtime dependencies**, strict TypeScript, JSDoc everywhere, ~99% test coverage.

---

## Table of contents

- [Quick start](#quick-start)
- [How detection works](#how-detection-works)
- [Detection results](#detection-results)
- [Usage](#usage)
- [Architecture (SOLID)](#architecture-solid)
- [Configuration](#configuration)
- [Development](#development)
- [Security](#security)
- [License](#license)

## Quick start

```bash
npm install pattern-ratelimit
```

```ts
import express from 'express';
import { BotGuard, createMiddleware } from 'pattern-ratelimit';

const guard = new BotGuard({ rateLimit: { windowMs: 60_000, maxRequests: 100 } });

const app = express();
app.use(createMiddleware(guard, { trustedProxyCount: 1 })); // 1 = one reverse proxy (nginx, ALB…)
app.get('/', (req, res) => res.send('hello human'));
app.listen(3000);
```

## How detection works

For every client key (IPv4, IPv6 `/64`, or a custom key) the guard stores the last 120 timestamps,
the active hours of the last week, up to 50 sessions (bursts) and the last 120 hashed routes. From the
intervals `Δᵢ = tᵢ − tᵢ₋₁` it computes:

### 1. Timing regularity: fixed or cyclic schedules

| Signal            | Algorithm                                                                    | Catches                                 |
| ----------------- | ---------------------------------------------------------------------------- | --------------------------------------- |
| `regularity`      | Coefficient of variation `CV = σ/μ`                                          | "Every 5 s" (`CV ≈ 0`; humans `≳ 1`)    |
| `entropy`         | Shannon entropy `H = −Σ pᵢ log₂ pᵢ` of log-binned `Δ`                        | Few distinct delays                     |
| `periodicity`     | Cycle search `match(p) = #{Δᵢ ≈ Δᵢ₋ₚ}/(n−p)`, `p ≤ 12`                       | `5 s → 1 min → 2 min → repeat`          |
| `autocorrelation` | `r_k = Σ(Δₜ−μ)(Δₜ₊ₖ−μ) / Σ(Δₜ−μ)²`                                           | Noisy cycles                            |
| `sampleEntropy`   | `SampEn(m=2, r=0.15) = −ln(A/B)` on `ln Δ` (Richman & Moorman)               | Series that keep repeating themselves   |
| `complexity`      | Lempel–Ziv (LZ76) complexity normalised by symbol entropy                    | Hidden scripts of **any** length        |
| `predictability`  | Markov chain `1 − H(Xₜ \| Xₜ₋₁)/H(Xₜ)` with Miller–Madow correction          | Next delay determined by the previous   |
| `phaseLock`       | **Rayleigh test** of `θₖ = 2π tₖ/T` over a period scan, Bonferroni-corrected | Cron/`setInterval` **that skips beats** |

### 2. Anti-evasion: bots that randomise their timing

| Signal                | Algorithm                                                                                 | Catches                                   |
| --------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------- |
| `quantization`        | Rayleigh test of `Δ mod 1 s` and `t mod 1 s`                                              | `sleep(randint(a, b))`, whole-second cron |
| `syntheticRandomness` | **Kolmogorov–Smirnov** fit to uniform / exponential, gated by Goh–Barabási memory `M ≈ 0` | `random(a, b)`, Poisson imitation         |

### 3. Behaviour and long horizon

| Signal              | Algorithm                                                         | Catches                                    |
| ------------------- | ----------------------------------------------------------------- | ------------------------------------------ |
| `continuity`        | Active hours / observed hours (≥ 24 h)                            | Clients that never sleep                   |
| `sessionCadence`    | CV + Rayleigh test of session starts (24 h / 7 d rhythms ignored) | "Attack for a minute every 2 hours"        |
| `sessionUniformity` | CV of session sizes                                               | Bursts of exactly N requests               |
| `navigation`        | Markov predictability + Lempel–Ziv of the route sequence          | Scripted flows with human-like timing      |
| `coordination`      | Phase-independent cycle fingerprint shared across clients         | **Botnets** running one script on many IPs |

### 4. Reconnaissance: what the client asks for

These signals look at **which routes** a client requests, not at timing, so they also catch bots
with perfectly human timing. Probing, scanning and swarms are **immediate**: they count from the
first request instead of waiting for history.

| Signal            | Algorithm                                                                                                                                              | Catches                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `sequence`        | Lag-`p` self-matching of the route sequence corrected for chance (Cohen's κ), per-step wait CV, rotation-invariant fingerprint shared across IPs       | **"One request, then another, repeat"**: `A → B → A → B`, `login → search → cart → …` |
| `routeFocus`      | Share of the top route, `(share − 0.8) / 0.2`, after ≥ 20 routes (health checks ignored)                                                               | One IP that only ever hits `POST /login`                                              |
| `routeSwarm`      | Clients fixated on the same route (Wilson lower bound of their share ≥ 0.5), shared registry                                                           | **Many IPs, few requests each, all on one endpoint** (credential stuffing)            |
| `notFound`        | Wilson 95% lower bound of distinct routes answered 404/405/410                                                                                         | Route enumeration (`/admin`, `/old`, `/api/v0`…)                                      |
| `methodTampering` | Distinct methods per path (≥ 5 of GET/POST/PUT/PATCH/DELETE; HEAD/OPTIONS ignored) + unusual methods (`TRACE`, `PROPFIND`, made-up verbs), `1 − 0.35ⁿ` | **Method enumeration**: trying every verb on `/api/users` to find an unprotected one  |
| `probing`         | Probe catalogue (`/.env`, `/.git`, `/wp-admin`, `/phpmyadmin`, `../`, `*.php`, `*.sql`…), `1 − 0.35ⁿ`                                                  | Vulnerability scanners. One probe gets a challenge; three get a block                 |

**Different methods, same request.** Every route is also analysed **without its method**. A bot that
rotates `POST /login`, `PUT /login` and `PATCH /login` is still fixated on `/login`, still part of a swarm on
`/login`, and still repeating its loop. A REST client using GET/PUT/PATCH/DELETE on its resources (4
methods) is not flagged; trying all 5 verbs on several paths is.

**Repeated sequences.** `sequence` looks for the shortest unit `p` such that `xᵢ = xᵢ₋ₚ` for most
requests. It subtracts the agreement expected by chance, `q = Σ fᵣ²`, so a visitor who simply opens
one page a lot is not cyclic. It then asks for extra evidence before blocking:

| Pattern                                                          | Outcome                                       |
| ---------------------------------------------------------------- | --------------------------------------------- |
| `A → B → A → B…` with human-like waits                           | `challenge` (people browse list ↔ detail too) |
| `A → B` with the **same wait before each step** (2 s, then 30 s) | `block` (per-step CV ≈ 0)                     |
| A loop of 3+ steps repeated near-exactly                         | `block`                                       |
| The same loop on several IPs, whatever step each starts at       | `block` as `coordinated-attack`               |
| A loop with 15% random requests mixed in                         | ~64% `challenge`                              |

The **Wilson lower bound** makes the evidence grow with the sample. One broken link gives a lower bound
of 0.21, not 100%, so it is ignored. Ten unknown routes out of ten give 0.72, which is a scan. Routes are
counted as **distinct** paths, so a user who keeps reloading a dead link counts once.

### Fusion and decision

Signals are fused with a **weighted noisy-OR**, so one strong signal is enough, and scaled by a
sample-size confidence, so a handful of requests can never get anyone blocked:

```
P(bot) = 1 − Π (1 − wᵢ · sᵢ)
score  = 1 − (1 − P_statistical · (1 − e^(−n / 12))) · (1 − P_immediate)
```

Every statistical test guards against small samples: Bonferroni correction for period scans, a
minimum number of template matches for SampEn, `2·k²` transitions for Markov chains, and `n ≥ 60` for
KS fits. These guards are what keep humans with short histories from being flagged.

Decision pipeline per request:

1. **Allowlisted?** → `allow`.
2. **Currently blocked?** → `block` (`blocked`).
3. **Sliding window** `estimate = previous · (1 − elapsed/window) + current > maxRequests` → `block` (`rate-limit`).
4. **Score ≥ 0.85** → `block`: `bot-pattern`, `coordinated-attack` (botnets, swarms) or `scanning` (probes, 404 scans). **≥ 0.6** → `challenge`.
5. Otherwise → `allow`.

Blocks last `blockDurationMs · 2^(strikes − 1)`, capped at `maxBlockDurationMs`; a bot that resumes the
pattern after a block is blocked again for twice as long.

## Detection results

Monte Carlo calibration with the deterministic generators in `__tests__/helpers/traffic.ts`. The
acceptance test `__tests__/integration/detection-matrix.test.ts` keeps it from regressing.

| Traffic                                                           | Outcome                                        |
| ----------------------------------------------------------------- | ---------------------------------------------- |
| Humans: 3 models, 600 runs (worst decision of each run)           | **0% challenged**, max score 0.21              |
| Fixed interval, ±20% jitter, 3-step cycle                         | 100% blocked                                   |
| Hidden 25-step cycle                                              | 95% blocked, 100% ≥ challenge                  |
| Cron that skips 35% of beats                                      | 100% blocked                                   |
| `sleep(randint(1, 20))` seconds                                   | 100% blocked                                   |
| Bursts of 10 requests every 2 h                                   | 100% blocked                                   |
| `random(2 s, 10 s)`                                               | 97% ≥ challenge, 65% blocked                   |
| Poisson (exponential) imitation                                   | 78% challenged, never blocked on timing alone  |
| Human timing + scripted routes                                    | challenged (navigation signal)                 |
| Same script on 4 IPs                                              | blocked as `coordinated-attack`                |
| Probes `/.env`, `/.git`, `/wp-login.php`…                         | blocked as `scanning` at the 3rd probe         |
| Enumerates routes that return 404                                 | blocked as `scanning` after ~5 distinct 404s   |
| Human timing, only `POST /login`                                  | blocked (`routeFocus`)                         |
| 15 IPs × 6 requests on `POST /login`                              | blocked as `coordinated-attack` (`routeSwarm`) |
| `A → B → A → B`: human waits / same waits / on 4 IPs              | challenged / blocked / `coordinated-attack`    |
| Humans alternating list ↔ detail 70% of the time, 200 runs        | 0 challenged                                   |
| Same path with GET, POST, PUT, DELETE, PATCH on 3 endpoints       | blocked as `scanning`                          |
| `TRACE` / `PROPFIND` / made-up methods                            | challenge at the 1st, block after              |
| Rotating methods on `/login` (fixation, loop, swarm)              | still blocked                                  |
| REST users (GET/POST/PUT/PATCH/DELETE + CORS `OPTIONS`), 200 runs | 0 challenged                                   |
| Humans with a hot route (40%) and 3% broken links, 300 runs       | 0 blocked, 1 challenged                        |

Run it yourself with `npm run demo`.

> **Honest limit:** a bot that draws i.i.d. delays from a human-like distribution is statistically
> indistinguishable from a person **by timing alone**. That is why the Poisson imitation is capped at
> `challenge`, and why navigation, continuity, session and coordination signals exist. Combine them with
> authentication and business limits for high-value endpoints.

## Usage

### Without a framework

```ts
const decision = await guard.check(clientIp, { route: 'POST /login' });

switch (decision.action) {
  case 'allow':
    break;
  case 'challenge':
    return showCaptcha();
  case 'block':
    return reply(429, { retryAfter: Math.ceil(decision.retryAfterMs! / 1000) });
}
```

### Express / Connect / `node:http`

```ts
app.use(
  createMiddleware(guard, {
    trustedProxyCount: 1, // only trust X-Forwarded-For from your own proxy
    trackRoutes: (req) => `${req.method} ${req.route?.path ?? req.path}`, // normalise /users/:id
    keyGenerator: (req) => req.headers['x-api-key'] as string | undefined, // optional
    onChallenge: (req, res) => res.redirect('/captcha'),
    failOpen: true, // store down → let traffic through (default)
    onError: (err) => logger.error(err),
  }),
);
// Downstream handlers can read req.botGuard (the Decision).
```

The middleware also reports the final status code of each request on `res.on('finish')`
(`trackResponses`, default `true`), which feeds the `notFound` scan detector. Without the middleware,
report it yourself:

```ts
const decision = await guard.check(ip, { route: 'GET /admin' });
// … handle the request …
await guard.recordResponse(ip, 'GET /admin', res.statusCode);
```

> **Normalise dynamic routes** (`/users/:id`) with `trackRoutes`. Otherwise every id is a
> "distinct route", and an id that does not exist returns 404. Add polling or health endpoints that
> clients legitimately hammer to `detection.routeFocus.ignoreRoutes`. If your backend really serves
> PHP, remove that pattern from `detection.scanning.probePatterns`.

See [`examples/http-server.ts`](examples/http-server.ts) (`npm run start:example`).

### Redis (several instances)

```ts
import Redis from 'ioredis';
import { BotGuard, RedisFingerprintRegistry, RedisStore, fromIoRedis } from 'pattern-ratelimit';

const adapter = fromIoRedis(new Redis(process.env.REDIS_URL));
const guard = new BotGuard({
  store: new RedisStore({ adapter }),
  fingerprints: new RedisFingerprintRegistry({ adapter }), // botnet detection across instances
});
```

With `node-redis`, use `fromNodeRedis(client)`. Any driver works: implement the three-method
`RedisAdapter` (`get`, `set` with TTL in ms, `del`).

### Custom detectors (Open/Closed)

```ts
import { BotGuard, createDefaultDetectors, type SignalDetector } from 'pattern-ratelimit';

const nightOwl: SignalDetector = {
  name: 'nightOwl',
  weight: 0.4,
  evaluate: (features) => ({ score: scoreNightActivity(features.timestamps) }),
};

const guard = new BotGuard({ detectors: [...createDefaultDetectors(), nightOwl] });
```

### Observability

```ts
const guard = new BotGuard({
  onDecision: (d) => {
    if (d.action !== 'allow') logger.warn({ key: d.key, action: d.action, reason: d.reason, score: d.score });
  },
});

await guard.analyze('203.0.113.7'); // full PatternAnalysis (signals + metrics) without registering a request
await guard.reset('203.0.113.7'); // manual unblock
```

## Architecture (SOLID)

```
src/
  core/types.ts                 Domain types (no dependencies)
  math/                         Pure algorithms, no domain knowledge
    statistics.ts               mean, variance, CV, median, Shannon entropy, autocorrelation
    patterns.ts                 log bins, cycle detection, noisy-OR
    complexity.ts               Lempel–Ziv, Miller–Madow, Markov predictability, sample entropy
    circular.ts                 resultant length, Rayleigh test, phase-lock scan, quantisation
    distribution.ts             Kolmogorov–Smirnov fits, burstiness, memory coefficient
    sequences.ts                request-sequence cycles, per-step rhythm, canonical rotation
  config/                       defaults.ts · validators.ts · resolve.ts · file.ts (ratelimit.config.json)
  detection/
    features.ts                 FeatureSet computed once per analysis
    PatternAnalyzer.ts          Runs detectors + fusion (depends on abstractions only)
    signals/
      SignalDetector.ts         Strategy interface
      timing/                   8 detectors (regularity … phaseLock)
      evasion/                  quantization, syntheticRandomness
      behaviour/                continuity, sessions, navigation, coordination, sequence, routeFocus, routeSwarm
      reconnaissance/           notFound (404 scans), probing (/.env, /wp-admin…), methodTampering
    fusion/                     ScoreFusion interface · NoisyOrFusion
    sessions/                   Session tracking and cadence analysis
    coordination/               Fingerprints · FingerprintRegistry · Memory/Redis registries
    reconnaissance/             probes.ts (RouteClassifier, probe catalogue) · routes.ts (focus, 404 stats) · methods.ts
  policy/                       ExemptionPolicy (interface + ListExemptionPolicy) · RouteMatcher (endpoint patterns)
  limiter/                      slidingWindow.ts · BlockPolicy.ts (ExponentialBackoffPolicy)
  storage/                      StateStore interface · clientState schema · memory/ · redis/
  network/                      normalize.ts · subnet.ts · extract.ts · IpMatcher.ts (IPs + CIDR)
  application/                  BotGuard (facade) · HistoryRecorder
  http/                         types.ts (RequestGuard abstraction) · middleware.ts
  shared/                       KeyedLock · hash · clock
```

| Principle                 | How it is applied                                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S**ingle responsibility | One class per signal; `HistoryRecorder` records, `BlockPolicy` punishes, `BotGuard` only orchestrates.                                                               |
| **O**pen/closed           | New detectors or fusion strategies are added by implementing an interface; the analyzer never changes.                                                               |
| **L**iskov substitution   | `MemoryStore`/`RedisStore` and `Memory`/`RedisFingerprintRegistry` are interchangeable behind their contracts.                                                       |
| **I**nterface segregation | Small contracts: `StateStore`, `FingerprintRegistry`, `SignalDetector`, `ScoreFusion`, `BlockPolicy`, `Clock`, `RequestGuard`, `RouteClassifier`, `ExemptionPolicy`. |
| **D**ependency inversion  | `BotGuard` receives every collaborator through its options; the HTTP layer depends on `RequestGuard`.                                                                |

Dependencies point inwards: `http → application → detection/limiter/storage → math/core`.

## Configuration

### Configuration file: limits per endpoint, allowlisted IPs and exempt endpoints

Put the IPs and endpoints that must **never** be limited or analysed in `ratelimit.config.json`. Copy
[`ratelimit.config.example.json`](ratelimit.config.example.json) to start. Its
[`$schema`](ratelimit.config.schema.json) gives autocompletion and validation in VS Code.

```json
{
  "$schema": "./node_modules/pattern-ratelimit/ratelimit.config.schema.json",
  "allowlist": ["127.0.0.1", "::1", "10.0.0.0/8", "2001:db8::/32", "service:internal-billing"],
  "exemptRoutes": ["GET /health", "GET /metrics", "/static/**", "POST /webhooks/*", "re:^/public/v[0-9]+/"],
  "rateLimit": { "windowMs": "1m", "maxRequests": 120, "blockDurationMs": "1m" },
  "routeLimits": [
    { "name": "login", "route": "POST /login", "maxRequests": 6, "window": "1m", "blockDuration": "5m" },
    { "name": "search", "route": "GET /search", "maxRequests": 30, "window": "1m" },
    { "name": "api", "route": "/api/**", "maxRequests": 60, "window": "1m" }
  ],
  "detection": { "blockThreshold": 0.85 },
  "middleware": { "trustedProxyCount": 1 }
}
```

```ts
import { BotGuard, createMiddleware, loadConfigFile } from 'pattern-ratelimit';

const config = loadConfigFile(); // argument → $RATELIMIT_CONFIG → ./ratelimit.config.json
const guard = new BotGuard({ ...config.guard, store });
app.use(createMiddleware(guard, config.middleware));
```

| Field                    | Accepts                                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allowlist`              | Exact IPv4/IPv6 addresses, **CIDR ranges** (`10.0.0.0/8`, `2001:db8::/32`) or plain keys (API keys, service names)                                                          |
| `exemptRoutes`           | `[METHOD ]/path`: method optional or `*`; `*` matches one segment, `**` any number of segments; `re:<regex>` for a regular expression. Query strings are ignored            |
| `routeLimits`            | Per-endpoint limits: `route` (pattern or list), `maxRequests`, `window`; optional `name`, `blockDuration`, `maxBlockDuration`, `strikeDecay`, `detection`. First match wins |
| `rateLimit`, `detection` | Same fields as the code options (`detection.scanning.probePatterns` as strings)                                                                                             |
| `middleware`             | `trustedProxyCount`, `trackRoutes`, `trackResponses`, `standardHeaders`, `statusCode`, `failOpen`                                                                           |

The file is validated at startup. **Unknown keys are an error**, so a typo such as `"alowlist"` does not
silently disable a protection. Allowlisted and exempt requests get `decision.reason` `allowlisted` or
`exempt-route` and leave no history. The same lists exist as code options (`allowlist`,
`exemptRoutes`), and you can inject your own `ExemptionPolicy`, for example one backed by a database.

> Exempt endpoints have **no limit at all**. Only exempt cheap, idempotent routes (health checks,
> static files, signed webhooks), never login or search.

#### Per-endpoint limits

A request must pass the global `rateLimit` **and** the first `routeLimits` rule matching its route.
Exceeding a rule blocks only the endpoints of that rule (`reason: 'route-rate-limit'`, `decision.rule`
holds its name), with its own exponential back-off. The rest of the site keeps working. `limit`,
`remaining` and the `RateLimit-*` headers follow the rule. Put specific rules before broad ones.

#### Durations

Every duration accepts milliseconds or a readable string: `"500ms"`, `"30s"`, `"1m"`, `"1h30m"`,
`"12h"`, `"7d"`, `"2w"`. `parseDuration()` is exported.

### Code options

All options are optional; invalid values throw a `RangeError` at construction time. The most useful
knobs (see `DetectionConfig` in `src/core/types.ts` for every field):

```ts
new BotGuard({
  store: new MemoryStore({ maxEntries: 100_000 }),
  fingerprints: new MemoryFingerprintRegistry({ windowMs: 3_600_000 }), // or false
  allowlist: ['10.0.0.5', '192.168.0.0/16'], // monitors are periodic: allowlist them!
  exemptRoutes: ['GET /health', '/static/**'],
  ipv6SubnetBits: 64,
  stateTtlMs: '7d',
  rateLimit: { windowMs: '1m', maxRequests: 100, blockDurationMs: '1m', maxBlockDurationMs: '1d' },
  routeLimits: [
    { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
    { name: 'api', route: ['/api/**', '/graphql'], maxRequests: 60, window: '1m' },
  ],
  detection: {
    historySize: 120, // more history = more statistical power (and memory)
    challengeThreshold: 0.6,
    blockThreshold: 0.85,
    quantization: { enabled: true }, // disable if your clock is not millisecond-precise
    sessions: { gapMs: 1_800_000, humanPeriodsMs: [86_400_000, 604_800_000] },
    weights: { syntheticRandomness: 0.92, navigation: 0.65 /* … */ },
  },
});
```

**Tuning tips**

- Real users challenged? Inspect `decision.analysis.signals` and lower the weight of the signal that fires.
- Bots slipping through? Raise `historySize` (statistical power grows with `√n`) or lower `blockThreshold`.
- APIs where clients legitimately poll (mobile apps, dashboards)? Key them by API key and allowlist the pollers.

## Development

```bash
npm install
npm test               # 221 tests (unit + integration + statistical acceptance)
npm run test:coverage  # coverage report in coverage/, thresholds enforced
npm run lint           # ESLint (typescript-eslint strict)
npm run typecheck      # tsc --noEmit
npm run format         # Prettier
npm run build          # compile to dist/
npm run docs           # API reference in docs/api/ (TypeDoc)
npm run docs:audit     # fail if any declaration lacks JSDoc
npm run demo           # traffic simulation table
```

Tests mirror the source layers: `__tests__/unit/<layer>/`, `__tests__/integration/`, and
`__tests__/helpers/traffic.ts` (seeded generators for humans and 10+ bot families).

## Security

See [SECURITY.md](SECURITY.md) for the threat model and how to report vulnerabilities.

## Author

**Andres Gutierrez Velez** · sr.willardkraft@gmail.com

## License

[MIT](LICENSE), free for personal and commercial use.
