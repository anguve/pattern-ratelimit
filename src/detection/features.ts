import type { CycleMatch, DetectionConfig, SessionRecord } from '../core/types';
import { symbolize } from '../math/complexity';
import { detectCycle } from '../math/patterns';
import { intervals } from '../math/statistics';
import { cycleFingerprint } from './coordination/fingerprint';
import { ignoredPaths, measureMethods, pathTokens, type MethodStats } from './reconnaissance/methods';
import {
  measureNotFound,
  measureRouteFocus,
  type NotFoundStats,
  type RouteFocus,
} from './reconnaissance/routes';
import { analyzeSessions, type SessionAnalysis } from './sessions/sessions';
import { ascending } from './signals/scales';

/**
 * Raw behavioural data of one client.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface AnalysisInput {
  /** Ascending request timestamps (epoch ms). */
  timestamps: readonly number[];
  /** Ascending distinct active epoch hours. */
  activeHours: readonly number[];
  /** Long-horizon sessions. */
  sessions?: readonly SessionRecord[];
  /** Hashed routes of the latest requests. */
  routes?: readonly string[];
  /** Distinct clients sharing this client's fingerprint (from a registry). */
  coordinatedClients?: number;
  /** Latest responses as `"<routeHash>:<status>"`. */
  responses?: readonly string[];
  /** Vulnerability-probe requests seen. */
  probeHits?: number;
  /** Latest requests as `"<pathHash>:<METHOD>"`, aligned with `routes`. */
  methods?: readonly string[];
  /** Distinct clients fixated on the same route as this one (from a registry). */
  routeSwarmClients?: number;
  /** Distinct clients repeating the same request sequence (from a registry). */
  sequenceClients?: number;
}

/**
 * Derived data shared by every detector, computed once per analysis so
 * detectors stay cheap and independent (Single Responsibility).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface FeatureSet {
  timestamps: readonly number[];
  activeHours: readonly number[];
  routes: readonly string[];
  /**
   * Path-only tokens (method removed) aligned with `routes`, so changing the
   * method does not make a request look different. Equals `routes` when no
   * method history is available.
   */
  paths: readonly string[];
  /** HTTP method usage. */
  methods: MethodStats;
  coordinatedClients: number;
  routeSwarmClients: number;
  sequenceClients: number;
  probeHits: number;
  /** Concentration of the client's traffic on one path (method-agnostic when possible). */
  routeFocus: RouteFocus;
  /** Not-found statistics on distinct routes. */
  notFound: NotFoundStats;
  /** Inter-arrival intervals `Δᵢ` (ms). */
  deltas: number[];
  /** `ln Δᵢ` — makes tolerances relative. */
  logDeltas: number[];
  /** Log-quantised symbols of `Δᵢ` for complexity tests. */
  symbols: number[];
  /** Number of intervals. */
  samples: number;
  /** Best repeating cycle, if any. */
  cycle: CycleMatch | null;
  /** Rescaled cycle match ratio in `[0, 1]`. */
  cycleStrength: number;
  /** Phase-independent fingerprint of a strong cycle. */
  fingerprint: string | null;
  /** Session cadence and size analysis. */
  sessions: SessionAnalysis;
}

/**
 * Builds the shared {@link FeatureSet}.
 *
 * @param input - Raw behavioural data.
 * @param config - Detector configuration.
 * @returns The features.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function extractFeatures(input: AnalysisInput, config: DetectionConfig): FeatureSet {
  const deltas = intervals(input.timestamps);
  const routes = input.routes ?? [];
  const methodAware =
    input.methods !== undefined && input.methods.length === routes.length && routes.length > 0;
  const paths = methodAware ? pathTokens(input.methods ?? []) : routes;
  const cycle = detectCycle(deltas, config.cycle);
  const cycleStrength = cycle ? ascending(cycle.matchRatio, config.cycle.minMatchRatio) : 0;
  return {
    timestamps: input.timestamps,
    activeHours: input.activeHours,
    routes,
    paths,
    methods: measureMethods(input.methods ?? [], config),
    coordinatedClients: input.coordinatedClients ?? 1,
    routeSwarmClients: input.routeSwarmClients ?? 1,
    sequenceClients: input.sequenceClients ?? 1,
    probeHits: input.probeHits ?? 0,
    routeFocus: methodAware
      ? measureRouteFocus(paths, config, ignoredPaths(config))
      : measureRouteFocus(routes, config),
    notFound: measureNotFound(input.responses ?? [], config),
    deltas,
    logDeltas: deltas.map((delta) => Math.log(Math.max(delta, 1))),
    symbols: symbolize(deltas, config.symbolBinsPerOctave),
    samples: deltas.length,
    cycle,
    cycleStrength,
    fingerprint:
      cycle && cycleStrength >= config.coordination.minPeriodicity ? cycleFingerprint(cycle) : null,
    sessions: analyzeSessions(input.sessions ?? [], config),
  };
}
