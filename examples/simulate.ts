/**
 * Demo: replays simulated traffic profiles through a BotGuard and prints
 * what the detector concluded for each one.
 *
 * Run with: `npm run demo`
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
import * as traffic from '../__tests__/helpers/traffic';
import { BotGuard, MemoryFingerprintRegistry, type Decision, type SignalScores } from '../src';

const START = Date.UTC(2026, 0, 1) + 123;
const HOUR = 3_600_000;

interface Profile {
  name: string;
  ips: string[];
  timestamps: number[];
  routes?: string[];
  /** Status the app answers for a route (default 200). */
  status?: (route: string) => number;
}

const rng = traffic.mulberry32(2026);
const shopRoutes = ['GET /login', 'POST /login', 'GET /search', 'GET /item/42', 'POST /cart'];
const humanRoutes = (n: number) =>
  Array.from(
    { length: n },
    () =>
      ['GET /', 'GET /search', 'GET /item', 'GET /help', 'POST /cart', 'GET /account'][
        Math.floor(rng() * 6)
      ]!,
  );

const profiles: Profile[] = [
  {
    name: 'Human (log-normal think time)',
    ips: ['198.51.100.10'],
    timestamps: traffic.humanTimestamps(START, 150, rng),
    routes: humanRoutes(150),
  },
  {
    name: 'Human (sessions, memory)',
    ips: ['198.51.100.11'],
    timestamps: traffic.sessionHumanTimestamps(START, 200, rng),
    routes: humanRoutes(200),
  },
  { name: 'Bot: every 5 s', ips: ['203.0.113.1'], timestamps: traffic.patternTimestamps(START, 120, [5000]) },
  {
    name: 'Bot: 5 s ± 20% jitter',
    ips: ['203.0.113.2'],
    timestamps: traffic.patternTimestamps(START, 120, [5000], rng, 0.2),
  },
  {
    name: 'Bot: 5 s → 1 min → 2 min (repeat)',
    ips: ['203.0.113.3'],
    timestamps: traffic.patternTimestamps(START, 120, [5000, 60_000, 120_000], rng, 0.05),
  },
  {
    name: 'Bot: hidden 25-step cycle',
    ips: ['203.0.113.4'],
    timestamps: traffic.patternTimestamps(
      START,
      150,
      Array.from({ length: 25 }, () => Math.round(2000 + rng() * 60_000)),
      rng,
      0.03,
    ),
  },
  {
    name: 'Evasive: cron 1 min, skips 35% of beats',
    ips: ['203.0.113.5'],
    timestamps: traffic.cronBotTimestamps(START, 120, rng, 60_000, 0.35),
  },
  {
    name: 'Evasive: sleep(randint(1, 20)) s',
    ips: ['203.0.113.6'],
    timestamps: traffic.integerSleepBotTimestamps(START, 120, rng, 1, 20),
  },
  {
    name: 'Evasive: random(2 s, 10 s)',
    ips: ['203.0.113.7'],
    timestamps: traffic.uniformBotTimestamps(START, 150, rng, 2000, 10_000),
  },
  {
    name: 'Evasive: Poisson imitation',
    ips: ['203.0.113.8'],
    timestamps: traffic.exponentialBotTimestamps(START, 150, rng, 15_000),
  },
  {
    name: 'Evasive: bursts of 10 every 2 h',
    ips: ['203.0.113.9'],
    timestamps: traffic.burstBotTimestamps(START, 200, rng, 2 * HOUR, 10),
  },
  {
    name: 'Evasive: human timing, scripted routes',
    ips: ['203.0.113.10'],
    timestamps: traffic.humanTimestamps(START, 120, rng),
    routes: Array.from({ length: 120 }, (_, i) => shopRoutes[i % shopRoutes.length]!),
  },
  {
    name: 'Loop: GET /a → POST /b, human waits',
    ips: ['203.0.113.15'],
    timestamps: traffic.humanTimestamps(START, 60, rng),
    routes: Array.from({ length: 60 }, (_, i) => (i % 2 ? 'POST /b' : 'GET /a')),
  },
  {
    name: 'Loop: GET /a →2 s→ POST /b →30 s→ repeat',
    ips: ['203.0.113.16'],
    timestamps: traffic.patternTimestamps(START, 60, [2000, 30_000], rng, 0.1),
    routes: Array.from({ length: 60 }, (_, i) => (i % 2 ? 'POST /b' : 'GET /a')),
  },
  {
    name: 'Loop: same A → B on 4 IPs (30 req each)',
    ips: ['100.70.0.1', '100.70.0.2', '100.70.0.3', '100.70.0.4'],
    timestamps: traffic.humanTimestamps(START, 30, rng),
    routes: Array.from({ length: 30 }, (_, i) => (i % 2 ? 'POST /b' : 'GET /a')),
  },
  {
    name: 'Botnet: same script on 4 IPs (40 req each)',
    ips: ['192.0.2.1', '192.0.2.77', '198.18.0.9', '198.18.5.5'],
    timestamps: traffic.patternTimestamps(START, 40, [3000, 45_000, 8000, 20_000], rng, 0.02),
  },
  {
    name: 'Recon: probes /.env, /.git, /wp-admin…',
    ips: ['203.0.113.12'],
    timestamps: traffic.humanTimestamps(START, 6, rng),
    routes: [
      'GET /',
      'GET /.env',
      'GET /.git/config',
      'GET /wp-login.php',
      'GET /phpmyadmin/',
      'GET /backup.sql',
    ],
  },
  {
    name: 'Recon: enumerates routes (all 404)',
    ips: ['203.0.113.13'],
    timestamps: traffic.humanTimestamps(START, 15, rng),
    routes: [
      'admin',
      'api/v0',
      'old',
      'test',
      'dev',
      'beta',
      'staging',
      'internal',
      'debug',
      'tmp',
      'v2',
      'x',
      'y',
      'z',
      'w',
    ].map((w) => `GET /${w}`),
    status: () => 404,
  },
  {
    name: 'Human: hits a few broken links',
    ips: ['198.51.100.30'],
    timestamps: traffic.humanTimestamps(START, 60, rng),
    routes: humanRoutes(60).map((r, i) => (i % 15 === 7 ? `GET /old-page-${i}` : r)),
    status: (route) => (route.includes('old-page') ? 404 : 200),
  },
  {
    name: 'Fixated: human timing, only POST /login',
    ips: ['203.0.113.14'],
    timestamps: traffic.humanTimestamps(START, 60, rng),
    routes: Array.from({ length: 60 }, () => 'POST /login'),
  },
  {
    name: 'Swarm: 15 IPs × 6 req on POST /login',
    ips: Array.from({ length: 15 }, (_, i) => `100.64.${i}.${i + 10}`),
    timestamps: traffic.humanTimestamps(START, 6, rng),
    routes: Array.from({ length: 6 }, () => 'POST /login'),
  },
  {
    name: 'Methods: GET/POST/PUT/DELETE/PATCH on 3 paths',
    ips: ['203.0.113.17'],
    timestamps: traffic.humanTimestamps(START, 15, rng),
    routes: ['/api/users', '/api/orders', '/api/admin'].flatMap((path) =>
      ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].map((verb) => `${verb} ${path}`),
    ),
  },
  {
    name: 'Methods: rotates POST/PUT/PATCH on /login',
    ips: ['203.0.113.18'],
    timestamps: traffic.humanTimestamps(START, 60, rng),
    routes: Array.from({ length: 60 }, (_, i) => `${['POST', 'PUT', 'PATCH'][i % 3]!} /login`),
  },
  {
    name: 'Brute force: 300 req in 30 s',
    ips: ['203.0.113.11'],
    timestamps: Array.from({ length: 300 }, (_, i) => START + i * 100 + Math.floor(rng() * 50)),
  },
];

const top = (signals: SignalScores & Record<string, number>) =>
  Object.entries(signals)
    .filter(([, value]) => value >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, value]) => `${name} ${value.toFixed(2)}`)
    .join(', ') || '-';

async function main(): Promise<void> {
  const rows = [];
  for (const profile of profiles) {
    const clock = { now: START };
    const guard = new BotGuard({
      now: () => clock.now,
      fingerprints: new MemoryFingerprintRegistry({ windowMs: 86_400_000 }),
    });
    const events = profile.ips
      .flatMap((ip, n) =>
        profile.timestamps.map((t, i) => ({ ip, t: t + n * 777, route: profile.routes?.[i] })),
      )
      .sort((a, b) => a.t - b.t);
    let worst: Decision | undefined;
    const rank = { allow: 0, challenge: 1, block: 2 };
    for (const { ip, t, route } of events) {
      clock.now = t;
      const decision = await guard.check(ip, route === undefined ? {} : { route });
      if (route !== undefined && decision.action !== 'block') {
        await guard.recordResponse(ip, route, profile.status?.(route) ?? 200);
      }
      if (!worst || rank[decision.action] > rank[worst.action]) worst = decision;
    }
    const lastIp = profile.ips.at(-1)!;
    const analysis = (await guard.analyze(lastIp))!;
    rows.push({
      profile: profile.name,
      verdict: worst!.action === 'allow' ? 'ALLOW' : `${worst!.action.toUpperCase()} (${worst!.reason})`,
      score: Math.max(analysis.score, worst!.score).toFixed(2),
      'strongest signals': top(analysis.signals),
    });
  }
  console.table(rows);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
