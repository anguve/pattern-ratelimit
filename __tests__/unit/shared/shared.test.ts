import { hashRoute, KeyedLock, systemClock } from '../../../src';

describe('hashRoute', () => {
  it('is stable, short and distinguishes routes', () => {
    expect(hashRoute('GET /login')).toBe(hashRoute('GET /login'));
    expect(hashRoute('GET /login')).not.toBe(hashRoute('POST /login'));
    expect(hashRoute('x'.repeat(10_000)).length).toBeLessThanOrEqual(7);
  });
});

describe('systemClock', () => {
  it('returns epoch milliseconds', () => {
    expect(Math.abs(systemClock() - Date.now())).toBeLessThan(1000);
  });
});

describe('KeyedLock', () => {
  it('releases the key even when the task fails', async () => {
    const lock = new KeyedLock();
    await expect(lock.run('k', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(lock.pending).toBe(0);
    await expect(lock.run('k', () => Promise.resolve(1))).resolves.toBe(1);
  });
});
