# Security Policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.x     | ✅        |
| < 1.0   | ❌        |

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Email **sr.willardkraft@gmail.com** with:

- a description of the issue and its impact,
- steps or a proof of concept to reproduce it,
- the affected version(s) and your environment,
- whether you would like to be credited.

What to expect:

| Step                           | Target time       |
| ------------------------------ | ----------------- |
| Acknowledgement                | 72 hours          |
| Initial assessment             | 7 days            |
| Fix or mitigation for critical | 30 days           |
| Public disclosure              | after a fix ships |

We follow coordinated disclosure and will credit reporters who wish it.

## Threat model and hardening notes

This library is **one layer of defence**, not a complete anti-bot solution. Keep these in mind:

1. **Client IP spoofing.** `X-Forwarded-For` is ignored unless you set `trustedProxyCount` to the exact
   number of reverse proxies you control. Setting it too high lets attackers pick their own key; setting
   it too low makes every user share the proxy's IP.
2. **IP rotation.** IPv6 addresses are grouped by `/64` by default (`ipv6SubnetBits`). Botnets and
   residential proxies can still rotate IPv4 addresses; combine IP keys with account/API-key keys
   (`keyGenerator`) for authenticated routes.
3. **Memory exhaustion.** `MemoryStore` is bounded (`maxEntries`, LRU eviction) and per-client history
   is capped (`historySize`, `maxTrackedHours`).
4. **Store tampering.** Data read from Redis is size-limited and schema-validated; invalid payloads are
   discarded. Protect Redis with authentication, TLS and network isolation anyway.
5. **Availability vs. safety.** The middleware **fails open** by default (if the store is down, traffic
   passes). Use `failOpen: false` on endpoints where blocking is preferable to exposure (e.g. login).
6. **Information leakage.** Blocked responses are a generic `429` with `Retry-After`; scores and reasons
   are never sent to the client. Do not expose `decision.analysis` in responses.
7. **Evasion.** A sophisticated bot can randomise timing to look human. Pattern detection raises the
   cost of automation; pair it with challenges (CAPTCHA, proof-of-work), authentication and
   server-side business limits.
8. **False positives.** Legitimate periodic clients — health checks, uptime monitors, webhooks, mobile
   apps polling in the background — look exactly like bots. Put them in `allowlist` or key them
   separately.
9. **Human-like randomisation.** A bot that draws i.i.d. delays from a human-like distribution cannot
   be separated from a person by timing alone; the exponential-fit test is therefore capped at
   `challenge`. Navigation, continuity, session and coordination signals, plus authentication, cover
   that gap.
10. **Clock precision.** The quantisation detector assumes millisecond timestamps. If your clock is
    coarser (e.g. whole seconds), set `detection.quantization.enabled = false` or every client will
    look quantised.
11. **Route privacy.** Routes are stored as 32-bit FNV-1a hashes; raw paths (which may contain personal
    data) are never persisted. Strip identifiers with `trackRoutes` if you need stronger guarantees.
12. **Multi-instance races.** Writes are serialised per key inside one process. Across several
    instances sharing Redis, concurrent requests for the same key may occasionally overwrite each
    other's latest timestamp; this slightly delays detection but never causes wrong blocks.
13. **Reconnaissance false positives.** Route-based signals depend on what your app serves:
    - Normalise dynamic paths with `trackRoutes`, so non-existent ids do not look like a 404 scan.
    - List polling endpoints in `routeFocus.ignoreRoutes`.
    - Remove probe patterns for technologies you really serve (for example `*.php`).
    - A very popular endpoint that every user legitimately hammers can look like a swarm; ignore it too.
14. **Probe catalogue is a deny-list.** It catches commodity scanners, not targeted attackers who
    only request real routes. Those are left to the timing, focus and swarm signals.
15. **Two-step loops are ambiguous.** `A → B → A → B` is also what a person going back and forth
    between a list and a detail page produces. On its own it only yields `challenge`. Blocking needs
    repeated waits, longer loops or other IPs sharing the loop. Raise `sequence.minExcessTwoStep` for
    apps where that browsing pattern is common.
16. **Exempt endpoints are unlimited.** `exemptRoutes` and `allowlist` bypass every check. Only exempt
    cheap, idempotent routes (health checks, static files, signed webhooks) and trusted networks. Keep
    `ratelimit.config.json` under code review: a broad entry such as `0.0.0.0/0` or `/**` disables the
    protection, and invalid entries fail at startup.
17. **Method tampering.** `methodTampering` flags enumeration and exotic verbs. It does not replace
    rejecting unsupported methods with `405` in your router.
18. **Per-endpoint limits match normalised routes.** `routeLimits` sees the route you pass to `check()`
    or `trackRoutes`. If an endpoint is reachable under several paths (trailing slash, case, aliases),
    normalise them or list every variant, or an attacker can spread requests across the variants. The
    global `rateLimit` still caps the total.

## Dependencies

The package has **zero runtime dependencies**. Development dependencies are audited in CI with
`npm audit`.
