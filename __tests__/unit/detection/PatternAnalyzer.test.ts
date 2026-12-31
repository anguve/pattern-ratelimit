import { DEFAULT_DETECTION, resolveDetectionConfig } from '../../../src';
import { activeHourRatio, analyzePattern, PatternAnalyzer } from '../../../src';
import { humanTimestamps, mulberry32, patternTimestamps } from '../../helpers/traffic';

const config = resolveDetectionConfig();
const HOUR = 3_600_000;

function hoursOf(timestamps: number[]): number[] {
  return [...new Set(timestamps.map((t) => Math.floor(t / HOUR)))];
}

function analyze(timestamps: number[]) {
  return analyzePattern(timestamps, hoursOf(timestamps), config);
}

describe('activeHourRatio', () => {
  it('handles empty and full coverage', () => {
    expect(activeHourRatio([])).toEqual({ ratio: 0, observedHours: 0 });
    expect(activeHourRatio([10, 11, 12, 13])).toEqual({ ratio: 1, observedHours: 4 });
    expect(activeHourRatio([10, 13])).toEqual({ ratio: 0.5, observedHours: 4 });
  });
});

describe('analyzePattern', () => {
  it('returns a neutral analysis below minSamples', () => {
    const result = analyze(patternTimestamps(0, 5, [5000]));
    expect(result).toEqual(new PatternAnalyzer(config).empty(4));
  });

  it.each([1, 2, 3, 4, 5])('scores human traffic as allowed (seed %i)', (seed) => {
    const result = analyze(humanTimestamps(0, 100, mulberry32(seed)));
    expect(result.score).toBeLessThan(DEFAULT_DETECTION.challengeThreshold);
  });

  it('flags a request every 5 seconds', () => {
    const result = analyze(patternTimestamps(0, 100, [5000]));
    expect(result.signals.regularity).toBe(1);
    expect(result.metrics.cycle?.period).toBe(1);
    expect(result.score).toBeGreaterThanOrEqual(DEFAULT_DETECTION.blockThreshold);
  });

  it('flags 5s → 1m → 2m cycles even though the CV is high', () => {
    const result = analyze(patternTimestamps(0, 100, [5000, 60_000, 120_000], mulberry32(9), 0.05));
    expect(result.metrics.coefficientOfVariation).toBeGreaterThan(0.5);
    expect(result.signals.regularity).toBe(0);
    expect(result.metrics.cycle?.period).toBe(3);
    expect(result.signals.periodicity).toBeGreaterThan(0.9);
    expect(result.metrics.autocorrelationLag).toBe(3);
    expect(result.score).toBeGreaterThanOrEqual(DEFAULT_DETECTION.blockThreshold);
  });

  it('flags a jittered scheduler (5s ± 20%)', () => {
    const result = analyze(patternTimestamps(0, 100, [5000], mulberry32(4), 0.2));
    expect(result.score).toBeGreaterThanOrEqual(DEFAULT_DETECTION.challengeThreshold);
  });

  it('flags a long, complex cycle of 7 steps', () => {
    const steps = [3000, 45_000, 8000, 120_000, 15_000, 2000, 30_000];
    const result = analyze(patternTimestamps(0, 110, steps, mulberry32(5), 0.03));
    expect(result.metrics.cycle?.period).toBe(7);
    expect(result.score).toBeGreaterThanOrEqual(DEFAULT_DETECTION.blockThreshold);
  });

  it('uses 24/7 activity as a signal once enough hours are observed', () => {
    // A random-timing bot that never sleeps: one request at a random minute of every hour for 3 days.
    const rng = mulberry32(21);
    const timestamps = Array.from({ length: 72 }, (_, h) => h * HOUR + Math.floor(rng() * HOUR));
    const result = analyze(timestamps);
    expect(result.metrics.observedHours).toBe(72);
    expect(result.signals.continuity).toBe(1);
  });

  it('ignores continuity for short observation spans', () => {
    const result = analyze(humanTimestamps(0, 30, mulberry32(2)));
    expect(result.signals.continuity).toBe(0);
  });

  it('grows confidence with the sample size', () => {
    const small = analyze(patternTimestamps(0, 10, [5000]));
    const large = analyze(patternTimestamps(0, 100, [5000]));
    expect(small.confidence).toBeLessThan(large.confidence);
    expect(small.score).toBeLessThan(DEFAULT_DETECTION.blockThreshold);
  });
});
