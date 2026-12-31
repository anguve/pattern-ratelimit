import { expandIPv6, extractClientIp, maskIPv6, normalizeIp, toClientKey } from '../../../src';

describe('normalizeIp', () => {
  it.each([
    ['1.2.3.4', '1.2.3.4'],
    ['  1.2.3.4 ', '1.2.3.4'],
    ['1.2.3.4:8080', '1.2.3.4'],
    ['::ffff:10.0.0.1', '10.0.0.1'],
    ['::FFFF:7f00:1', '127.0.0.1'],
    ['[::1]:443', '0000:0000:0000:0000:0000:0000:0000:0001'],
    ['fe80::1%eth0', 'fe80:0000:0000:0000:0000:0000:0000:0001'],
    ['2001:DB8::1', '2001:0db8:0000:0000:0000:0000:0000:0001'],
  ])('normalises %s', (input, expected) => {
    expect(normalizeIp(input)).toBe(expected);
  });

  it.each([undefined, null, '', 'not-an-ip', '999.1.1.1', '[::1', 'x'.repeat(100)])('rejects %s', (input) => {
    expect(normalizeIp(input)).toBeUndefined();
  });
});

describe('expandIPv6', () => {
  it('expands compressed and embedded-IPv4 forms', () => {
    expect(expandIPv6('::')).toEqual(new Array(8).fill('0000'));
    expect(expandIPv6('1:2:3:4:5:6:7:8')).toEqual([
      '0001',
      '0002',
      '0003',
      '0004',
      '0005',
      '0006',
      '0007',
      '0008',
    ]);
    expect(expandIPv6('64:ff9b::192.0.2.1').slice(-2)).toEqual(['c000', '0201']);
  });
});

describe('maskIPv6', () => {
  it('groups by prefix', () => {
    expect(maskIPv6('2001:db8:1:2:aaaa:bbbb:cccc:dddd', 64)).toBe(
      '2001:0db8:0001:0002:0000:0000:0000:0000/64',
    );
    expect(maskIPv6('2001:db8::1', 128)).toBe('2001:0db8:0000:0000:0000:0000:0000:0001');
    expect(maskIPv6('2001:db8::1', 0)).toBe('0000:0000:0000:0000:0000:0000:0000:0000/0');
    expect(maskIPv6('2001:db8:ffff::', 36)).toBe('2001:0db8:f000:0000:0000:0000:0000:0000/36');
  });

  it('rejects invalid prefixes', () => {
    expect(() => maskIPv6('::1', 129)).toThrow(RangeError);
    expect(() => maskIPv6('::1', -1)).toThrow(RangeError);
  });
});

describe('toClientKey', () => {
  it('builds keys for IPv4, IPv6 subnets and custom identifiers', () => {
    expect(toClientKey('::ffff:1.2.3.4')).toBe('1.2.3.4');
    expect(toClientKey('2001:db8::1')).toBe(toClientKey('2001:db8::ffff'));
    expect(toClientKey('2001:db8::1', 128)).not.toBe(toClientKey('2001:db8::2', 128));
    expect(toClientKey(' api-key-123 ')).toBe('api-key-123');
    expect(toClientKey('k'.repeat(300))).toHaveLength(256);
    expect(toClientKey('')).toBe('unknown');
    expect(toClientKey(undefined)).toBe('unknown');
  });
});

describe('extractClientIp', () => {
  const request = (xff?: string | string[], remoteAddress?: string) => ({
    headers: { 'x-forwarded-for': xff },
    socket: { remoteAddress },
  });

  it('uses the socket address by default and ignores spoofable headers', () => {
    expect(extractClientIp(request('6.6.6.6', '10.0.0.1'))).toBe('10.0.0.1');
  });

  it('takes the entry added by the trusted proxy', () => {
    expect(extractClientIp(request('6.6.6.6, 203.0.113.9', '10.0.0.1'), 1)).toBe('203.0.113.9');
    expect(extractClientIp(request(['6.6.6.6', '203.0.113.9, 10.0.0.2'], '10.0.0.1'), 2)).toBe('203.0.113.9');
    expect(extractClientIp(request('203.0.113.9', '10.0.0.1'), 3)).toBe('203.0.113.9');
  });

  it('falls back to the socket when the header is missing or invalid', () => {
    expect(extractClientIp(request(undefined, '10.0.0.1'), 1)).toBe('10.0.0.1');
    expect(extractClientIp(request('garbage', '10.0.0.1'), 1)).toBe('10.0.0.1');
    expect(extractClientIp({ headers: {}, socket: null })).toBeUndefined();
  });
});
