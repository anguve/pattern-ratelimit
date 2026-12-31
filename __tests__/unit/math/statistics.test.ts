import {
  autocorrelation,
  clamp,
  coefficientOfVariation,
  intervals,
  maxAutocorrelation,
  mean,
  median,
  shannonEntropy,
  standardDeviation,
  variance,
} from '../../../src/math/statistics';

describe('statistics', () => {
  it('clamps values and NaN', () => {
    expect(clamp(2)).toBe(1);
    expect(clamp(-1)).toBe(0);
    expect(clamp(0.4)).toBe(0.4);
    expect(clamp(Number.NaN, 3, 5)).toBe(3);
    expect(clamp(10, 0, 5)).toBe(5);
  });

  it('computes mean, variance and standard deviation', () => {
    expect(mean([])).toBe(0);
    expect(mean([2, 4, 6])).toBe(4);
    expect(variance([])).toBe(0);
    expect(variance([2, 4, 4, 4, 5, 5, 7, 9])).toBe(4);
    expect(standardDeviation([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
  });

  it('computes the coefficient of variation', () => {
    expect(coefficientOfVariation([])).toBe(0);
    expect(coefficientOfVariation([0, 0])).toBe(0);
    expect(coefficientOfVariation([5, 5, 5])).toBe(0);
    expect(coefficientOfVariation([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(0.4);
  });

  it('computes the median without mutating input', () => {
    const input = [3, 1, 2];
    expect(median(input)).toBe(2);
    expect(input).toEqual([3, 1, 2]);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });

  it('derives intervals and clamps negative ones', () => {
    expect(intervals([])).toEqual([]);
    expect(intervals([10])).toEqual([]);
    expect(intervals([0, 5, 15, 10])).toEqual([5, 10, 0]);
  });

  it('computes Shannon entropy in bits', () => {
    expect(shannonEntropy([])).toBe(0);
    expect(shannonEntropy([0, 0])).toBe(0);
    expect(shannonEntropy([8])).toBe(0);
    expect(shannonEntropy([1, 1])).toBeCloseTo(1);
    expect(shannonEntropy([1, 1, 1, 1])).toBeCloseTo(2);
    expect(shannonEntropy(new Map([['a', 2]]).values())).toBe(0);
  });

  it('computes autocorrelation', () => {
    const alternating = [1, 10, 1, 10, 1, 10, 1, 10];
    expect(autocorrelation(alternating, 2)).toBeGreaterThan(0.7);
    expect(autocorrelation(alternating, 1)).toBeLessThan(-0.7);
    expect(autocorrelation([5, 5, 5, 5], 1)).toBe(0);
    expect(autocorrelation([1, 2, 3], 0)).toBe(0);
    expect(autocorrelation([1, 2, 3], 3)).toBe(0);
    expect(autocorrelation([1, 2, 3], 1.5)).toBe(0);
  });

  it('finds the lag with maximum autocorrelation', () => {
    const cycle = Array.from({ length: 30 }, (_, i) => [5, 60, 120][i % 3]!);
    expect(maxAutocorrelation(cycle, 12)).toEqual({ lag: 3, value: expect.any(Number) });
    expect(maxAutocorrelation(cycle, 12).value).toBeGreaterThan(0.85);
    expect(maxAutocorrelation([1, 2], 12)).toEqual({ lag: 0, value: 0 });
  });
});
