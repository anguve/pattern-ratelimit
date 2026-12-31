import { BotGuard, createMiddleware, MemoryFingerprintRegistry, type HttpResponseLike } from '../../src';
import { humanTimestamps, mulberry32, patternTimestamps } from '../helpers/traffic';

const START = Date.UTC(2026, 0, 1) + 77;

describe('distributed attack (botnet rotating IPs)', () => {
  it('flags the same timing script running on several IPs as a coordinated attack', async () => {
    const clock = { now: START };
    const registry = new MemoryFingerprintRegistry({ windowMs: 86_400_000 });
    const guard = new BotGuard({ now: () => clock.now, fingerprints: registry });
    const script = [3000, 45_000, 8000, 20_000];
    const ips = ['203.0.113.10', '198.51.100.20', '192.0.2.30', '203.0.113.40'];
    const events = ips.flatMap((ip, n) =>
      patternTimestamps(START + n * 777, 40, script, mulberry32(n + 1), 0.02).map((t) => ({ ip, t })),
    );
    events.sort((a, b) => a.t - b.t);
    const reasons = new Set<string>();
    for (const { ip, t } of events) {
      clock.now = t;
      reasons.add((await guard.check(ip)).reason);
    }
    expect(reasons.has('coordinated-attack')).toBe(true);
  });

  it('keeps working when the registry fails', async () => {
    const guard = new BotGuard({ fingerprints: { record: () => Promise.reject(new Error('down')) } });
    const clock = { now: START };
    const g = new BotGuard({
      now: () => clock.now,
      fingerprints: { record: () => Promise.reject(new Error('down')) },
    });
    for (const t of patternTimestamps(START, 40, [5000])) {
      clock.now = t;
      await g.check('203.0.113.99');
    }
    expect((await g.analyze('203.0.113.99'))?.score).toBeGreaterThan(0.85);
    expect(guard).toBeDefined();
  });

  it('can disable coordination entirely', async () => {
    const clock = { now: START };
    const guard = new BotGuard({ now: () => clock.now, fingerprints: false });
    for (const t of patternTimestamps(START, 40, [5000, 60_000, 120_000])) {
      clock.now = t;
      await guard.check('203.0.113.98');
    }
    expect((await guard.analyze('203.0.113.98'))?.metrics.coordinatedClients).toBe(1);
  });
});

describe('scripted navigation with human-like timing', () => {
  it('blocks a bot that loops through the same routes', async () => {
    const clock = { now: START };
    const guard = new BotGuard({ now: () => clock.now });
    const routes = ['GET /login', 'POST /login', 'GET /search', 'GET /item/1', 'POST /cart'];
    const decisions = [];
    for (const [i, t] of humanTimestamps(START, 120, mulberry32(8)).entries()) {
      clock.now = t;
      decisions.push(await guard.check('198.51.100.66', { route: routes[i % routes.length]! }));
    }
    const firstBlock = decisions.find((d) => d.action === 'block');
    expect(firstBlock?.reason).toBe('bot-pattern');
    expect(firstBlock?.analysis?.signals.sequence).toBeGreaterThan(0.5);
    expect(firstBlock?.analysis?.metrics.sequencePeriod).toBe(5);
  });
});

describe('middleware route tracking', () => {
  const res = (): HttpResponseLike => ({ statusCode: 200, setHeader: () => undefined, end: () => undefined });

  it('reports METHOD /path without the query string', async () => {
    const guard = new BotGuard();
    const check = jest.spyOn(guard, 'check');
    const socket = { remoteAddress: '192.0.2.5' };
    await createMiddleware(guard)(
      { headers: {}, socket, method: 'post', url: '/login?next=/x#y' },
      res(),
      jest.fn(),
    );
    await createMiddleware(guard)({ headers: {}, socket, url: '/home' }, res(), jest.fn());
    await createMiddleware(guard, { trackRoutes: false })(
      { headers: {}, socket, url: '/a' },
      res(),
      jest.fn(),
    );
    await createMiddleware(guard, { trackRoutes: () => 'GET /users/:id' })(
      { headers: {}, socket, url: '/users/9' },
      res(),
      jest.fn(),
    );
    expect(check.mock.calls.map((c) => c[1])).toEqual([
      { route: 'POST /login' },
      { route: 'GET /home' },
      {},
      { route: 'GET /users/:id' },
    ]);
  });
});
