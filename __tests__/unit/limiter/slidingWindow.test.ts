import { slidingWindowHit } from '../../../src/limiter/slidingWindow';

describe('slidingWindowHit', () => {
  const windowMs = 1000;

  it('starts a new window', () => {
    const result = slidingWindowHit(undefined, 1500, windowMs);
    expect(result.state).toEqual({ start: 1000, current: 1, previous: 0 });
    expect(result.estimate).toBe(1);
    expect(result.resetAt).toBe(2000);
  });

  it('counts inside the same window without mutating input', () => {
    const input = { start: 1000, current: 3, previous: 0 };
    const result = slidingWindowHit(input, 1200, windowMs);
    expect(result.state.current).toBe(4);
    expect(input.current).toBe(3);
  });

  it('weights the previous window by the elapsed fraction', () => {
    const result = slidingWindowHit({ start: 1000, current: 10, previous: 0 }, 2250, windowMs);
    expect(result.state).toEqual({ start: 2000, current: 1, previous: 10 });
    expect(result.estimate).toBeCloseTo(10 * 0.75 + 1);
  });

  it('resets after more than one idle window', () => {
    const result = slidingWindowHit({ start: 1000, current: 10, previous: 4 }, 5000, windowMs);
    expect(result.state).toEqual({ start: 5000, current: 1, previous: 0 });
  });

  it('tolerates clocks moving backwards', () => {
    const result = slidingWindowHit({ start: 5000, current: 2, previous: 1 }, 4100, windowMs);
    expect(result.state).toEqual({ start: 5000, current: 3, previous: 1 });
    expect(result.estimate).toBe(4);
  });
});
