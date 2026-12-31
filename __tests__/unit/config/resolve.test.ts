import {
  DEFAULT_DETECTION,
  DEFAULT_RATE_LIMIT,
  resolveDetectionConfig,
  resolveRateLimitConfig,
} from '../../../src';

describe('resolveRateLimitConfig', () => {
  it('returns defaults', () => {
    expect(resolveRateLimitConfig()).toEqual(DEFAULT_RATE_LIMIT);
  });

  it('merges overrides', () => {
    expect(resolveRateLimitConfig({ maxRequests: 5 }).maxRequests).toBe(5);
  });

  it.each([
    [{ windowMs: 0 }],
    [{ maxRequests: 1.5 }],
    [{ blockDurationMs: -1 }],
    [{ maxBlockDurationMs: Number.NaN }],
    [{ strikeDecayMs: 0 }],
    [{ blockDurationMs: 1000, maxBlockDurationMs: 500 }],
  ])('rejects %j', (input) => {
    expect(() => resolveRateLimitConfig(input)).toThrow(RangeError);
  });
});

describe('resolveDetectionConfig', () => {
  it('returns defaults and deep-merges nested options', () => {
    expect(resolveDetectionConfig()).toEqual(DEFAULT_DETECTION);
    const config = resolveDetectionConfig({ cycle: { maxPeriod: 4 }, weights: { entropy: 0.1 } });
    expect(config.cycle.maxPeriod).toBe(4);
    expect(config.cycle.relativeTolerance).toBe(DEFAULT_DETECTION.cycle.relativeTolerance);
    expect(config.weights.entropy).toBe(0.1);
    expect(config.weights.regularity).toBe(DEFAULT_DETECTION.weights.regularity);
  });

  it.each([
    [{ historySize: 0 }],
    [{ historySize: 2, minSamples: 1 }],
    [{ minSamples: 200 }],
    [{ confidenceScale: 0 }],
    [{ challengeThreshold: 1.5 }],
    [{ blockThreshold: -0.1 }],
    [{ challengeThreshold: 0.9, blockThreshold: 0.8 }],
    [{ maxHumanCv: 0 }],
    [{ binsPerOctave: 0 }],
    [{ entropyReferenceBins: 1 }],
    [{ cycle: { maxPeriod: 0 } }],
    [{ cycle: { relativeTolerance: 2 } }],
    [{ cycle: { absoluteToleranceMs: -1 } }],
    [{ cycle: { minRepetitions: 1 } }],
    [{ cycle: { minMatchRatio: 1 } }],
    [{ autocorrelation: { maxLag: 0 } }],
    [{ autocorrelation: { threshold: 1 } }],
    [{ continuity: { minObservedHours: 0 } }],
    [{ continuity: { humanMaxRatio: 1 } }],
    [{ continuity: { maxTrackedHours: 0 } }],
    [{ weights: { periodicity: 3 } }],
    [{ symbolBinsPerOctave: 0 }],
    [{ sampleEntropy: { dimension: 0 } }],
    [{ sampleEntropy: { tolerance: 0 } }],
    [{ sampleEntropy: { minMatches: 0 } }],
    [{ sampleEntropy: { regularBelow: 2, humanAbove: 1 } }],
    [{ complexity: { regularBelow: -1 } }],
    [{ predictability: { humanBelow: 1 } }],
    [{ predictability: { humanBelow: 2 } }],
    [{ predictability: { samplesPerCell: 0 } }],
    [{ phase: { searchWidth: 1 } }],
    [{ phase: { searchWidth: -0.1 } }],
    [{ phase: { steps: 0 } }],
    [{ phase: { minCycles: 0 } }],
    [{ phase: { significance: 9, fullSignificance: 8 } }],
    [{ quantization: { moduliMs: [0] } }],
    [{ randomness: { uniformFitBelow: 3 } }],
    [{ randomness: { exponentialFitBelow: Number.NaN } }],
    [{ randomness: { exponentialMaxScore: 2 } }],
    [{ randomness: { memorylessBelow: 0.5 } }],
    [{ randomness: { minSamples: 200 } }],
    [{ sessions: { gapMs: 0 } }],
    [{ sessions: { maxTracked: 0 } }],
    [{ sessions: { minSessions: 2 } }],
    [{ sessions: { minSessions: 60 } }],
    [{ sessions: { maxSizeCv: 0 } }],
    [{ sessions: { humanPeriodTolerance: 2 } }],
    [{ sessions: { humanPeriodsMs: [-1] } }],
    [{ navigation: { historySize: 0 } }],
    [{ navigation: { minDistinctRoutes: 0 } }],
    [{ coordination: { minPeriodicity: 2 } }],
    [{ coordination: { clientsForFullScore: 0 } }],
    [{ coordination: { clientsForFullScore: 1 } }],
    [{ sequence: { maxPeriod: 1 } }],
    [{ sequence: { minRepetitions: 1 } }],
    [{ sequence: { minExcess: 1 } }],
    [{ sequence: { minExcessTwoStep: 1 } }],
    [{ sequence: { minExcessTwoStep: -1 } }],
    [{ sequence: { baseScore: 2 } }],
    [{ sequence: { regularRhythmCv: 0.6, humanRhythmCv: 0.5 } }],
    [{ sequence: { exactMatchRatio: 1 } }],
    [{ sequence: { fullRepetitions: 8 } }],
    [{ sequence: { fullRepetitions: Number.NaN } }],
    [{ methods: { standard: ['get'] } }],
    [{ methods: { passive: [1 as unknown as string] } }],
    [{ methods: { minMethodsPerPath: 1 } }],
    [{ methods: { pathsForFullScore: 0 } }],
    [{ methods: { unusualBase: 1 } }],
    [{ routeFocus: { minRoutes: 0 } }],
    [{ routeFocus: { focusShare: 1 } }],
    [{ routeFocus: { focusShare: -1 } }],
    [{ routeFocus: { ignoreRoutes: [1 as unknown as string] } }],
    [{ routeSwarm: { minRequests: 0 } }],
    [{ routeSwarm: { minFocusBound: 2 } }],
    [{ routeSwarm: { clientsForFullScore: 1 } }],
    [{ scanning: { notFoundStatuses: [99] } }],
    [{ scanning: { humanRate: 0.6, scannerRate: 0.5 } }],
    [{ scanning: { z: 0 } }],
    [{ scanning: { probePatterns: ['x' as unknown as RegExp] } }],
    [{ scanning: { probeBase: 0 } }],
    [{ scanning: { probeBase: 1 } }],
  ])('rejects %j', (input) => {
    expect(() => resolveDetectionConfig(input)).toThrow(RangeError);
  });
});
