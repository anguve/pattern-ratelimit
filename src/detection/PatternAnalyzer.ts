import type { DetectionConfig, PatternAnalysis, PatternMetrics, SignalScores } from '../core/types';
import { clamp } from '../math/statistics';
import { extractFeatures, type AnalysisInput } from './features';
import { NoisyOrFusion } from './fusion/NoisyOrFusion';
import type { ScoreFusion } from './fusion/ScoreFusion';
import { createDefaultDetectors } from './signals';
import type { SignalDetector } from './signals/SignalDetector';

/**
 * Metrics of an analysis where no detector ran.
 *
 * @returns Neutral metrics.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function emptyMetrics(): PatternMetrics {
  return {
    meanIntervalMs: 0,
    coefficientOfVariation: 0,
    normalizedEntropy: 0,
    cycle: null,
    maxAutocorrelation: 0,
    autocorrelationLag: 0,
    activeHourRatio: 0,
    observedHours: 0,
    sampleEntropy: Number.POSITIVE_INFINITY,
    lempelZiv: 0,
    markovPredictability: 0,
    phaseLock: null,
    quantization: null,
    uniformFit: 0,
    exponentialFit: 0,
    burstiness: 0,
    memory: 0,
    sessionCount: 0,
    distinctRoutes: 0,
    fingerprint: null,
    coordinatedClients: 0,
    sequencePeriod: 0,
    sequenceMatchRatio: 0,
    sequenceRepetitions: 0,
    sequenceRhythmCv: null,
    sequenceFingerprint: null,
    sequenceClients: 0,
    topRouteShare: 0,
    focusedRoute: null,
    routeSwarmClients: 0,
    notFoundRatio: 0,
    notFoundLowerBound: 0,
    probeHits: 0,
    unusualMethods: 0,
    enumeratedPaths: 0,
    maxMethodsPerPath: 0,
  };
}

/**
 * Options for {@link PatternAnalyzer}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface PatternAnalyzerOptions {
  /** Detectors to run. Default: {@link createDefaultDetectors}. */
  detectors?: readonly SignalDetector[];
  /** Fusion strategy. Default: {@link NoisyOrFusion}. */
  fusion?: ScoreFusion;
}

/**
 * Runs every {@link SignalDetector} over the shared features and fuses the
 * results:
 *
 * `score = 1 − (1 − fusion(statistical) · (1 − e^(−n/n₀))) · (1 − fusion(immediate))`
 *
 * Statistical detectors need history and are scaled by the sample-size
 * confidence; immediate detectors (probes, scans, swarms) count from the first
 * request. It depends only on
 * abstractions (detectors and fusion), so both can be replaced or extended
 * without modifying this class.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class PatternAnalyzer {
  private readonly detectors: readonly SignalDetector[];
  private readonly fusion: ScoreFusion;

  /**
   * @param config - Detector configuration.
   * @param options - Detectors and fusion strategy.
   * @throws {Error} When two detectors share a name.
   */
  constructor(
    readonly config: DetectionConfig,
    options: PatternAnalyzerOptions = {},
  ) {
    this.detectors = [...(options.detectors ?? createDefaultDetectors())];
    this.fusion = options.fusion ?? new NoisyOrFusion();
    const names = new Set<string>();
    for (const detector of this.detectors) {
      if (names.has(detector.name)) throw new Error(`Duplicate signal detector name: ${detector.name}`);
      names.add(detector.name);
    }
  }

  /** Names of the registered signals, in evaluation order. */
  get signalNames(): string[] {
    return this.detectors.map((detector) => detector.name);
  }

  /**
   * Builds an analysis with every signal at zero (insufficient data).
   *
   * @param samples - Number of intervals available.
   * @returns A neutral analysis.
   */
  empty(samples = 0): PatternAnalysis {
    const signals = Object.fromEntries(this.signalNames.map((name) => [name, 0]));
    return {
      samples,
      score: 0,
      confidence: 0,
      signals: signals as SignalScores & Record<string, number>,
      metrics: emptyMetrics(),
    };
  }

  /**
   * Analyses a client's behaviour.
   *
   * @param input - Timestamps, active hours, sessions, routes and coordination count.
   * @returns The full analysis.
   */
  analyze(input: AnalysisInput): PatternAnalysis {
    const samples = Math.max(0, input.timestamps.length - 1);
    const enoughHistory = samples >= this.config.minSamples;
    if (!enoughHistory && !this.detectors.some((detector) => detector.immediate)) return this.empty(samples);

    const features = extractFeatures(input, this.config);
    const metrics = emptyMetrics();
    const signals: Record<string, number> = {};
    const groups = {
      statistical: { scores: [] as number[], weights: [] as number[] },
      immediate: { scores: [] as number[], weights: [] as number[] },
    };
    const configuredWeights = this.config.weights as unknown as Record<string, number | undefined>;

    for (const detector of this.detectors) {
      if (!detector.immediate && !enoughHistory) {
        signals[detector.name] = 0;
        continue;
      }
      const result = detector.evaluate(features, this.config);
      const score = clamp(result.score);
      const group = detector.immediate ? groups.immediate : groups.statistical;
      signals[detector.name] = score;
      group.scores.push(score);
      group.weights.push(configuredWeights[detector.name] ?? detector.weight ?? 1);
      if (result.metrics) Object.assign(metrics, result.metrics);
    }

    const confidence = enoughHistory ? 1 - Math.exp(-samples / this.config.confidenceScale) : 0;
    const statistical = enoughHistory
      ? this.fusion.combine(groups.statistical.scores, groups.statistical.weights) * confidence
      : 0;
    const immediate =
      groups.immediate.scores.length > 0
        ? this.fusion.combine(groups.immediate.scores, groups.immediate.weights)
        : 0;
    return {
      samples,
      score: clamp(1 - (1 - statistical) * (1 - immediate)),
      confidence,
      signals: signals as SignalScores & Record<string, number>,
      metrics,
    };
  }
}

/**
 * Functional shortcut: analyses timestamps with the default detectors.
 *
 * @param timestamps - Ascending request timestamps (epoch ms).
 * @param activeHours - Ascending distinct active epoch hours.
 * @param config - Detector configuration.
 * @param context - Optional sessions, routes and coordination count.
 * @returns The full analysis.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function analyzePattern(
  timestamps: readonly number[],
  activeHours: readonly number[],
  config: DetectionConfig,
  context: Omit<AnalysisInput, 'timestamps' | 'activeHours'> = {},
): PatternAnalysis {
  return new PatternAnalyzer(config).analyze({ ...context, timestamps, activeHours });
}
