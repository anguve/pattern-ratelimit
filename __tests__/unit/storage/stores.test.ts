import { MemoryStore } from '../../../src/storage/memory/MemoryStore';
import { RedisStore, fromIoRedis, fromNodeRedis, type RedisAdapter } from '../../../src';
import { createEmptyState, isClientState } from '../../../src/storage/clientState';

describe('state helpers', () => {
  it('creates and validates states', () => {
    const state = createEmptyState(1000);
    expect(isClientState(state)).toBe(true);
    expect(isClientState(null)).toBe(false);
    expect(isClientState('x')).toBe(false);
    expect(isClientState({ ...state, version: 2 })).toBe(false);
    expect(isClientState({ ...state, timestamps: ['a'] })).toBe(false);
    expect(isClientState({ ...state, timestamps: [1, 2, 3] }, 2)).toBe(false);
    expect(isClientState({ ...state, window: null })).toBe(false);
    expect(isClientState({ ...state, window: { start: 1, current: 'x', previous: 0 } })).toBe(false);
    expect(isClientState({ ...state, blockedUntil: Number.POSITIVE_INFINITY })).toBe(false);
    const legacy: Record<string, unknown> = { ...state };
    delete legacy['sessions'];
    delete legacy['routes'];
    expect(isClientState(legacy)).toBe(true);
    expect(isClientState({ ...state, sessions: [{ start: 1, end: 2, count: 3 }], routes: ['abc'] })).toBe(
      true,
    );
    expect(isClientState({ ...state, sessions: [null] })).toBe(false);
    expect(isClientState({ ...state, sessions: [{ start: 1, end: 'x', count: 1 }] })).toBe(false);
    expect(isClientState({ ...state, sessions: 'nope' })).toBe(false);
    expect(isClientState({ ...state, routes: [1] })).toBe(false);
    expect(isClientState({ ...state, routes: ['x'.repeat(65)] })).toBe(false);
  });
});

describe('MemoryStore', () => {
  it('stores copies and expires entries', async () => {
    let now = 0;
    const store = new MemoryStore({ now: () => now });
    const state = createEmptyState(0);
    await store.set('a', state, 100);
    state.strikes = 99;
    const read = await store.get('a');
    expect(read?.strikes).toBe(0);
    read!.strikes = 5;
    expect((await store.get('a'))?.strikes).toBe(0);
    now = 100;
    expect(await store.get('a')).toBeUndefined();
    expect(await store.get('missing')).toBeUndefined();
  });

  it('evicts the least recently used key when full', async () => {
    const store = new MemoryStore({ maxEntries: 2 });
    await store.set('a', createEmptyState(0), 10_000);
    await store.set('b', createEmptyState(0), 10_000);
    await store.get('a');
    await store.set('c', createEmptyState(0), 10_000);
    expect(store.size).toBe(2);
    expect(await store.get('b')).toBeUndefined();
    expect(await store.get('a')).toBeDefined();
  });

  it('deletes, prunes and clears', async () => {
    let now = 0;
    const store = new MemoryStore({ now: () => now });
    await store.set('a', createEmptyState(0), 10);
    await store.set('b', createEmptyState(0), 1000);
    await store.delete('b');
    await store.set('c', createEmptyState(0), 1000);
    now = 50;
    expect(store.prune()).toBe(1);
    expect(store.size).toBe(1);
    store.clear();
    expect(store.size).toBe(0);
  });

  it('validates its capacity', () => {
    expect(() => new MemoryStore({ maxEntries: 0 })).toThrow(RangeError);
  });
});

function fakeAdapter(): RedisAdapter & { data: Map<string, string>; ttls: Map<string, number> } {
  const data = new Map<string, string>();
  const ttls = new Map<string, number>();
  return {
    data,
    ttls,
    get: (key) => Promise.resolve(data.get(key) ?? null),
    set: (key, value, ttl) => {
      data.set(key, value);
      ttls.set(key, ttl);
      return Promise.resolve();
    },
    del: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
  };
}

describe('RedisStore', () => {
  it('round-trips state with a prefix and rounded TTL', async () => {
    const adapter = fakeAdapter();
    const store = new RedisStore({ adapter, prefix: 'test:' });
    const state = createEmptyState(5);
    await store.set('1.2.3.4', state, 0.2);
    expect(adapter.ttls.get('test:1.2.3.4')).toBe(1);
    expect(await store.get('1.2.3.4')).toEqual(state);
    await store.delete('1.2.3.4');
    expect(await store.get('1.2.3.4')).toBeUndefined();
  });

  it('ignores corrupt, tampered or oversized payloads', async () => {
    const adapter = fakeAdapter();
    const store = new RedisStore({ adapter, maxPayloadBytes: 50 });
    adapter.data.set('prl:bad', '{not json');
    adapter.data.set('prl:tampered', '{"version":1}');
    adapter.data.set('prl:big', 'x'.repeat(51));
    adapter.data.set('prl:empty', '');
    expect(await store.get('bad')).toBeUndefined();
    expect(await store.get('tampered')).toBeUndefined();
    expect(await store.get('big')).toBeUndefined();
    expect(await store.get('empty')).toBeUndefined();
  });

  it('adapts ioredis clients', async () => {
    const client = {
      get: jest.fn().mockResolvedValue('v'),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
    };
    const adapter = fromIoRedis(client);
    expect(await adapter.get('k')).toBe('v');
    await adapter.set('k', 'v', 10);
    await adapter.del('k');
    expect(client.set).toHaveBeenCalledWith('k', 'v', 'PX', 10);
    expect(client.del).toHaveBeenCalledWith('k');
  });

  it('adapts node-redis clients', async () => {
    const client = {
      get: jest.fn().mockResolvedValueOnce('v').mockResolvedValueOnce(Buffer.from('x')),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
    };
    const adapter = fromNodeRedis(client);
    expect(await adapter.get('k')).toBe('v');
    expect(await adapter.get('k')).toBeNull();
    await adapter.set('k', 'v', 10);
    await adapter.del('k');
    expect(client.set).toHaveBeenCalledWith('k', 'v', { PX: 10 });
    expect(client.del).toHaveBeenCalledWith('k');
  });
});
