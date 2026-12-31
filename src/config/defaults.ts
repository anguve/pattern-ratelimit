import type { DetectionConfig, RateLimitConfig } from '../core/types';
import { DEFAULT_PROBE_PATTERNS } from '../detection/reconnaissance/probes';

/**
 * Default volumetric limits: 100 requests per minute, 1 minute base block.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export const DEFAULT_RATE_LIMIT: Readonly<RateLimitConfig> = Object.freeze({
  windowMs: 60_000,
  maxRequests: 100,
  blockDurationMs: 60_000,
  maxBlockDurationMs: 86_400_000,
  strikeDecayMs: 86_400_000,
});

/**
 * Default detector configuration, tuned so that typical human browsing scores
 * well below `0.6` while schedulers and repeating scripts score above `0.85`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export const DEFAULT_DETECTION: Readonly<DetectionConfig> = Object.freeze({
  enabled: true,
  historySize: 120,
  minSamples: 8,
  confidenceScale: 12,
  challengeThreshold: 0.6,
  blockThreshold: 0.85,
  maxHumanCv: 0.5,
  binsPerOctave: 4,
  entropyReferenceBins: 16,
  cycle: Object.freeze({
    maxPeriod: 12,
    relativeTolerance: 0.15,
    absoluteToleranceMs: 50,
    minRepetitions: 3,
    minMatchRatio: 0.5,
  }),
  autocorrelation: Object.freeze({ maxLag: 12, threshold: 0.3 }),
  continuity: Object.freeze({ minObservedHours: 24, humanMaxRatio: 0.6, maxTrackedHours: 168 }),
  symbolBinsPerOctave: 2,
  sampleEntropy: Object.freeze({
    dimension: 2,
    tolerance: 0.15,
    minMatches: 10,
    regularBelow: 0.3,
    humanAbove: 1.5,
  }),
  complexity: Object.freeze({ regularBelow: 0.35, humanAbove: 0.75 }),
  predictability: Object.freeze({ humanBelow: 0.5, samplesPerCell: 2 }),
  phase: Object.freeze({ searchWidth: 0.05, steps: 200, minCycles: 4, significance: 3, fullSignificance: 8 }),
  quantization: Object.freeze({ enabled: true, moduliMs: [1000] }),
  randomness: Object.freeze({
    uniformFitBelow: 1.0,
    uniformNoFitAbove: 1.8,
    exponentialFitBelow: 0.9,
    exponentialNoFitAbove: 1.5,
    exponentialMaxScore: 0.75,
    memorylessBelow: 0.1,
    memoryAbove: 0.3,
    minSamples: 60,
    fullSamples: 100,
  }),
  sessions: Object.freeze({
    gapMs: 1_800_000,
    maxTracked: 50,
    minSessions: 6,
    maxSizeCv: 0.3,
    humanPeriodsMs: [86_400_000, 604_800_000],
    humanPeriodTolerance: 0.1,
  }),
  navigation: Object.freeze({ historySize: 120, minDistinctRoutes: 3 }),
  coordination: Object.freeze({ minPeriodicity: 0.5, clientsForFullScore: 3 }),
  sequence: Object.freeze({
    maxPeriod: 12,
    minRepetitions: 4,
    minExcess: 0.4,
    minExcessTwoStep: 0.6,
    baseScore: 0.65,
    regularRhythmCv: 0.15,
    humanRhythmCv: 0.5,
    exactMatchRatio: 0.9,
    fullRepetitions: 24,
  }),
  routeFocus: Object.freeze({
    minRoutes: 20,
    focusShare: 0.8,
    ignoreRoutes: ['GET /favicon.ico', 'GET /robots.txt', 'GET /health', 'GET /healthz'],
  }),
  routeSwarm: Object.freeze({ minRequests: 5, minFocusBound: 0.5, clientsForFullScore: 10 }),
  methods: Object.freeze({
    standard: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    passive: ['HEAD', 'OPTIONS'],
    minMethodsPerPath: 5,
    pathsForFullScore: 2,
    unusualBase: 0.35,
  }),
  scanning: Object.freeze({
    notFoundStatuses: [404, 405, 410],
    humanRate: 0.15,
    scannerRate: 0.5,
    z: 1.96,
    probePatterns: DEFAULT_PROBE_PATTERNS,
    probeBase: 0.35,
  }),
  weights: Object.freeze({
    regularity: 0.9,
    entropy: 0.5,
    periodicity: 0.95,
    autocorrelation: 0.7,
    continuity: 0.6,
    sampleEntropy: 0.8,
    complexity: 0.7,
    predictability: 0.7,
    phaseLock: 0.9,
    quantization: 0.95,
    syntheticRandomness: 0.92,
    sessionCadence: 0.7,
    sessionUniformity: 0.6,
    navigation: 0.65,
    coordination: 0.9,
    sequence: 0.95,
    routeFocus: 0.9,
    routeSwarm: 0.95,
    notFound: 0.9,
    probing: 0.95,
    methodTampering: 0.95,
  }),
});
