import {
  BotGuard,
  createMiddleware,
  MemoryFingerprintRegistry,
  type Decision,
  type HttpResponseLike,
} from '../../src';
import { humanTimestamps, mulberry32 } from '../helpers/traffic';

const START = Date.UTC(2026, 0, 5) + 123;
const APP_ROUTES = [
  'GET /',
  'GET /products',
  'GET /products/42',
  'GET /products/7',
  'GET /cart',
  'POST /cart',
  'GET /account',
  'GET /search',
  'GET /blog',
  'GET /blog/news',
  'POST /checkout',
  'GET /help',
];

function guardWithClock(registry = new MemoryFingerprintRegistry({ windowMs: 3_600_000 })) {
  const clock = { now: START };
  return { clock, guard: new BotGuard({ now: () => clock.now, fingerprints: registry }) };
}

describe('vulnerability probing', () => {
  it('challenges the first probe and blocks a scanner by the third, as "scanning"', async () => {
    const { clock, guard } = guardWithClock();
    const probes = ['GET /.env', 'GET /.git/config', 'GET /wp-admin/', 'GET /phpmyadmin/'];
    const decisions: Decision[] = [];
    for (const [i, route] of probes.entries()) {
      clock.now = START + i * 7_000;
      decisions.push(await guard.check('203.0.113.66', { route }));
    }
    expect(decisions[0]?.action).toBe('challenge');
    expect(decisions[2]?.action).toBe('block');
    expect(decisions[2]?.reason).toBe('scanning');
  });

  it('never flags users browsing real routes', async () => {
    const { clock, guard } = guardWithClock();
    const rng = mulberry32(9);
    for (const t of humanTimestamps(START, 80, rng)) {
      clock.now = t;
      const route = APP_ROUTES[Math.floor(rng() * APP_ROUTES.length)] as string;
      const decision = await guard.check('198.51.100.7', { route });
      expect(decision.action).toBe('allow');
    }
  });
});

describe('route scanning (many distinct 404s)', () => {
  it('blocks a client enumerating routes that do not exist', async () => {
    const { clock, guard } = guardWithClock();
    const ip = '203.0.113.77';
    let last: Decision | undefined;
    const words = ['admin', 'api/v0', 'old', 'test', 'dev', 'staging', 'internal', 'private', 'tmp', 'debug'];
    for (const [i, word] of words.entries()) {
      clock.now = START + i * 11_000;
      const route = `GET /${word}`;
      last = await guard.check(ip, { route });
      if (last.action === 'block') break;
      await guard.recordResponse(ip, route, 404);
    }
    expect(last?.action).toBe('block');
    expect(last?.reason).toBe('scanning');
  });

  it('tolerates a human who hits a few broken links', async () => {
    const { clock, guard } = guardWithClock();
    const ip = '198.51.100.8';
    const rng = mulberry32(4);
    for (const [i, t] of humanTimestamps(START, 60, rng).entries()) {
      clock.now = t;
      const route =
        i % 20 === 5 ? `GET /old-link-${i}` : (APP_ROUTES[Math.floor(rng() * APP_ROUTES.length)] as string);
      expect((await guard.check(ip, { route })).action).toBe('allow');
      await guard.recordResponse(ip, route, route.includes('old-link') ? 404 : 200);
    }
  });

  it('ignores responses for unknown or allowlisted clients and invalid statuses', async () => {
    const guard = new BotGuard({ allowlist: ['192.0.2.1'] });
    await guard.recordResponse('192.0.2.200', 'GET /x', 404);
    await guard.recordResponse('192.0.2.1', 'GET /x', 404);
    await guard.check('192.0.2.201', { route: 'GET /x' });
    await guard.recordResponse('192.0.2.201', 'GET /x', Number.NaN);
    expect(await guard.inspect('192.0.2.200')).toBeUndefined();
    expect((await guard.inspect('192.0.2.201'))?.responses).toEqual([]);
  });
});

describe('route fixation', () => {
  it('challenges, then blocks, one IP that only ever hits POST /login, even with human timing', async () => {
    const { clock, guard } = guardWithClock();
    const decisions: Decision[] = [];
    for (const t of humanTimestamps(START, 60, mulberry32(21))) {
      clock.now = t;
      decisions.push(await guard.check('203.0.113.88', { route: 'POST /login' }));
    }
    const firstChallenge = decisions.findIndex((d) => d.action === 'challenge');
    const firstBlock = decisions.findIndex((d) => d.action === 'block');
    expect(firstChallenge).toBeGreaterThanOrEqual(19); // the 20th request (minRoutes)
    expect(firstBlock).toBeGreaterThan(firstChallenge);
    expect(decisions[firstBlock]?.analysis?.signals.routeFocus).toBe(1);
  });

  it('blocks a swarm: many IPs, few requests each, all on the same endpoint', async () => {
    const { clock, guard } = guardWithClock();
    const events = Array.from({ length: 12 }, (_, n) =>
      humanTimestamps(START + n * 1_000, 6, mulberry32(100 + n)).map((t) => ({
        ip: `203.0.113.${n + 1}`,
        t,
      })),
    )
      .flat()
      .sort((a, b) => a.t - b.t);
    const decisions: Decision[] = [];
    for (const { ip, t } of events) {
      clock.now = t;
      decisions.push(await guard.check(ip, { route: 'POST /login' }));
    }
    const blocked = decisions.filter((d) => d.action === 'block');
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.some((d) => d.reason === 'coordinated-attack')).toBe(true);
  });

  it('does not form a swarm from users moving around the app', async () => {
    const { clock, guard } = guardWithClock();
    const events = Array.from({ length: 12 }, (_, n) => {
      const rng = mulberry32(200 + n);
      return humanTimestamps(START + n * 1_000, 10, rng).map((t) => ({
        ip: `198.51.100.${n + 1}`,
        t,
        route: APP_ROUTES[Math.floor(rng() * APP_ROUTES.length)] as string,
      }));
    })
      .flat()
      .sort((a, b) => a.t - b.t);
    for (const { ip, t, route } of events) {
      clock.now = t;
      expect((await guard.check(ip, { route })).action).toBe('allow');
    }
  });

  it('keeps working when the registry fails', async () => {
    const clock = { now: START };
    const guard = new BotGuard({
      now: () => clock.now,
      fingerprints: { record: () => Promise.reject(new Error('down')) },
    });
    for (let i = 0; i < 8; i++) {
      clock.now = START + i * 9_000;
      await guard.check('203.0.113.90', { route: 'POST /login' });
    }
    expect((await guard.analyze('203.0.113.90'))?.metrics.routeSwarmClients).toBe(1);
  });
});

describe('middleware response tracking', () => {
  const socket = { remoteAddress: '203.0.113.150' };

  function finishingResponse(status: number) {
    const listeners: (() => void)[] = [];
    const res: HttpResponseLike & { finish(): void } = {
      statusCode: status,
      setHeader: () => undefined,
      end: () => undefined,
      on: (_event, listener) => listeners.push(listener),
      finish: () => listeners.forEach((listener) => listener()),
    };
    return res;
  }

  it('reports the final status on finish and blocks a 404 scanner', async () => {
    const { clock, guard } = guardWithClock();
    const middleware = createMiddleware(guard);
    let blocked = false;
    for (let i = 0; i < 12 && !blocked; i++) {
      clock.now = START + i * 13_000;
      const res = finishingResponse(404);
      const next = jest.fn();
      await middleware({ headers: {}, socket, method: 'GET', url: `/guess-${i}` }, res, next);
      blocked = next.mock.calls.length === 0;
      res.finish();
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(blocked).toBe(true);
  });

  it('can be disabled and reports registry errors to onError', async () => {
    const guard = new BotGuard();
    const record = jest.spyOn(guard, 'recordResponse');
    const res = finishingResponse(200);
    await createMiddleware(guard, { trackResponses: false })(
      { headers: {}, socket, url: '/a' },
      res,
      jest.fn(),
    );
    res.finish();
    expect(record).not.toHaveBeenCalled();

    const onError = jest.fn();
    record.mockRejectedValueOnce(new Error('store down'));
    const res2 = finishingResponse(200);
    await createMiddleware(guard, { onError })({ headers: {}, socket, url: '/b' }, res2, jest.fn());
    res2.finish();
    await new Promise((resolve) => setImmediate(resolve));
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });
});
