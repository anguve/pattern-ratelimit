import { DEFAULT_DETECTION } from '../../../src';
import {
  detectCycle,
  intervalsMatch,
  logBin,
  noisyOr,
  normalizedIntervalEntropy,
} from '../../../src/math/patterns';
import { intervals } from '../../../src/math/statistics';
import { humanTimestamps, mulberry32, patternTimestamps } from '../../helpers/traffic';

const cycleOptions = DEFAULT_DETECTION.cycle;

describe('logBin', () => {
  it('maps intervals to logarithmic bins', () => {
    expect(logBin(1, 4)).toBe(0);
    expect(logBin(0, 4)).toBe(0);
    expect(logBin(1024, 1)).toBe(10);
    expect(logBin(5000, 4)).toBe(logBin(5200, 4));
    expect(logBin(5000, 4)).not.toBe(logBin(60_000, 4));
  });
});

describe('normalizedIntervalEntropy', () => {
  it('is 0 for constant intervals and for tiny samples', () => {
    expect(normalizedIntervalEntropy([5000, 5000, 5000, 5000], 4, 16)).toBe(0);
    expect(normalizedIntervalEntropy([5000], 4, 16)).toBe(0);
  });

  it('is high for human think time', () => {
    const deltas = intervals(humanTimestamps(0, 60, mulberry32(7)));
    expect(normalizedIntervalEntropy(deltas, 4, 16)).toBeGreaterThan(0.75);
  });

  it('is low for a three-step cycle', () => {
    const deltas = intervals(patternTimestamps(0, 60, [5000, 60_000, 120_000]));
    expect(normalizedIntervalEntropy(deltas, 4, 16)).toBeCloseTo(Math.log2(3) / 4);
  });
});

describe('intervalsMatch', () => {
  it('uses the larger of absolute and relative tolerance', () => {
    expect(intervalsMatch(100, 140, { relativeTolerance: 0.1, absoluteToleranceMs: 50 })).toBe(true);
    expect(intervalsMatch(10_000, 10_900, { relativeTolerance: 0.1, absoluteToleranceMs: 50 })).toBe(true);
    expect(intervalsMatch(10_000, 12_000, { relativeTolerance: 0.1, absoluteToleranceMs: 50 })).toBe(false);
  });
});

describe('detectCycle', () => {
  it('returns null without enough data', () => {
    expect(detectCycle([], cycleOptions)).toBeNull();
    expect(detectCycle([1000, 1000], cycleOptions)).toBeNull();
  });

  it('detects a fixed interval as period 1', () => {
    const cycle = detectCycle(intervals(patternTimestamps(0, 40, [5000])), cycleOptions);
    expect(cycle).toEqual({ period: 1, matchRatio: 1, template: [5000] });
  });

  it('detects 5s → 1m → 2m repeating as period 3', () => {
    const rng = mulberry32(3);
    const deltas = intervals(patternTimestamps(0, 60, [5000, 60_000, 120_000], rng, 0.05));
    const cycle = detectCycle(deltas, cycleOptions);
    expect(cycle?.period).toBe(3);
    expect(cycle?.matchRatio).toBeGreaterThan(0.95);
    expect(cycle?.template.map((t) => Math.round(t / 1000))).toEqual([5, 60, 120]);
  });

  it('does not prefer harmonics of the real period', () => {
    const deltas = intervals(patternTimestamps(0, 80, [1000, 2000]));
    expect(detectCycle(deltas, cycleOptions)?.period).toBe(2);
  });

  it('finds no convincing cycle in human traffic', () => {
    const deltas = intervals(humanTimestamps(0, 80, mulberry32(11)));
    expect(detectCycle(deltas, cycleOptions)?.matchRatio ?? 0).toBeLessThan(0.4);
  });
});

describe('noisyOr', () => {
  it('combines weighted probabilities', () => {
    expect(noisyOr([], [])).toBe(0);
    expect(noisyOr([1], [1])).toBe(1);
    expect(noisyOr([0.5, 0.5], [1, 1])).toBeCloseTo(0.75);
    expect(noisyOr([1, 0], [0.9, 1])).toBeCloseTo(0.9);
    expect(noisyOr([2], [])).toBe(1);
  });
});
