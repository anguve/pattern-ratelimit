import { BotGuard } from '../../src';
import { MemoryStore } from '../../src';
import type { StateStore } from '../../src';
import type { Decision } from '../../src';
import { KeyedLock } from '../../src';
import { humanTimestamps, mulberry32, patternTimestamps } from '../helpers/traffic';

const START = Date.UTC(2026, 0, 1);

function createGuard(options: ConstructorParameters<typeof BotGuard>[0] = {}) {
  const clock = { now: START };
  const guard = new BotGuard({ now: () => clock.now, ...options });
  return { guard, clock };
}

async function replay(guard: BotGuard, clock: { now: number }, ip: string, timestamps: number[]) {
  const decisions: Decision[] = [];
  for (const timestamp of timestamps) {
    clock.now = timestamp;
    decisions.push(await guard.check(ip));
  }
  return decisions;
}

describe('BotGuard', () => {
  it('allows normal human browsing', async () => {
    const { guard, clock } = createGuard();
    const decisions = await replay(guard, clock, '198.51.100.1', humanTimestamps(START, 150, mulberry32(42)));
    expect(decisions.every((d) => d.action === 'allow')).toBe(true);
  });

  it('blocks a bot hitting every 5 seconds', async () => {
    const { guard, clock } = createGuard();
    const decisions = await replay(guard, clock, '203.0.113.5', patternTimestamps(START, 60, [5000]));
    const firstBlock = decisions.findIndex((d) => d.action === 'block');
    expect(firstBlock).toBeGreaterThan(0);
    expect(decisions[firstBlock]?.reason).toBe('bot-pattern');
    expect(decisions[firstBlock]?.analysis?.metrics.cycle?.period).toBe(1);
    expect(decisions.some((d) => d.reason === 'blocked')).toBe(true);
    // When the block expires the pattern is still there: it is re-blocked with a doubled penalty.
    const strikes = decisions.filter((d) => d.reason === 'bot-pattern').map((d) => d.retryAfterMs);
    expect(strikes.slice(0, 2)).toEqual([60_000, 120_000]);
  });

  it('blocks a 5s → 1m → 2m repeating bot', async () => {
    const { guard, clock } = createGuard();
    const timestamps = patternTimestamps(START, 60, [5000, 60_000, 120_000], mulberry32(1), 0.05);
    const decisions = await replay(guard, clock, '203.0.113.6', timestamps);
    const block = decisions.find((d) => d.reason === 'bot-pattern');
    expect(block?.analysis?.metrics.cycle?.period).toBe(3);
  });

  it('enforces the volumetric limit with exponential back-off', async () => {
    const { guard, clock } = createGuard({
      rateLimit: { maxRequests: 5, windowMs: 1000, blockDurationMs: 1000, maxBlockDurationMs: 3000 },
      detection: { enabled: false },
    });
    const ip = '192.0.2.10';
    for (let i = 0; i < 5; i++) expect((await guard.check(ip)).action).toBe('allow');
    const first = await guard.check(ip);
    expect(first).toMatchObject({ action: 'block', reason: 'rate-limit', retryAfterMs: 1000, remaining: 0 });

    clock.now += 500;
    expect((await guard.check(ip)).reason).toBe('blocked');

    clock.now += 600; // block expired, but the window is still saturated → second strike doubles.
    expect(await guard.check(ip)).toMatchObject({ reason: 'rate-limit', retryAfterMs: 2000 });
    clock.now += 2100;
    for (let i = 0; i < 6; i++) await guard.check(ip);
    expect((await guard.inspect(ip))?.strikes).toBe(3);
    clock.now += 3100;
    for (let i = 0; i < 6; i++) await guard.check(ip);
    // Capped by maxBlockDurationMs.
    const state = await guard.inspect(ip);
    expect(state!.blockedUntil - clock.now).toBe(3000);
  });

  it('forgets strikes after the decay period', async () => {
    const { guard, clock } = createGuard({
      rateLimit: { maxRequests: 1, windowMs: 1000, blockDurationMs: 1000, strikeDecayMs: 5000 },
      detection: { enabled: false },
    });
    await guard.check('k');
    await guard.check('k');
    expect((await guard.inspect('k'))?.strikes).toBe(1);
    clock.now += 10_000;
    await guard.check('k');
    expect((await guard.inspect('k'))?.strikes).toBe(0);
  });

  it('challenges moderately suspicious clients', async () => {
    const { guard, clock } = createGuard({ detection: { challengeThreshold: 0.3, blockThreshold: 0.99 } });
    const decisions = await replay(guard, clock, '203.0.113.7', patternTimestamps(START, 20, [5000]));
    expect(decisions.some((d) => d.action === 'challenge' && d.reason === 'suspicious-pattern')).toBe(true);
  });

  it('never limits allowlisted clients (normalised)', async () => {
    const { guard, clock } = createGuard({ allowlist: ['::ffff:10.0.0.1'], rateLimit: { maxRequests: 1 } });
    const decisions = await replay(guard, clock, '10.0.0.1', patternTimestamps(START, 30, [100]));
    expect(decisions.every((d) => d.reason === 'allowlisted')).toBe(true);
    expect(await guard.inspect('10.0.0.1')).toBeUndefined();
  });

  it('groups IPv6 addresses of the same /64', async () => {
    const { guard } = createGuard({ rateLimit: { maxRequests: 2 }, detection: { enabled: false } });
    await guard.check('2001:db8::1');
    await guard.check('2001:db8::2');
    expect((await guard.check('2001:db8::3')).action).toBe('block');
    expect(guard.resolveKey('2001:db8::abcd')).toBe('2001:0db8:0000:0000:0000:0000:0000:0000/64');
  });

  it('keeps bounded, sorted history even with clock skew', async () => {
    const { guard, clock } = createGuard({ detection: { historySize: 10, minSamples: 3 } });
    await replay(guard, clock, 'k', [START + 1000, START + 3000, START + 2000]);
    expect((await guard.inspect('k'))?.timestamps).toEqual([START + 1000, START + 2000, START + 3000]);
    await replay(guard, clock, 'k', humanTimestamps(START + 10_000, 20, mulberry32(3)));
    expect((await guard.inspect('k'))?.timestamps).toHaveLength(10);
  });

  it('tracks a bounded window of active hours', async () => {
    const { guard, clock } = createGuard({ detection: { continuity: { maxTrackedHours: 24 } } });
    const timestamps = Array.from({ length: 50 }, (_, h) => START + h * 3_600_000);
    await replay(guard, clock, 'k', timestamps);
    const hours = (await guard.inspect('k'))!.activeHours;
    expect(hours).toHaveLength(24);
    expect(hours[0]).toBe(Math.floor(START / 3_600_000) + 26);
  });

  it('analyzes and resets clients', async () => {
    const { guard, clock } = createGuard();
    expect(await guard.analyze('k')).toBeUndefined();
    await replay(guard, clock, 'k', patternTimestamps(START, 30, [5000]));
    expect((await guard.analyze('k'))?.score).toBeGreaterThan(0.5);
    await guard.reset('k');
    expect(await guard.inspect('k')).toBeUndefined();
  });

  it('calls onDecision and survives a throwing hook', async () => {
    const onDecision = jest.fn(() => {
      throw new Error('logger down');
    });
    const { guard } = createGuard({ onDecision });
    await expect(guard.check('k')).resolves.toMatchObject({ action: 'allow' });
    expect(onDecision).toHaveBeenCalledTimes(1);
  });

  it('serialises concurrent checks for the same key', async () => {
    const store = new MemoryStore();
    const slow: StateStore = {
      get: async (key) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return store.get(key);
      },
      set: (key, state, ttl) => store.set(key, state, ttl),
      delete: (key) => store.delete(key),
    };
    const { guard } = createGuard({ store: slow, detection: { enabled: false } });
    await Promise.all(Array.from({ length: 10 }, () => guard.check('k')));
    expect((await guard.inspect('k'))?.window.current).toBe(10);
  });

  it('uses a real clock and a default store when none is given', async () => {
    const guard = new BotGuard();
    expect((await guard.check('192.0.2.1')).timestamp).toBeLessThanOrEqual(Date.now());
  });

  it('validates its options', () => {
    expect(() => new BotGuard({ stateTtlMs: 0 })).toThrow(RangeError);
    expect(() => new BotGuard({ rateLimit: { maxRequests: 0 } })).toThrow(RangeError);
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
