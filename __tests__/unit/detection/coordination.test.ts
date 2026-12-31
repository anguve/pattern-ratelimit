import {
  cycleFingerprint,
  MemoryFingerprintRegistry,
  RedisFingerprintRegistry,
  type RedisAdapter,
} from '../../../src';

describe('cycleFingerprint', () => {
  it('is independent of the phase of the cycle', () => {
    const a = cycleFingerprint({ period: 3, matchRatio: 1, template: [5000, 60_000, 120_000] });
    const b = cycleFingerprint({ period: 3, matchRatio: 1, template: [60_000, 120_000, 5000] });
    expect(a).toBe(b);
    expect(a).toMatch(/^p3:/);
    expect(cycleFingerprint({ period: 1, matchRatio: 1, template: [5000] })).not.toBe(a);
  });
});

describe('MemoryFingerprintRegistry', () => {
  it('counts distinct clients within the window', async () => {
    const registry = new MemoryFingerprintRegistry({ windowMs: 1000 });
    expect(await registry.record('fp', 'a', 0)).toBe(1);
    expect(await registry.record('fp', 'a', 10)).toBe(1);
    expect(await registry.record('fp', 'b', 20)).toBe(2);
    expect(await registry.record('fp', 'c', 2000)).toBe(1);
  });

  it('bounds clients and fingerprints', async () => {
    const registry = new MemoryFingerprintRegistry({ maxClientsPerFingerprint: 2, maxFingerprints: 1 });
    await registry.record('fp', 'a', 0);
    await registry.record('fp', 'b', 0);
    expect(await registry.record('fp', 'c', 0)).toBe(2);
    await registry.record('other', 'a', 0);
    expect(await registry.record('fp', 'z', 0)).toBe(1);
  });
});

describe('RedisFingerprintRegistry', () => {
  function adapter(): RedisAdapter & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
      data,
      get: (key) => Promise.resolve(data.get(key) ?? null),
      set: (key, value) => {
        data.set(key, value);
        return Promise.resolve();
      },
      del: (key) => {
        data.delete(key);
        return Promise.resolve();
      },
    };
  }

  it('shares counts through Redis', async () => {
    const shared = adapter();
    const one = new RedisFingerprintRegistry({ adapter: shared, windowMs: 1000 });
    const two = new RedisFingerprintRegistry({ adapter: shared, windowMs: 1000, prefix: 'prl:fp:' });
    expect(await one.record('fp', 'a', 0)).toBe(1);
    expect(await two.record('fp', 'b', 5)).toBe(2);
    expect(shared.data.has('prl:fp:fp')).toBe(true);
  });

  it('recovers from corrupt or tampered values', async () => {
    const shared = adapter();
    const registry = new RedisFingerprintRegistry({ adapter: shared, maxClientsPerFingerprint: 10 });
    shared.data.set('prl:fp:x', '{bad');
    expect(await registry.record('x', 'a', 0)).toBe(1);
    shared.data.set('prl:fp:y', JSON.stringify([['ok', 0], ['bad'], [1, 2], 'nope']));
    expect(await registry.record('y', 'b', 0)).toBe(2);
    shared.data.set('prl:fp:z', JSON.stringify({ not: 'an array' }));
    expect(await registry.record('z', 'c', 0)).toBe(1);
  });
});
