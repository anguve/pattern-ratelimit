# pattern-ratelimit — Official documentation

**Languages:** **English** · [Español](../es/README.md) · [한국어](../ko/README.md) · [Русский](../ru/README.md) · [中文](../zh/README.md)

> Version 2.4 · Node.js ≥ 20 · TypeScript · zero runtime dependencies · MIT

---

## Contents

1. [What it is](#1-what-it-is)
2. [Why you need it](#2-why-you-need-it)
3. [Installation](#3-installation)
4. [Quick start](#4-quick-start)
5. [Understanding decisions](#5-understanding-decisions)
6. [Configuration file: limits per endpoint, allowlisted IPs and exempt endpoints](#6-configuration-file-limits-per-endpoint-allowlisted-ips-and-exempt-endpoints)
7. [Options reference](#7-options-reference)
8. [Several servers: Redis](#8-several-servers-redis)
9. [How detection works](#9-how-detection-works)
10. [Recipes](#10-recipes)
11. [Tuning and false positives](#11-tuning-and-false-positives)
12. [Limits](#12-limits)
13. [API reference and JSDoc](#13-api-reference-and-jsdoc)
14. [FAQ](#14-faq)

---

## 1. What it is

`pattern-ratelimit` is a **rate limiter and bot detector for Node.js backends**. It does two jobs:

1. **Classic rate limiting:** at most _N_ requests per window and per client (sliding window). Clients
   that keep coming back are blocked for longer each time (exponential back-off).
2. **Behavioural detection:** it keeps a small history per client and applies **21 statistical
   detectors**. These spot machines that pretend to be human even when they stay under the limit.

It works as an Express / Connect / `node:http` middleware or as a plain function you can call from
any framework (Fastify, NestJS, Koa, Hono, serverless…).

## 2. Why you need it

A classic limiter only counts requests. Patient bots know this and stay below the limit:

| What the bot does                                 | Classic limiter | pattern-ratelimit                       |
| ------------------------------------------------- | --------------- | --------------------------------------- |
| One request every 5 seconds for a year            | passes          | blocked (regularity, periodicity)       |
| 5 s → 1 min → 2 min → repeat                      | passes          | blocked (cycle detection)               |
| Random pauses to "look human" (`random(2s, 10s)`) | passes          | blocked (synthetic randomness)          |
| Cron that skips beats on purpose                  | passes          | blocked (phase locking)                 |
| Bursts of 10 requests every 2 hours               | passes          | blocked (session cadence)               |
| `GET /a → POST /b → GET /a → POST /b…`            | passes          | challenge / blocked (repeated sequence) |
| Only ever hits `POST /login` with human timing    | passes          | blocked (route focus)                   |
| 15 IPs, 6 requests each, all on `POST /login`     | passes          | blocked (route swarm)                   |
| Probes `/.env`, `/.git/config`, `/wp-admin`       | passes          | blocked (probing)                       |
| Enumerates routes that return 404                 | passes          | blocked (404 scan)                      |
| Tries GET, POST, PUT, DELETE, PATCH on each path  | passes          | blocked (method tampering)              |
| Same script on several IPs (botnet)               | passes          | blocked (coordination)                  |

Real people are left alone: in the calibration suite, **0 of 600 simulated humans** were challenged by
timing alone.

## 3. Installation

```bash
npm install pattern-ratelimit
# optional, only for several servers:
npm install ioredis   # or: npm install redis
```

## 4. Quick start

### Express

```ts
import express from 'express';
import { BotGuard, createMiddleware } from 'pattern-ratelimit';

const guard = new BotGuard({
  rateLimit: { windowMs: 60_000, maxRequests: 100 },
});

const app = express();
app.set('trust proxy', 1);
app.use(createMiddleware(guard, { trustedProxyCount: 1 })); // 1 = one reverse proxy in front
app.get('/', (req, res) => res.send('hello'));
app.listen(3000);
```

### `node:http`

```ts
import { createServer } from 'node:http';
import { BotGuard, createMiddleware } from 'pattern-ratelimit';

const protect = createMiddleware(new BotGuard());
createServer((req, res) => {
  void protect(req, res, () => res.end('ok'));
}).listen(3000);
```

### Any framework (manual call)

```ts
const decision = await guard.check(clientIp, { route: `${method} ${path}` });

if (decision.action === 'block') {
  reply
    .status(429)
    .header('Retry-After', Math.ceil((decision.retryAfterMs ?? 0) / 1000))
    .send();
} else if (decision.action === 'challenge') {
  // show a CAPTCHA, ask for 2FA, slow the client down…
}
// after answering, report the status (enables 404 scan detection):
await guard.recordResponse(clientIp, `${method} ${path}`, statusCode);
```

Pass `route` as `METHOD /path` **without** the query string, and normalise ids (`/users/:id`).
Several detectors (sequences, route focus, scanning, method tampering) rely on routes.

## 5. Understanding decisions

`check()` returns a `Decision`:

| Field          | Meaning                                             |
| -------------- | --------------------------------------------------- |
| `action`       | `allow`, `challenge` or `block`                     |
| `reason`       | Why (table below)                                   |
| `score`        | Bot probability in `[0, 1]`                         |
| `key`          | Client key (IPv4, or IPv6 grouped by `/64`)         |
| `limit`        | Configured `maxRequests`                            |
| `remaining`    | Requests left in the current window                 |
| `resetAt`      | When the window resets (epoch ms)                   |
| `retryAfterMs` | Remaining block time, for blocks                    |
| `rule`         | Name of the endpoint rule that applied, if any      |
| `analysis`     | Every signal score and metric (for logs and tuning) |

| `reason`             | `action`    | When                                                                   |
| -------------------- | ----------- | ---------------------------------------------------------------------- |
| `ok`                 | `allow`     | Looks human                                                            |
| `allowlisted`        | `allow`     | IP / CIDR / key in the allowlist                                       |
| `exempt-route`       | `allow`     | Endpoint in `exemptRoutes`                                             |
| `suspicious-pattern` | `challenge` | Score ≥ `challengeThreshold` (0.6)                                     |
| `rate-limit`         | `block`     | Too many requests in the window                                        |
| `route-rate-limit`   | `block`     | Endpoint limit (`routeLimits`) exceeded; only that endpoint is blocked |
| `bot-pattern`        | `block`     | Score ≥ `blockThreshold` (0.85)                                        |
| `coordinated-attack` | `block`     | Same pattern/route/sequence shared by several IPs                      |
| `scanning`           | `block`     | Vulnerability probes, 404 scans or method tampering                    |
| `blocked`            | `block`     | Still serving a previous block                                         |

Blocks last `blockDurationMs · 2^(strikes − 1)`, capped at `maxBlockDurationMs`. Strikes are forgotten
after `strikeDecayMs` of good behaviour.

The middleware sends the IETF `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers,
plus `Retry-After` on blocks. It answers blocks with a generic `429 {"error":"Too Many Requests"}`: scores
and reasons are **never** sent to the client. By default, challenges continue to your handler, and
`req.botGuard` holds the decision.

## 6. Configuration file: limits per endpoint, allowlisted IPs and exempt endpoints

Create `ratelimit.config.json` (start from `ratelimit.config.example.json`):

```json
{
  "$schema": "./node_modules/pattern-ratelimit/ratelimit.config.schema.json",
  "allowlist": ["127.0.0.1", "::1", "10.0.0.0/8", "192.168.0.0/16", "2001:db8::/32", "service:billing"],
  "exemptRoutes": ["GET /health", "GET /metrics", "/static/**", "POST /webhooks/*", "re:^/public/v[0-9]+/"],
  "rateLimit": { "windowMs": "1m", "maxRequests": 120, "blockDurationMs": "1m", "maxBlockDurationMs": "1d" },
  "routeLimits": [
    { "name": "login", "route": "POST /login", "maxRequests": 6, "window": "1m", "blockDuration": "5m" },
    {
      "name": "password",
      "route": ["POST /password/reset", "POST /password/forgot"],
      "maxRequests": 3,
      "window": "15m"
    },
    { "name": "search", "route": "GET /search", "maxRequests": 30, "window": "1m" },
    { "name": "api", "route": "/api/**", "maxRequests": 60, "window": "1m" },
    {
      "name": "exports",
      "route": "POST /reports/*/export",
      "maxRequests": 5,
      "window": "1h",
      "detection": false
    }
  ],
  "detection": { "challengeThreshold": 0.6, "blockThreshold": 0.85 },
  "middleware": { "trustedProxyCount": 1, "failOpen": true }
}
```

```ts
import { BotGuard, createMiddleware, loadConfigFile } from 'pattern-ratelimit';

const config = loadConfigFile(); // path argument → $RATELIMIT_CONFIG → ./ratelimit.config.json
const guard = new BotGuard({ ...config.guard });
app.use(createMiddleware(guard, config.middleware));
```

### `allowlist`: clients with no restriction

| Entry                | Matches                                       |
| -------------------- | --------------------------------------------- |
| `203.0.113.7`, `::1` | That address                                  |
| `10.0.0.0/8`         | Every IPv4 address in the range               |
| `2001:db8::/32`      | Every IPv6 address in the range               |
| `service:billing`    | That exact key (with a custom `keyGenerator`) |

### `exemptRoutes`: endpoints with no restriction

Format: `[METHOD ]/path`.

| Pattern                | Matches                                                 |
| ---------------------- | ------------------------------------------------------- |
| `GET /health`          | only `GET /health` (also `GET /health?full=1`)          |
| `/health`              | `/health` with any method                               |
| `* /webhooks/*`        | `/webhooks/stripe`, `/webhooks/github` (one segment)    |
| `/static/**`           | `/static/css/site.css`, `/static/js/a/b.js` (any depth) |
| `re:^/public/v[0-9]+/` | regular expression on the path                          |

Allowlisted and exempt requests are **neither limited nor recorded**. The file is validated at
startup, and **unknown keys are an error**, so a typo like `"alowlist"` never silently disables a
protection. The JSON Schema gives autocompletion and validation in VS Code.

> ⚠️ Exempt endpoints have **no limit at all**. Only exempt cheap routes such as health checks, static
> files and signed webhooks. Never exempt login, search or checkout.

The same lists can be passed in code: `new BotGuard({ allowlist: [...], exemptRoutes: [...] })`, or
your own `ExemptionPolicy` (for example backed by a database).

### `routeLimits`: a different limit per endpoint

The global `rateLimit` applies to every request of a client. `routeLimits` adds **independent limits
per endpoint**, for example login at 6 per minute, search at 30 per minute and the API at 60 per minute:

| Field              | Required | Description                                                                  |
| ------------------ | -------- | ---------------------------------------------------------------------------- |
| `route`            | yes      | Pattern or list of patterns (same syntax as `exemptRoutes`)                  |
| `maxRequests`      | yes      | Requests allowed per `window`                                                |
| `window`           | yes      | Window length (`"30s"`, `"1m"`, `"1h"`…)                                     |
| `name`             | no       | Stable name; counters survive restarts and reordering. Default: the patterns |
| `blockDuration`    | no       | First block when exceeded. Default: global `blockDurationMs`                 |
| `maxBlockDuration` | no       | Cap of the exponential back-off. Default: global `maxBlockDurationMs`        |
| `strikeDecay`      | no       | Clean time that forgets strikes. Default: global `strikeDecayMs`             |
| `detection`        | no       | `false` = volume limit only, no bot detection on these endpoints             |

- **The first matching rule wins.** Put specific rules (`POST /login`) before broad ones (`/api/**`).
- Exceeding an endpoint limit **blocks only that endpoint** (reason `route-rate-limit`): the rest of the
  site keeps working. Repeat offences double the block, like the global limit.
- The global limit still applies, so a client can never exceed `rateLimit.maxRequests` in total.
- `decision.limit` and `decision.remaining` (and the `RateLimit-*` headers) refer to the endpoint rule,
  and `decision.rule` holds its name.

The same rules work in code:

```ts
new BotGuard({
  rateLimit: { maxRequests: 300, windowMs: '1m' },
  routeLimits: [
    { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
    { name: 'api', route: '/api/**', maxRequests: 60, window: '1m' },
  ],
});
```

### Durations

Every duration, in the file or in code, accepts **milliseconds** (`60000`) or a **readable string**:
`"500ms"`, `"30s"`, `"1m"`, `"1h30m"`, `"12h"`, `"7d"`, `"2w"`. This applies to `rateLimit.*Ms`,
`stateTtlMs` and every `routeLimits` duration. `parseDuration('1h30m')` is exported too.

## 7. Options reference

### `new BotGuard(options)`

| Option            | Default                     | Description                                                  |
| ----------------- | --------------------------- | ------------------------------------------------------------ |
| `store`           | `MemoryStore`               | Where state lives (`MemoryStore`, `RedisStore`, or your own) |
| `rateLimit`       | see below                   | Volume limit                                                 |
| `detection`       | see below                   | Detector thresholds, weights and parameters                  |
| `allowlist`       | `[]`                        | IPs, CIDR ranges or keys with no restriction                 |
| `exemptRoutes`    | `[]`                        | Endpoint patterns with no restriction                        |
| `routeLimits`     | `[]`                        | Per-endpoint limits (see section 6)                          |
| `exemptions`      | list policy                 | Custom `ExemptionPolicy` (replaces both lists)               |
| `fingerprints`    | `MemoryFingerprintRegistry` | Shared registry for multi-IP attacks, or `false`             |
| `detectors`       | 21 built-in                 | Replace or extend the `SignalDetector`s                      |
| `fusion`          | `NoisyOrFusion`             | How signals are combined                                     |
| `blockPolicy`     | `ExponentialBackoffPolicy`  | How long blocks last                                         |
| `routeClassifier` | probe catalogue             | Decides which paths are vulnerability probes                 |
| `ipv6SubnetBits`  | `64`                        | IPv6 grouping prefix                                         |
| `stateTtlMs`      | 7 days                      | How long an idle client is remembered                        |
| `now`             | `Date.now`                  | Clock (tests)                                                |
| `onDecision`      | —                           | Callback for every decision (logs, metrics)                  |

**`rateLimit`:** `windowMs` 60 000 · `maxRequests` 100 · `blockDurationMs` 60 000 ·
`maxBlockDurationMs` 86 400 000 · `strikeDecayMs` 86 400 000.

**`detection` (most used):** `enabled` true · `historySize` 120 · `minSamples` 8 ·
`challengeThreshold` 0.6 · `blockThreshold` 0.85 · `weights.<signal>` · plus one section per detector
(`sequence`, `routeFocus`, `routeSwarm`, `scanning`, `methods`, `quantization`, `sessions`…). Every
field is documented in `DetectionConfig` (see the [API reference](#13-api-reference-and-jsdoc)).

Methods: `check(identifier, { route })`, `recordResponse(identifier, route, status)`,
`analyze(identifier)`, `inspect(identifier)`, `reset(identifier)`, `resolveKey(identifier)`.

### `createMiddleware(guard, options)`

| Option              | Default | Description                                                          |
| ------------------- | ------- | -------------------------------------------------------------------- |
| `trustedProxyCount` | `0`     | Proxies in front of you. `X-Forwarded-For` is ignored when `0`       |
| `trackRoutes`       | `true`  | Report `METHOD /path`, or a function that normalises it              |
| `trackResponses`    | `true`  | Report final status codes (404 scan detection)                       |
| `keyGenerator`      | IP      | Custom key (API key, user id…)                                       |
| `standardHeaders`   | `true`  | Send `RateLimit-*` headers                                           |
| `statusCode`        | `429`   | Status for blocks                                                    |
| `onBlocked`         | —       | Custom block response                                                |
| `onChallenge`       | —       | Custom challenge handling (e.g. redirect to CAPTCHA)                 |
| `failOpen`          | `true`  | If the store fails, let traffic through (`false`: forward the error) |
| `onError`           | —       | Notified of internal errors                                          |

## 8. Several servers: Redis

With more than one instance, share state and fingerprints through Redis:

```ts
import Redis from 'ioredis';
import { BotGuard, RedisStore, RedisFingerprintRegistry, fromIoRedis } from 'pattern-ratelimit';

const adapter = fromIoRedis(new Redis(process.env.REDIS_URL));
const guard = new BotGuard({
  store: new RedisStore({ adapter, prefix: 'prl:' }),
  fingerprints: new RedisFingerprintRegistry({ adapter }),
});
```

Use `fromNodeRedis(client)` for the `redis` package. Data read from Redis is size-limited and
schema-validated. If Redis goes down, the middleware lets traffic through by default (`failOpen`).

## 9. How detection works

Each client keeps a bounded history: the last 120 timestamps, active hours, sessions, hashed routes,
methods and response statuses. Memory per client stays constant. Every request, 21 detectors each
produce a score in `[0, 1]`:

| Family             | Detectors                                                                                                                                                                        | Catches                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **Timing**         | `regularity` (CV), `entropy` (Shannon), `periodicity` (cycles), `autocorrelation`, `sampleEntropy`, `complexity` (Lempel–Ziv), `predictability` (Markov), `phaseLock` (Rayleigh) | Fixed intervals, cycles, crons          |
| **Anti-evasion**   | `quantization` (`sleep(randint())`), `syntheticRandomness` (Kolmogorov–Smirnov + memory)                                                                                         | Bots that fake randomness               |
| **Behaviour**      | `continuity` (24/7), `sessionCadence`, `sessionUniformity`, `navigation`, `sequence`, `coordination`, `routeFocus`, `routeSwarm`                                                 | Bursts, scripts, loops, botnets, swarms |
| **Reconnaissance** | `probing` (`/.env`, `/wp-admin`…), `notFound` (Wilson bound on 404s), `methodTampering`                                                                                          | Scanners, route and method enumeration  |

Scores are fused with a weighted **noisy-OR**, so one strong signal is enough. Statistical detectors
are also scaled by a sample-size confidence, so a handful of requests never gets anyone blocked:

```
score = 1 − (1 − P_statistical · (1 − e^(−n/12))) · (1 − P_immediate)
```

Reconnaissance detectors are _immediate_: a request to `/.env` counts from the first request.

**Same request, different methods.** Every route is also analysed **without its method**, so rotating
`POST /login`, `PUT /login` and `PATCH /login` does not evade route focus, swarms or sequence detection.

**Small-sample guards** (Bonferroni corrections, Wilson bounds, minimum matches) are what keep real
users with short histories from being flagged.

## 10. Recipes

**Protect login against credential stuffing**

```ts
const loginGuard = new BotGuard({ rateLimit: { windowMs: 60_000, maxRequests: 10 } });

app.post(
  '/login',
  createMiddleware(loginGuard, {
    onChallenge: (req, res) => res.status(401).json({ captcha: true }),
  }),
  loginHandler,
);
```

**Behind Cloudflare / a load balancer**: set `trustedProxyCount` to the exact number of proxies.
Never trust `X-Forwarded-For` from the internet.

**Key by API key instead of IP**

```ts
createMiddleware(guard, { keyGenerator: (req) => req.headers['x-api-key'] as string | undefined });
```

**Normalise dynamic routes** (avoid fake "404 scans" and keep sequences meaningful)

```ts
createMiddleware(guard, { trackRoutes: (req) => `${req.method} ${req.route?.path ?? req.path}` });
```

**Logs and metrics**

```ts
new BotGuard({
  onDecision: (d) => d.action !== 'allow' && logger.warn({ key: d.key, reason: d.reason, score: d.score }),
});
```

**Custom detector**

```ts
import { createDefaultDetectors, type SignalDetector } from 'pattern-ratelimit';

const nightOwl: SignalDetector = {
  name: 'nightOwl',
  weight: 0.5,
  evaluate: (features) => ({ score: features.activeHours.length > 20 ? 1 : 0 }),
};
new BotGuard({ detectors: [...createDefaultDetectors(), nightOwl] });
```

## 11. Tuning and false positives

- **Read `decision.analysis.signals`** to see which detector fired, then lower its weight
  (`detection.weights.<name>`) or adjust its section.
- **Monitors and health checks** are periodic by design: allowlist their IPs or exempt their endpoints.
- **Polling endpoints** (notifications, dashboards): add them to `detection.routeFocus.ignoreRoutes`.
- **People going back and forth between a list and a detail page** produce `A → B → A → B`. That only gives
  a `challenge`. Raise `detection.sequence.minExcessTwoStep` if this pattern is common in your app.
- **Your backend really serves `.php`**: remove that rule from `detection.scanning.probePatterns`.
- **Clock without milliseconds**: disable `detection.quantization`.
- **Bots slipping through**: raise `historySize` or lower `blockThreshold`.

## 12. Limits

- A bot that draws random pauses from a human-like distribution **cannot** be told apart by timing alone.
  It reaches at most `challenge`, and the route, continuity and coordination signals cover the rest.
- The probe catalogue catches commodity scanners, not targeted attackers who only hit real routes.
- Detection needs history: statistical detectors start after `minSamples` (8) requests.
- Combine it with authentication and business limits on high-value endpoints.

See [SECURITY.md](../../SECURITY.md) for the full threat model.

## 13. API reference and JSDoc

Every public and internal declaration has JSDoc in English. Generate the HTML reference:

```bash
npm run docs        # → docs/api/index.html
npm run docs:check  # fails if any exported symbol is undocumented
npm run docs:audit  # fails if any declaration or file header is missing
```

## 14. FAQ

**Does it slow requests down?** Analysis is O(history) and works on bounded arrays (120 entries). It
takes microseconds to a few milliseconds and needs no network calls with `MemoryStore`.

**Does it store personal data?** Routes are stored as hashes, never raw URLs. State expires after
`stateTtlMs`.

**What happens when a blocked client comes back?** It is blocked again for twice as long, up to
`maxBlockDurationMs`.

**Can I unblock someone?** `await guard.reset(ip)`.

**Does it work with IPv6?** Yes. Addresses are grouped by `/64` by default, because one user usually
owns a whole `/64`.

---

Author: **Andres Gutierrez Velez** · License: [MIT](../../LICENSE)
