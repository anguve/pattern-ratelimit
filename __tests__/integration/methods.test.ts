import {
  BotGuard,
  extractFeatures,
  INVALID_METHOD,
  measureMethods,
  MethodTamperingSignal,
  MemoryFingerprintRegistry,
  parseRoute,
  pathTokens,
  resolveDetectionConfig,
  type Decision,
} from '../../src';
import { humanTimestamps, mulberry32 } from '../helpers/traffic';

const START = Date.UTC(2026, 0, 7) + 55;
const config = resolveDetectionConfig();
const rank = { allow: 0, challenge: 1, block: 2 };

async function replay(
  routes: string[],
  options: { ip?: string; guard?: BotGuard; clock?: { now: number }; seed?: number } = {},
) {
  const clock = options.clock ?? { now: START };
  const guard = options.guard ?? new BotGuard({ now: () => clock.now });
  const decisions: Decision[] = [];
  const times = humanTimestamps(START, routes.length, mulberry32(options.seed ?? 1));
  for (const [i, route] of routes.entries()) {
    clock.now = times[i] as number;
    decisions.push(await guard.check(options.ip ?? '203.0.113.70', { route }));
  }
  const worst = decisions.reduce((a, b) => (rank[b.action] > rank[a.action] ? b : a));
  return { decisions, worst };
}

describe('route parsing', () => {
  it('splits method and path and flags malformed methods', () => {
    expect(parseRoute('post /login')).toEqual({ method: 'POST', path: '/login' });
    expect(parseRoute('/login')).toEqual({ method: '', path: '/login' });
    expect(parseRoute('G3T /x')).toEqual({ method: INVALID_METHOD, path: '/x' });
    expect(pathTokens(['a:GET', 'b', ':POST'])).toEqual(['a', 'b', ':POST']);
  });

  it('measures unusual methods and per-path enumeration, ignoring HEAD/OPTIONS', () => {
    const stats = measureMethods(
      ['p:GET', 'p:POST', 'p:PUT', 'p:OPTIONS', 'p:HEAD', 'q:TRACE', 'q:GET', 'r:', 'broken'],
      config,
    );
    expect(stats).toEqual({ unusualRequests: 1, enumeratedPaths: 0, maxMethodsPerPath: 3 });
    const enumerated = measureMethods(['p:GET', 'p:POST', 'p:PUT', 'p:DELETE', 'p:PATCH'], config);
    expect(enumerated.enumeratedPaths).toBe(1);
  });

  it('MethodTamperingSignal combines unusual methods and enumeration', () => {
    const detector = new MethodTamperingSignal();
    const score = (methods: string[]) =>
      detector.evaluate(
        extractFeatures({ timestamps: [1], activeHours: [0], routes: methods, methods }, config),
        config,
      ).score;
    expect(score(['p:GET', 'p:POST'])).toBe(0);
    expect(score(['p:TRACE'])).toBeCloseTo(0.65);
    expect(score(['p:GET', 'p:PUT', 'p:PATCH', 'p:DELETE'])).toBe(0); // a REST resource
    expect(score(['p:GET', 'p:POST', 'p:PUT', 'p:DELETE', 'p:PATCH'])).toBeCloseTo(0.5);
    expect(
      score([
        'p:GET',
        'p:POST',
        'p:PUT',
        'p:DELETE',
        'p:PATCH',
        'q:GET',
        'q:POST',
        'q:PUT',
        'q:PATCH',
        'q:DELETE',
      ]),
    ).toBe(1);
  });
});

describe('HTTP method tampering', () => {
  it('blocks a client enumerating methods on its endpoints, as "scanning"', async () => {
    const verbs = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'];
    const routes = ['/api/users', '/api/orders', '/api/admin'].flatMap((path) =>
      verbs.map((verb) => `${verb} ${path}`),
    );
    const { worst } = await replay(routes);
    expect(worst.action).toBe('block');
    expect(worst.reason).toBe('scanning');
  });

  it('challenges the first unusual method and blocks repeated ones', async () => {
    const { decisions } = await replay(['GET /', 'TRACE /', 'PROPFIND /', 'FOO /api', 'DEBUG /']);
    expect(decisions[0]?.action).toBe('allow');
    expect(decisions[1]?.action).toBe('challenge');
    expect(decisions.some((d) => d.action === 'block' && d.reason === 'scanning')).toBe(true);
  });

  it('allows a REST client using GET/POST/PUT/DELETE across its resources, plus CORS pre-flights', async () => {
    const rng = mulberry32(3);
    const actions = [
      'GET /api/items',
      'OPTIONS /api/items',
      'POST /api/items',
      'GET /api/items/:id',
      'PUT /api/items/:id',
      'GET /api/cart',
      'DELETE /api/cart/:id',
      'GET /api/profile',
      'PATCH /api/profile',
      'GET /',
    ];
    const routes = Array.from({ length: 100 }, () => actions[Math.floor(rng() * actions.length)] as string);
    const { worst } = await replay(routes, { seed: 4 });
    expect(worst.action).toBe('allow');
  });
});

describe('evasion by rotating methods', () => {
  const rotate = (path: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${['POST', 'PUT', 'PATCH'][i % 3] as string} ${path}`);

  it('still sees route fixation when the method changes every request', async () => {
    const { worst, decisions } = await replay(rotate('/login', 60), { seed: 7 });
    expect(worst.action).toBe('block');
    expect(decisions.find((d) => d.analysis?.signals.routeFocus === 1)).toBeDefined();
  });

  it('still sees a repeated sequence when its steps rotate methods', async () => {
    const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
    const rng = mulberry32(9);
    const routes = Array.from(
      { length: 60 },
      (_, i) => `${methods[Math.floor(rng() * 2)] as string} ${['/a', '/b', '/c'][i % 3] as string}`,
    );
    const { worst } = await replay(routes, { seed: 8 });
    expect(worst.analysis?.metrics.sequencePeriod ?? worst.action).not.toBe(0);
    expect(worst.action).toBe('block');
  });

  it('still forms a swarm when each IP uses a different method on the same endpoint', async () => {
    const clock = { now: START };
    const guard = new BotGuard({
      now: () => clock.now,
      fingerprints: new MemoryFingerprintRegistry({ windowMs: 3_600_000 }),
    });
    const verbs = ['POST', 'PUT', 'PATCH'];
    const events = Array.from({ length: 12 }, (_, n) =>
      humanTimestamps(START + n * 1000, 6, mulberry32(60 + n)).map((t, i) => ({
        ip: `203.0.113.${100 + n}`,
        t,
        route: `${verbs[(n + i) % 3] as string} /login`,
      })),
    )
      .flat()
      .sort((a, b) => a.t - b.t);
    const reasons = new Set<string>();
    for (const { ip, t, route } of events) {
      clock.now = t;
      reasons.add((await guard.check(ip, { route })).reason);
    }
    expect(reasons.has('coordinated-attack')).toBe(true);
  });
});
