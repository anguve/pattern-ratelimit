import {
  meanResultantLength,
  quantizationTest,
  rayleighPValue,
  scanPhaseLocking,
  significanceScore,
} from '../../../src/math/circular';
import { intervals } from '../../../src/math/statistics';
import {
  cronBotTimestamps,
  humanTimestamps,
  integerSleepBotTimestamps,
  mulberry32,
} from '../../helpers/traffic';

const scan = { searchWidth: 0.05, steps: 200, minCycles: 4 };

describe('meanResultantLength', () => {
  it('measures angular concentration', () => {
    expect(meanResultantLength([])).toBe(0);
    expect(meanResultantLength([1, 1, 1])).toBeCloseTo(1);
    expect(meanResultantLength([0, Math.PI])).toBeCloseTo(0);
  });
});

describe('rayleighPValue', () => {
  it('maps concentration to significance', () => {
    expect(rayleighPValue(0.5, 0)).toBe(1);
    expect(rayleighPValue(0, 50)).toBeCloseTo(1);
    expect(rayleighPValue(1, 50)).toBeLessThan(1e-15);
    expect(rayleighPValue(0.3, 50)).toBeGreaterThan(rayleighPValue(0.5, 50));
  });
});

describe('significanceScore', () => {
  it('rescales −log10 p', () => {
    expect(significanceScore(1e-3, 3, 8)).toBe(0);
    expect(significanceScore(1e-8, 3, 8)).toBe(1);
    expect(significanceScore(0, 3, 8)).toBe(1);
    expect(significanceScore(1e-5, 3, 7)).toBeCloseTo(0.5);
  });
});

describe('scanPhaseLocking', () => {
  it('finds a cron period even with skipped beats', () => {
    const ts = cronBotTimestamps(0, 100, mulberry32(1), 60_000, 0.4);
    const result = scanPhaseLocking(ts, [120_000, 60_000], scan)!;
    expect(result.adjustedPValue).toBeLessThan(1e-20);
    expect(
      Math.abs(result.periodMs - 60_000) / 60_000 < 0.01 ||
        Math.abs(result.periodMs - 120_000) / 120_000 < 0.01,
    ).toBe(true);
  });

  it('does not report significance for human traffic', () => {
    const ts = humanTimestamps(0, 120, mulberry32(3));
    const median = [...intervals(ts)].sort((a, b) => a - b)[60]!;
    expect(scanPhaseLocking(ts, [median], scan)!.adjustedPValue).toBeGreaterThan(1e-3);
  });

  it('returns null when nothing is testable', () => {
    expect(scanPhaseLocking([1, 2], [1], scan)).toBeNull();
    expect(scanPhaseLocking([0, 10, 20], [1000, 0, Number.NaN], scan)).toBeNull();
  });
});

describe('quantizationTest', () => {
  it('detects whole-second sleeps', () => {
    const ts = integerSleepBotTimestamps(123, 100, mulberry32(4), 1, 20);
    expect(quantizationTest([intervals(ts), ts], [1000])!.adjustedPValue).toBeLessThan(1e-20);
  });

  it('is not significant for millisecond-random timing', () => {
    const ts = humanTimestamps(0, 100, mulberry32(5));
    expect(quantizationTest([intervals(ts), ts], [1000])!.adjustedPValue).toBeGreaterThan(1e-3);
  });

  it('skips short series', () => {
    expect(quantizationTest([[1, 2]], [1000])).toBeNull();
    expect(quantizationTest([[-500, 1500, 2500]], [1000])!.resultantLength).toBeCloseTo(1);
  });
});
