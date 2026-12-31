import {
  burstiness,
  exponentialFitDistance,
  ksStatistic,
  memoryCoefficient,
  uniformFitDistance,
} from '../../../src/math/distribution';
import { intervals } from '../../../src/math/statistics';
import {
  exponentialBotTimestamps,
  humanTimestamps,
  mulberry32,
  uniformBotTimestamps,
} from '../../helpers/traffic';

describe('ksStatistic', () => {
  it('measures the distance between empirical and theoretical CDFs', () => {
    expect(ksStatistic([], (x) => x)).toBe(0);
    expect(ksStatistic([0.5], (x) => x)).toBeCloseTo(0.5);
    expect(ksStatistic([0.1, 0.3, 0.5, 0.7, 0.9], (x) => x)).toBeCloseTo(0.1);
  });
});

describe('fit distances', () => {
  const uniform = intervals(uniformBotTimestamps(0, 121, mulberry32(1), 2000, 10_000));
  const exponential = intervals(exponentialBotTimestamps(0, 121, mulberry32(2), 15_000));
  const human = intervals(humanTimestamps(0, 121, mulberry32(3)));

  it('recognise uniform generators', () => {
    expect(uniformFitDistance(uniform)).toBeLessThan(1.5);
    expect(uniformFitDistance(human)).toBeGreaterThan(4);
  });

  it('recognise exponential generators', () => {
    expect(exponentialFitDistance(exponential)).toBeLessThan(1.5);
    expect(exponentialFitDistance(human)).toBeGreaterThan(exponentialFitDistance(exponential));
  });

  it('handle degenerate input', () => {
    expect(uniformFitDistance([1, 2])).toBe(0);
    expect(uniformFitDistance([5, 5, 5])).toBe(0);
    expect(exponentialFitDistance([1, 2])).toBe(0);
    expect(exponentialFitDistance([5, 5, 5])).toBe(0);
  });
});

describe('burstiness', () => {
  it('is −1 for periodic and > 0 for bursty series', () => {
    expect(burstiness([])).toBe(0);
    expect(burstiness([5, 5, 5])).toBe(-1);
    expect(burstiness([1, 1, 1, 1, 100])).toBeGreaterThan(0);
  });
});

describe('memoryCoefficient', () => {
  it('captures correlation between consecutive values', () => {
    expect(memoryCoefficient([1, 2])).toBe(0);
    expect(memoryCoefficient([3, 3, 3, 3])).toBe(0);
    expect(memoryCoefficient([1, 2, 3, 4, 5, 6, 7, 8])).toBeCloseTo(1);
    expect(memoryCoefficient([1, 9, 1, 9, 1, 9])).toBeCloseTo(-1);
  });
});
