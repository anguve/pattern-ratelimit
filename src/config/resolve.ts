import { parseDuration } from '../shared/duration';
import type {
  DeepPartial,
  DetectionConfig,
  RateLimitConfig,
  RateLimitInput,
  SignalScores,
} from '../core/types';
import { DEFAULT_DETECTION, DEFAULT_RATE_LIMIT } from './defaults';
import { assertPositive, assertPositiveInteger, assertRange, assertUnit } from './validators';

/**
 * Merges user rate-limit options over the defaults and validates them.
 *
 * @param input - Partial configuration; durations accept ms or strings such as `"1m"`.
 * @returns A complete, validated configuration.
 * @throws {RangeError} When a value is out of range.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function resolveRateLimitConfig(input: RateLimitInput = {}): RateLimitConfig {
  const config: RateLimitConfig = { ...DEFAULT_RATE_LIMIT };
  for (const key of ['windowMs', 'blockDurationMs', 'maxBlockDurationMs', 'strikeDecayMs'] as const) {
    const value = input[key];
    if (value !== undefined) config[key] = parseDuration(value, `rateLimit.${key}`);
  }
  if (input.maxRequests !== undefined) config.maxRequests = input.maxRequests;
  assertPositiveInteger('rateLimit.windowMs', config.windowMs);
  assertPositiveInteger('rateLimit.maxRequests', config.maxRequests);
  assertPositiveInteger('rateLimit.blockDurationMs', config.blockDurationMs);
  assertPositiveInteger('rateLimit.maxBlockDurationMs', config.maxBlockDurationMs);
  assertPositiveInteger('rateLimit.strikeDecayMs', config.strikeDecayMs);
  if (config.maxBlockDurationMs < config.blockDurationMs) {
    throw new RangeError('rateLimit.maxBlockDurationMs must be >= rateLimit.blockDurationMs');
  }
  return config;
}

/**
 * Deep-merges user detection options over the defaults and validates them.
 *
 * @param input - Partial configuration.
 * @returns A complete, validated configuration.
 * @throws {RangeError} When a value is out of range.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function resolveDetectionConfig(input: DeepPartial<DetectionConfig> = {}): DetectionConfig {
  const d = DEFAULT_DETECTION;
  const config: DetectionConfig = {
    ...d,
    ...input,
    cycle: { ...d.cycle, ...input.cycle },
    autocorrelation: { ...d.autocorrelation, ...input.autocorrelation },
    continuity: { ...d.continuity, ...input.continuity },
    sampleEntropy: { ...d.sampleEntropy, ...input.sampleEntropy },
    complexity: { ...d.complexity, ...input.complexity },
    predictability: { ...d.predictability, ...input.predictability },
    phase: { ...d.phase, ...input.phase },
    quantization: { ...d.quantization, ...input.quantization },
    randomness: { ...d.randomness, ...input.randomness },
    sessions: { ...d.sessions, ...input.sessions },
    navigation: { ...d.navigation, ...input.navigation },
    coordination: { ...d.coordination, ...input.coordination },
    sequence: { ...d.sequence, ...input.sequence },
    routeFocus: { ...d.routeFocus, ...input.routeFocus },
    routeSwarm: { ...d.routeSwarm, ...input.routeSwarm },
    methods: { ...d.methods, ...input.methods },
    scanning: { ...d.scanning, ...input.scanning },
    weights: { ...d.weights, ...input.weights },
  } as DetectionConfig;

  assertPositiveInteger('detection.historySize', config.historySize);
  if (config.historySize < 3) throw new RangeError('detection.historySize must be >= 3');
  assertPositiveInteger('detection.minSamples', config.minSamples);
  if (config.minSamples >= config.historySize) {
    throw new RangeError('detection.minSamples must be lower than detection.historySize');
  }
  assertPositive('detection.confidenceScale', config.confidenceScale);
  assertUnit('detection.challengeThreshold', config.challengeThreshold);
  assertUnit('detection.blockThreshold', config.blockThreshold);
  if (config.challengeThreshold > config.blockThreshold) {
    throw new RangeError('detection.challengeThreshold must be <= detection.blockThreshold');
  }
  assertPositive('detection.maxHumanCv', config.maxHumanCv);
  assertPositiveInteger('detection.binsPerOctave', config.binsPerOctave);
  assertPositiveInteger('detection.entropyReferenceBins', config.entropyReferenceBins);
  if (config.entropyReferenceBins < 2) throw new RangeError('detection.entropyReferenceBins must be >= 2');
  assertPositiveInteger('detection.cycle.maxPeriod', config.cycle.maxPeriod);
  assertUnit('detection.cycle.relativeTolerance', config.cycle.relativeTolerance);
  if (!Number.isFinite(config.cycle.absoluteToleranceMs) || config.cycle.absoluteToleranceMs < 0) {
    throw new RangeError('detection.cycle.absoluteToleranceMs must be >= 0');
  }
  assertPositiveInteger('detection.cycle.minRepetitions', config.cycle.minRepetitions);
  if (config.cycle.minRepetitions < 2) throw new RangeError('detection.cycle.minRepetitions must be >= 2');
  assertUnit('detection.cycle.minMatchRatio', config.cycle.minMatchRatio);
  if (config.cycle.minMatchRatio >= 1) throw new RangeError('detection.cycle.minMatchRatio must be < 1');
  assertPositiveInteger('detection.autocorrelation.maxLag', config.autocorrelation.maxLag);
  assertUnit('detection.autocorrelation.threshold', config.autocorrelation.threshold);
  if (config.autocorrelation.threshold >= 1) {
    throw new RangeError('detection.autocorrelation.threshold must be < 1');
  }
  assertPositiveInteger('detection.continuity.minObservedHours', config.continuity.minObservedHours);
  assertUnit('detection.continuity.humanMaxRatio', config.continuity.humanMaxRatio);
  if (config.continuity.humanMaxRatio >= 1) {
    throw new RangeError('detection.continuity.humanMaxRatio must be < 1');
  }
  assertPositiveInteger('detection.continuity.maxTrackedHours', config.continuity.maxTrackedHours);

  assertPositiveInteger('detection.symbolBinsPerOctave', config.symbolBinsPerOctave);
  const se = config.sampleEntropy;
  assertPositiveInteger('detection.sampleEntropy.dimension', se.dimension);
  assertPositive('detection.sampleEntropy.tolerance', se.tolerance);
  assertPositiveInteger('detection.sampleEntropy.minMatches', se.minMatches);
  assertRange('detection.sampleEntropy', se.regularBelow, se.humanAbove);
  assertRange('detection.complexity', config.complexity.regularBelow, config.complexity.humanAbove);
  assertUnit('detection.predictability.humanBelow', config.predictability.humanBelow);
  if (config.predictability.humanBelow >= 1) {
    throw new RangeError('detection.predictability.humanBelow must be < 1');
  }
  assertPositive('detection.predictability.samplesPerCell', config.predictability.samplesPerCell);
  const ph = config.phase;
  assertUnit('detection.phase.searchWidth', ph.searchWidth);
  if (ph.searchWidth >= 1) throw new RangeError('detection.phase.searchWidth must be < 1');
  assertPositiveInteger('detection.phase.steps', ph.steps);
  assertPositive('detection.phase.minCycles', ph.minCycles);
  assertRange('detection.phase', ph.significance, ph.fullSignificance);
  if (!config.quantization.moduliMs.every((m) => Number.isInteger(m) && m > 0)) {
    throw new RangeError('detection.quantization.moduliMs must contain positive integers');
  }
  const rnd = config.randomness;
  assertRange('detection.randomness (uniform)', rnd.uniformFitBelow, rnd.uniformNoFitAbove);
  assertRange('detection.randomness (exponential)', rnd.exponentialFitBelow, rnd.exponentialNoFitAbove);
  assertUnit('detection.randomness.exponentialMaxScore', rnd.exponentialMaxScore);
  assertRange('detection.randomness (memory)', rnd.memorylessBelow, rnd.memoryAbove);
  assertRange('detection.randomness (samples)', rnd.minSamples, rnd.fullSamples);
  const ss = config.sessions;
  assertPositiveInteger('detection.sessions.gapMs', ss.gapMs);
  assertPositiveInteger('detection.sessions.maxTracked', ss.maxTracked);
  assertPositiveInteger('detection.sessions.minSessions', ss.minSessions);
  if (ss.minSessions < 3 || ss.minSessions > ss.maxTracked) {
    throw new RangeError('detection.sessions.minSessions must be within [3, maxTracked]');
  }
  assertPositive('detection.sessions.maxSizeCv', ss.maxSizeCv);
  assertUnit('detection.sessions.humanPeriodTolerance', ss.humanPeriodTolerance);
  if (!ss.humanPeriodsMs.every((m) => Number.isFinite(m) && m > 0)) {
    throw new RangeError('detection.sessions.humanPeriodsMs must contain positive numbers');
  }
  assertPositiveInteger('detection.navigation.historySize', config.navigation.historySize);
  assertPositiveInteger('detection.navigation.minDistinctRoutes', config.navigation.minDistinctRoutes);
  assertUnit('detection.coordination.minPeriodicity', config.coordination.minPeriodicity);
  assertPositiveInteger(
    'detection.coordination.clientsForFullScore',
    config.coordination.clientsForFullScore,
  );
  if (config.coordination.clientsForFullScore < 2) {
    throw new RangeError('detection.coordination.clientsForFullScore must be >= 2');
  }
  const sq = config.sequence;
  assertPositiveInteger('detection.sequence.maxPeriod', sq.maxPeriod);
  if (sq.maxPeriod < 2) throw new RangeError('detection.sequence.maxPeriod must be >= 2');
  assertPositiveInteger('detection.sequence.minRepetitions', sq.minRepetitions);
  if (sq.minRepetitions < 2) throw new RangeError('detection.sequence.minRepetitions must be >= 2');
  assertUnit('detection.sequence.minExcess', sq.minExcess);
  if (sq.minExcess >= 1) throw new RangeError('detection.sequence.minExcess must be < 1');
  assertUnit('detection.sequence.minExcessTwoStep', sq.minExcessTwoStep);
  if (sq.minExcessTwoStep >= 1) {
    throw new RangeError('detection.sequence.minExcessTwoStep must be < 1');
  }
  assertUnit('detection.sequence.baseScore', sq.baseScore);
  assertPositive('detection.sequence.regularRhythmCv', sq.regularRhythmCv);
  assertPositive('detection.sequence.humanRhythmCv', sq.humanRhythmCv);
  assertRange('detection.sequence (rhythm CV)', sq.regularRhythmCv, sq.humanRhythmCv);
  assertUnit('detection.sequence.exactMatchRatio', sq.exactMatchRatio);
  if (sq.exactMatchRatio >= 1) throw new RangeError('detection.sequence.exactMatchRatio must be < 1');
  if (!Number.isFinite(sq.fullRepetitions) || sq.fullRepetitions <= 2 * sq.minRepetitions) {
    throw new RangeError('detection.sequence.fullRepetitions must be > 2 * minRepetitions');
  }
  const rf = config.routeFocus;
  assertPositiveInteger('detection.routeFocus.minRoutes', rf.minRoutes);
  assertUnit('detection.routeFocus.focusShare', rf.focusShare);
  if (rf.focusShare >= 1) throw new RangeError('detection.routeFocus.focusShare must be < 1');
  if (!rf.ignoreRoutes.every((route) => typeof route === 'string')) {
    throw new RangeError('detection.routeFocus.ignoreRoutes must contain strings');
  }
  assertPositiveInteger('detection.routeSwarm.minRequests', config.routeSwarm.minRequests);
  assertUnit('detection.routeSwarm.minFocusBound', config.routeSwarm.minFocusBound);
  assertPositiveInteger('detection.routeSwarm.clientsForFullScore', config.routeSwarm.clientsForFullScore);
  if (config.routeSwarm.clientsForFullScore < 2) {
    throw new RangeError('detection.routeSwarm.clientsForFullScore must be >= 2');
  }
  const mt = config.methods;
  const isMethodList = (list: unknown[]) =>
    list.every((method) => typeof method === 'string' && /^[A-Z-]{1,16}$/.test(method));
  if (!isMethodList(mt.standard) || !isMethodList(mt.passive)) {
    throw new RangeError('detection.methods lists must contain upper-case HTTP method names');
  }
  assertPositiveInteger('detection.methods.minMethodsPerPath', mt.minMethodsPerPath);
  if (mt.minMethodsPerPath < 2) throw new RangeError('detection.methods.minMethodsPerPath must be >= 2');
  assertPositiveInteger('detection.methods.pathsForFullScore', mt.pathsForFullScore);
  assertUnit('detection.methods.unusualBase', mt.unusualBase);
  if (mt.unusualBase <= 0 || mt.unusualBase >= 1) {
    throw new RangeError('detection.methods.unusualBase must be within (0, 1)');
  }
  const sc = config.scanning;
  if (!sc.notFoundStatuses.every((status) => Number.isInteger(status) && status >= 100 && status <= 599)) {
    throw new RangeError('detection.scanning.notFoundStatuses must contain HTTP status codes');
  }
  assertUnit('detection.scanning.humanRate', sc.humanRate);
  assertUnit('detection.scanning.scannerRate', sc.scannerRate);
  assertRange('detection.scanning (rates)', sc.humanRate, sc.scannerRate);
  assertPositive('detection.scanning.z', sc.z);
  if (!sc.probePatterns.every((pattern) => pattern instanceof RegExp)) {
    throw new RangeError('detection.scanning.probePatterns must contain regular expressions');
  }
  assertUnit('detection.scanning.probeBase', sc.probeBase);
  if (sc.probeBase <= 0 || sc.probeBase >= 1) {
    throw new RangeError('detection.scanning.probeBase must be within (0, 1)');
  }
  for (const [name, weight] of Object.entries(config.weights) as [keyof SignalScores, number][]) {
    assertUnit(`detection.weights.${name}`, weight);
  }
  return config;
}
