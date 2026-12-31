import { createEmptyState, ExponentialBackoffPolicy } from '../../../src';

describe('ExponentialBackoffPolicy', () => {
  const policy = new ExponentialBackoffPolicy({
    blockDurationMs: 100,
    maxBlockDurationMs: 350,
    strikeDecayMs: 1000,
  });

  it('doubles the block with every strike up to the cap', () => {
    const state = createEmptyState(0);
    expect([1, 2, 3, 4].map(() => policy.strike(state, 0))).toEqual([100, 200, 350, 350]);
    expect(state.blockedUntil).toBe(350);
    expect(state.strikes).toBe(4);
  });

  it('forgets strikes after the decay period', () => {
    const state = createEmptyState(0);
    policy.strike(state, 0);
    policy.decay(state, 500);
    expect(state.strikes).toBe(1);
    policy.decay(state, 1001);
    expect(state.strikes).toBe(0);
  });
});
