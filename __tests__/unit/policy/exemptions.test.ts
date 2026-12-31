import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BotGuard,
  CONFIG_FILE_ENV,
  IpMatcher,
  ListExemptionPolicy,
  loadConfigFile,
  parseConfig,
  RouteMatcher,
} from '../../../src';

describe('IpMatcher', () => {
  const matcher = new IpMatcher(['203.0.113.7', '10.0.0.0/8', '2001:db8::/32', '::1', 'service:billing']);

  it.each([
    '203.0.113.7',
    '10.200.3.4',
    '::ffff:10.1.1.1',
    '[2001:db8:abcd::1]:443',
    '::1',
    'service:billing',
  ])('matches %s', (identifier) => {
    expect(matcher.matches(identifier)).toBe(true);
  });

  it.each(['203.0.113.8', '11.0.0.1', '2001:db9::1', 'service:other'])('does not match %s', (identifier) => {
    expect(matcher.matches(identifier)).toBe(false);
  });

  it('counts entries and rejects invalid ones', () => {
    expect(matcher.size).toBe(5);
    expect(() => new IpMatcher([''])).toThrow(RangeError);
    expect(() => new IpMatcher(['10.0.0.0/33'])).toThrow(RangeError);
    expect(() => new IpMatcher(['2001:db8::/129'])).toThrow(RangeError);
    expect(() => new IpMatcher(['10.0.0.0/x'])).toThrow(RangeError);
    expect(() => new IpMatcher([42 as unknown as string])).toThrow(RangeError);
    expect(new IpMatcher(['team/alpha']).matches('team/alpha')).toBe(true);
  });
});

describe('RouteMatcher', () => {
  const matcher = new RouteMatcher([
    'GET /health',
    '/static/**',
    '* /webhooks/*',
    'post /callbacks/*/done',
    're:^/public/v[0-9]+/',
  ]);

  it.each([
    'GET /health',
    'GET /health?full=1',
    'GET /static/css/site.css',
    'HEAD /static/a',
    'POST /webhooks/stripe',
    'PUT /webhooks/github',
    'POST /callbacks/42/done',
    'GET /public/v2/items',
  ])('matches %s', (route) => {
    expect(matcher.matches(route)).toBe(true);
  });

  it.each([
    'POST /health',
    'GET /healthz',
    'GET /static',
    'POST /webhooks/stripe/extra',
    'GET /callbacks/42/done',
    'GET /public/latest',
    'GET /Health',
  ])('does not match %s', (route) => {
    expect(matcher.matches(route)).toBe(false);
  });

  it('escapes literal characters and validates patterns', () => {
    expect(new RouteMatcher(['GET /file.txt']).matches('GET /fileXtxt')).toBe(false);
    expect(new RouteMatcher().matches('GET /')).toBe(false);
    expect(new RouteMatcher(['/x']).size).toBe(1);
    expect(() => new RouteMatcher([''])).toThrow(RangeError);
    expect(() => new RouteMatcher(['GET health'])).toThrow(RangeError);
    expect(() => new RouteMatcher(['G3T /x'])).toThrow(RangeError);
    expect(() => new RouteMatcher(['re:('])).toThrow(RangeError);
  });
});

describe('ListExemptionPolicy', () => {
  it('reports allowlisted clients before exempt routes', () => {
    const policy = new ListExemptionPolicy({ allowlist: ['10.0.0.0/8'], exemptRoutes: ['GET /health'] });
    expect(policy.exemption('10.1.2.3', '10.1.2.3', 'GET /x')).toBe('allowlisted');
    expect(policy.exemption('192.0.2.1', '192.0.2.1', 'GET /health')).toBe('exempt-route');
    expect(policy.exemption('192.0.2.1', '192.0.2.1', 'GET /x')).toBeNull();
    expect(policy.exemption('192.0.2.1', '192.0.2.1')).toBeNull();
    expect(new ListExemptionPolicy().exemption('a', 'a')).toBeNull();
  });
});

describe('BotGuard exemptions', () => {
  it('skips CIDR-allowlisted clients and exempt endpoints entirely', async () => {
    const guard = new BotGuard({
      rateLimit: { maxRequests: 2 },
      allowlist: ['10.0.0.0/8', '2001:db8::1'],
      exemptRoutes: ['GET /health'],
    });
    for (let i = 0; i < 5; i++) {
      expect((await guard.check('10.9.9.9')).reason).toBe('allowlisted');
      expect((await guard.check('2001:db8::abcd')).reason).toBe('allowlisted'); // same /64 group
      expect((await guard.check('192.0.2.9', { route: 'GET /health' })).reason).toBe('exempt-route');
    }
    expect(await guard.inspect('10.9.9.9')).toBeUndefined();
    expect(await guard.inspect('192.0.2.9')).toBeUndefined();
    const limited = [];
    for (let i = 0; i < 4; i++) limited.push((await guard.check('192.0.2.9', { route: 'GET /x' })).action);
    expect(limited).toContain('block');
  });

  it('accepts a custom exemption policy and ignores responses of exempt requests', async () => {
    const guard = new BotGuard({
      exemptions: { exemption: (_id, _key, route) => (route === 'GET /a' ? 'exempt-route' : null) },
    });
    await guard.check('192.0.2.10', { route: 'GET /b' });
    await guard.recordResponse('192.0.2.10', 'GET /a', 404);
    expect((await guard.inspect('192.0.2.10'))?.responses).toEqual([]);
    expect((await guard.check('192.0.2.10', { route: 'GET /a' })).reason).toBe('exempt-route');
  });

  it('rejects invalid allowlist entries at construction', () => {
    expect(() => new BotGuard({ allowlist: ['10.0.0.0/40'] })).toThrow(RangeError);
    expect(() => new BotGuard({ exemptRoutes: ['health'] })).toThrow(RangeError);
  });
});

describe('configuration file', () => {
  let dir: string;
  const write = (name: string, content: string) => {
    const file = join(dir, name);
    writeFileSync(file, content);
    return file;
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ratelimit-config-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads every section and builds a working guard', async () => {
    const file = write(
      'ok.json',
      JSON.stringify({
        $schema: './ratelimit.config.schema.json',
        allowlist: ['10.0.0.0/8'],
        exemptRoutes: ['GET /health'],
        ipv6SubnetBits: 56,
        stateTtlMs: 60_000,
        rateLimit: { maxRequests: 3 },
        detection: { blockThreshold: 0.9, scanning: { probePatterns: ['/secret'] } },
        middleware: { trustedProxyCount: 1, trackResponses: false, statusCode: 503, failOpen: false },
      }),
    );
    const config = loadConfigFile(file);
    expect(config.path).toBe(file);
    expect(config.middleware).toEqual({
      trustedProxyCount: 1,
      trackResponses: false,
      statusCode: 503,
      failOpen: false,
    });
    expect(config.guard.detection?.scanning?.probePatterns?.[0]).toBeInstanceOf(RegExp);
    const guard = new BotGuard(config.guard);
    expect((await guard.check('10.1.1.1')).reason).toBe('allowlisted');
    expect((await guard.check('192.0.2.1', { route: 'GET /health' })).reason).toBe('exempt-route');
    expect(
      (await guard.check('192.0.2.1', { route: 'GET /SECRET' })).analysis?.signals.probing,
    ).toBeGreaterThan(0);
  });

  it('defaults to $RATELIMIT_CONFIG and returns empty lists for an empty file', () => {
    const file = write('env.json', '{}');
    process.env[CONFIG_FILE_ENV] = file;
    try {
      expect(loadConfigFile()).toEqual({
        guard: { allowlist: [], exemptRoutes: [], routeLimits: [] },
        middleware: {},
        path: file,
      });
    } finally {
      delete process.env['RATELIMIT_CONFIG'];
    }
  });

  it('explains missing, oversized and malformed files', () => {
    expect(() => loadConfigFile(join(dir, 'missing.json'))).toThrow(/Cannot read/);
    expect(() => loadConfigFile(write('big.json', ' '.repeat(1024 * 1024 + 1)))).toThrow(/larger than 1 MiB/);
    expect(() => loadConfigFile(write('bad.json', '{ allowlist: }'))).toThrow(/Invalid JSON/);
    expect(() => loadConfigFile(write('typo.json', '{"alowlist": []}'))).toThrow(/unknown key "alowlist"/);
  });

  it.each([
    [[], /JSON object/],
    [{ allowlist: '10.0.0.1' }, /allowlist/],
    [{ exemptRoutes: [''] }, /exemptRoutes/],
    [{ ipv6SubnetBits: '64' }, /ipv6SubnetBits/],
    [{ stateTtlMs: null }, /stateTtlMs/],
    [{ rateLimit: [] }, /rateLimit/],
    [{ rateLimit: { maxRequests: -1 } }, /maxRequests/],
    [{ detection: 1 }, /detection/],
    [{ detection: { blockThreshold: 2 } }, /blockThreshold/],
    [{ detection: { scanning: { probePatterns: ['('] } } }, /regular expression/],
    [{ detection: { scanning: { probePatterns: 'x' } } }, /probePatterns/],
    [{ middleware: 1 }, /middleware/],
    [{ middleware: { trustProxy: 1 } }, /middleware.trustProxy/],
    [{ middleware: { failOpen: 'yes' } }, /boolean/],
    [{ middleware: { trustedProxyCount: Number.NaN } }, /number/],
    [{ middleware: { trustedProxyCount: -1 } }, /non-negative/],
    [{ middleware: { statusCode: 200 } }, /400-599/],
  ])('rejects %j', (value, message) => {
    expect(() => parseConfig(value)).toThrow(message);
  });

  it('keeps detection untouched when probe patterns are not given', () => {
    expect(parseConfig({ detection: { scanning: { z: 2 } } }).guard.detection).toEqual({
      scanning: { z: 2 },
    });
  });
});
