import {
  analyzePattern,
  createDefaultDetectors,
  extractFeatures,
  NavigationSignal,
  PatternAnalyzer,
  QuantizationSignal,
  resolveDetectionConfig,
  type ScoreFusion,
  type SignalDetector,
} from '../../../src';
import { integerSleepBotTimestamps, mulberry32, patternTimestamps } from '../../helpers/traffic';

const config = resolveDetectionConfig();

describe('createDefaultDetectors', () => {
  it('provides 21 uniquely named detectors matching the configured weights', () => {
    const names = createDefaultDetectors().map((d) => d.name);
    expect(names).toHaveLength(21);
    expect(new Set(names).size).toBe(21);
    expect(names.sort()).toEqual(Object.keys(config.weights).sort());
  });
});

describe('PatternAnalyzer', () => {
  it('accepts custom detectors with fallback weights (Open/Closed)', () => {
    const nightOwl: SignalDetector = { name: 'nightOwl', weight: 1, evaluate: () => ({ score: 1 }) };
    const analyzer = new PatternAnalyzer(config, { detectors: [nightOwl] });
    const result = analyzer.analyze({
      timestamps: patternTimestamps(0, 20, [1234, 98_765, 4321]),
      activeHours: [],
    });
    expect(result.signals['nightOwl']).toBe(1);
    expect(result.score).toBeCloseTo(result.confidence);
    expect(analyzer.signalNames).toEqual(['nightOwl']);
  });

  it('defaults custom weights to 1 and clamps scores', () => {
    const loud: SignalDetector = { name: 'loud', evaluate: () => ({ score: 7 }) };
    const result = new PatternAnalyzer(config, { detectors: [loud] }).analyze({
      timestamps: patternTimestamps(0, 30, [5000]),
      activeHours: [],
    });
    expect(result.signals['loud']).toBe(1);
  });

  it('accepts a custom fusion strategy', () => {
    const maxFusion: ScoreFusion = { combine: (scores) => Math.max(...scores) };
    const result = new PatternAnalyzer(config, { fusion: maxFusion }).analyze({
      timestamps: patternTimestamps(0, 60, [5000]),
      activeHours: [],
    });
    expect(result.score).toBeCloseTo(result.confidence);
  });

  it('rejects duplicate detector names', () => {
    const d: SignalDetector = { name: 'x', evaluate: () => ({ score: 0 }) };
    expect(() => new PatternAnalyzer(config, { detectors: [d, d] })).toThrow('Duplicate');
  });
});

describe('individual detectors', () => {
  it('QuantizationSignal can be disabled for low-resolution clocks', () => {
    const ts = integerSleepBotTimestamps(0, 80, mulberry32(1), 1, 9);
    const features = extractFeatures({ timestamps: ts, activeHours: [] }, config);
    expect(new QuantizationSignal().evaluate(features, config).score).toBe(1);
    const off = resolveDetectionConfig({ quantization: { enabled: false } });
    expect(new QuantizationSignal().evaluate(features, off).score).toBe(0);
    const tiny = extractFeatures({ timestamps: [1, 2], activeHours: [] }, config);
    expect(new QuantizationSignal().evaluate(tiny, config).score).toBe(0);
  });

  it('NavigationSignal flags scripted route loops but not a single refreshed page', () => {
    const ts = patternTimestamps(0, 60, [1000]);
    const loop = Array.from({ length: 60 }, (_, i) => ['a', 'b', 'c', 'd'][i % 4]!);
    const scripted = extractFeatures({ timestamps: ts, activeHours: [], routes: loop }, config);
    expect(new NavigationSignal().evaluate(scripted, config).score).toBe(1);
    const refresh = extractFeatures(
      { timestamps: ts, activeHours: [], routes: new Array(60).fill('home') },
      config,
    );
    expect(new NavigationSignal().evaluate(refresh, config).score).toBe(0);
  });

  it('CoordinationSignal grows with clients sharing a fingerprint', () => {
    const ts = patternTimestamps(0, 60, [5000, 60_000, 120_000]);
    const solo = analyzePattern(ts, [], config);
    const two = analyzePattern(ts, [], config, { coordinatedClients: 2 });
    const many = analyzePattern(ts, [], config, { coordinatedClients: 5 });
    expect(solo.signals.coordination).toBe(0);
    expect(two.signals.coordination).toBeCloseTo(0.5);
    expect(many.signals.coordination).toBe(1);
    expect(many.metrics.fingerprint).toMatch(/^p3:/);
  });
});
