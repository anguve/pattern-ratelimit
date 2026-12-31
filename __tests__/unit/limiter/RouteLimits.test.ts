import {
  BotGuard,
  createEmptyState,
  DEFAULT_RATE_LIMIT,
  isClientState,
  MemoryStore,
  parseConfig,
  parseDuration,
  resolveRateLimitConfig,
  RouteLimits,
  type Decision,
  type RouteLimitRule,
} from '../../../src';

describe('parseDuration', () => {
  it.each([
    [250, 250],
    ['250', 250],
    ['500ms', 500],
    ['30s', 30_000],
    ['1.5s', 1_500],
    ['1m', 60_000],
    ['1h30m', 5_400_000],
    ['1h 30m', 5_400_000],
    ['7d', 604_800_000],
    ['2w', 1_209_600_000],
    [' 2M ', 120_000],
  ])('parses %j', (input, expected) => {
    expect(parseDuration(input)).toBe(expected);
  });

  it.each([0, -1, Number.NaN, Infinity, '', '1x', '1m x', 'm', '0s', '-1m', null, {}])(
    'rejects %j',
    (input) => {
      expect(() => parseDuration(input as never, 'window')).toThrow(/window/);
    },
  );
});

describe('resolveRateLimitConfig with durations', () => {
  it('accepts duration strings for every *Ms field', () => {
    expect(
      resolveRateLimitConfig({
        windowMs: '1m',
        blockDurationMs: '5m',
        maxBlockDurationMs: '1d',
        strikeDecayMs: '12h',
        maxRequests: 6,
      }),
    ).toEqual({
      windowMs: 60_000,
      blockDurationMs: 300_000,
      maxBlockDurationMs: 86_400_000,
      strikeDecayMs: 43_200_000,
      maxRequests: 6,
    });
    expect(() => resolveRateLimitConfig({ windowMs: 'soon' })).toThrow(/rateLimit.windowMs/);
  });
});

describe('RouteLimits', () => {
  const rules: RouteLimitRule[] = [
    { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
    { route: ['/api/**', '/graphql'], maxRequests: 60, window: '1m', detection: false },
  ];
  const limits = new RouteLimits(rules, DEFAULT_RATE_LIMIT);

  it('returns the first matching rule with durations in ms', () => {
    expect(limits.size).toBe(2);
    expect(limits.match('POST /login')).toMatchObject({
      name: 'login',
      maxRequests: 6,
      windowMs: 60_000,
      blockDurationMs: 300_000,
      maxBlockDurationMs: DEFAULT_RATE_LIMIT.maxBlockDurationMs,
      detection: true,
    });
    expect(limits.match('GET /api/users/1')).toMatchObject({ name: '/api/**|/graphql', detection: false });
    expect(limits.match('POST /graphql')?.maxRequests).toBe(60);
    expect(limits.match('GET /login')).toBeNull();
    expect(limits.has('login')).toBe(true);
    expect(limits.has('old')).toBe(false);
  });

  it('defaults to no rules and raises the back-off cap to the block duration', () => {
    expect(new RouteLimits(undefined, DEFAULT_RATE_LIMIT).size).toBe(0);
    const long = new RouteLimits(
      [{ route: '/x', maxRequests: 1, window: '1s', blockDuration: '2d' }],
      DEFAULT_RATE_LIMIT,
    );
    expect(long.match('GET /x')?.maxBlockDurationMs).toBe(172_800_000);
  });

  it.each([
    ['not an array', 'x' as unknown as RouteLimitRule[]],
    ['a null rule', [null as unknown as RouteLimitRule]],
    ['no route', [{ route: [], maxRequests: 1, window: '1m' }]],
    ['a non-string route', [{ route: [1 as unknown as string], maxRequests: 1, window: '1m' }]],
    ['a bad pattern', [{ route: 'login', maxRequests: 1, window: '1m' }]],
    ['zero requests', [{ route: '/x', maxRequests: 0, window: '1m' }]],
    ['fractional requests', [{ route: '/x', maxRequests: 1.5, window: '1m' }]],
    ['a bad window', [{ route: '/x', maxRequests: 1, window: 'soon' }]],
    [
      'a bad detection flag',
      [{ route: '/x', maxRequests: 1, window: '1m', detection: 'no' as unknown as boolean }],
    ],
    ['an empty name', [{ route: '/x', name: ' ', maxRequests: 1, window: '1m' }]],
    [
      'cap below block',
      [{ route: '/x', maxRequests: 1, window: '1m', blockDuration: '1h', maxBlockDuration: '1m' }],
    ],
    ['a bad strike decay', [{ route: '/x', maxRequests: 1, window: '1m', strikeDecay: 0 }]],
    [
      'duplicated names',
      [
        { route: '/x', maxRequests: 1, window: '1m' },
        { route: '/x', maxRequests: 2, window: '1m' },
      ],
    ],
  ])('rejects %s', (_label, input) => {
    expect(() => new RouteLimits(input, DEFAULT_RATE_LIMIT)).toThrow(RangeError);
  });
});

describe('BotGuard per-endpoint limits', () => {
  const START = Date.UTC(2026, 0, 8);

  function setup(routeLimits: RouteLimitRule[], maxRequests = 1000) {
    const clock = { now: START };
    const guard = new BotGuard({ now: () => clock.now, rateLimit: { maxRequests }, routeLimits });
    const hit = async (route: string, ip = '203.0.113.9'): Promise<Decision> => {
      clock.now += 1_000;
      return guard.check(ip, { route });
    };
    return { clock, guard, hit };
  }

  it('limits POST /login to 6/min while the rest of the site keeps working', async () => {
    const { hit } = setup([
      { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
    ]);
    const login: Decision[] = [];
    for (let i = 0; i < 8; i++) login.push(await hit('POST /login'));
    expect(login.slice(0, 6).every((d) => d.action === 'allow')).toBe(true);
    expect(login[0]).toMatchObject({ limit: 6, remaining: 5, rule: 'login' });
    expect(login[6]).toMatchObject({
      action: 'block',
      reason: 'route-rate-limit',
      rule: 'login',
      retryAfterMs: 300_000,
    });
    expect(login[7]).toMatchObject({ action: 'block', reason: 'blocked', rule: 'login' });
    const home = await hit('GET /');
    expect(home.action).toBe('allow');
    expect(home.rule).toBeUndefined();
    expect(home.limit).toBe(1000);
  });

  it('applies the first matching rule and different limits per endpoint', async () => {
    const { hit } = setup([
      { name: 'search', route: 'GET /search', maxRequests: 2, window: '1m' },
      { name: 'api', route: '/**', maxRequests: 60, window: '1m' },
    ]);
    expect((await hit('GET /search')).rule).toBe('search');
    expect((await hit('GET /other')).rule).toBe('api');
    await hit('GET /search');
    expect((await hit('GET /search')).reason).toBe('route-rate-limit');
    expect((await hit('GET /other')).action).toBe('allow');
  });

  it('doubles the endpoint block on repeat offences and frees it after the block', async () => {
    const { clock, hit } = setup([
      { name: 'otp', route: 'POST /otp', maxRequests: 1, window: '1m', blockDuration: '1m' },
    ]);
    await hit('POST /otp');
    expect((await hit('POST /otp')).retryAfterMs).toBe(60_000);
    clock.now += 121_000; // the sliding window still weighs the previous minute
    expect((await hit('POST /otp')).action).toBe('allow');
    clock.now += 1_000;
    expect((await hit('POST /otp')).retryAfterMs).toBe(120_000);
  });

  it('can skip bot detection on an endpoint', async () => {
    const { hit } = setup([{ route: 'GET /.env', maxRequests: 100, window: '1m', detection: false }]);
    const decision = await hit('GET /.env');
    expect(decision.action).toBe('allow');
    expect(decision.analysis).toBeUndefined();
  });

  it('keeps the global limit and global blocks above endpoint limits', async () => {
    const { hit } = setup([{ route: '/x', maxRequests: 50, window: '1m' }], 2);
    await hit('GET /x');
    await hit('GET /x');
    expect((await hit('GET /x')).reason).toBe('rate-limit');
    expect((await hit('GET /x')).reason).toBe('blocked');
  });

  it('drops counters of rules that no longer exist and stores valid state', async () => {
    const { guard, hit } = setup([{ name: 'new', route: '/x', maxRequests: 5, window: '1m' }]);
    await hit('GET /x');
    const state = await guard.inspect('203.0.113.9');
    expect(Object.keys(state?.routeLimits ?? {})).toEqual(['new']);
    expect(isClientState(state)).toBe(true);
    const legacy = { ...createEmptyState(START), routeLimits: { gone: (state?.routeLimits ?? {})['new'] } };
    await guard.reset('203.0.113.9');
    expect(isClientState(legacy)).toBe(true);
  });

  it('forgets counters of rules removed from the configuration', async () => {
    const store = new MemoryStore();
    const clock = { now: START };
    const before = new BotGuard({
      store,
      now: () => clock.now,
      routeLimits: [{ name: 'old', route: '/x', maxRequests: 5, window: '1m' }],
    });
    await before.check('198.51.100.4', { route: 'GET /x' });
    const after = new BotGuard({
      store,
      now: () => clock.now,
      routeLimits: [{ name: 'new', route: '/x', maxRequests: 5, window: '1m' }],
    });
    clock.now += 1000;
    await after.check('198.51.100.4', { route: 'GET /x' });
    expect(Object.keys((await after.inspect('198.51.100.4'))?.routeLimits ?? {})).toEqual(['new']);
  });

  it('accepts durations for stateTtlMs and rejects bad ones', () => {
    expect(() => new BotGuard({ stateTtlMs: '7d' })).not.toThrow();
    expect(() => new BotGuard({ stateTtlMs: 'forever' })).toThrow(/stateTtlMs/);
  });
});

describe('client state schema for endpoint limits', () => {
  const base = createEmptyState(0);
  const sub = { window: { start: 0, current: 1, previous: 0 }, strikes: 0, lastStrikeAt: 0, blockedUntil: 0 };

  it.each([
    ['an array', []],
    ['a null entry', { a: null }],
    ['a missing window', { a: { ...sub, window: null } }],
    ['a bad counter', { a: { ...sub, strikes: 'x' } }],
    ['a huge name', { ['n'.repeat(1025)]: sub }],
    ['too many rules', Object.fromEntries(Array.from({ length: 257 }, (_, i) => [`r${i}`, sub]))],
  ])('rejects %s', (_label, routeLimits) => {
    expect(isClientState({ ...base, routeLimits })).toBe(false);
  });
});

describe('configuration file with endpoint limits', () => {
  it('parses routeLimits and duration strings', () => {
    const config = parseConfig({
      stateTtlMs: '7d',
      rateLimit: { windowMs: '1m', maxRequests: 120 },
      routeLimits: [
        { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
        { route: '/api/**', maxRequests: 60, window: '1m', detection: false },
      ],
    });
    expect(config.guard.routeLimits).toHaveLength(2);
    expect(config.guard.stateTtlMs).toBe('7d');
    expect(new BotGuard(config.guard).rateLimit.windowMs).toBe(60_000);
  });

  it.each([
    [{ stateTtlMs: 'later' }, /stateTtlMs/],
    [{ rateLimit: { window: '1m' } }, /rateLimit.window/],
    [{ routeLimits: {} }, /must be an array/],
    [{ routeLimits: ['x'] }, /routeLimits\[0\] must be an object/],
    [{ routeLimits: [{ route: '/x', maxRequests: 1, window: '1m', limit: 3 }] }, /routeLimits\[0\].limit/],
    [{ routeLimits: [{ route: '/x', maxRequests: 1, window: 'x' }] }, /routeLimits\[0\].window/],
  ])('rejects %j', (value, message) => {
    expect(() => parseConfig(value)).toThrow(message);
  });
});
