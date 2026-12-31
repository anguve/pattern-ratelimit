import type { ClientState, DetectionConfig } from '../core/types';
import { parseRoute } from '../detection/reconnaissance/methods';
import { PatternProbeClassifier, type RouteClassifier } from '../detection/reconnaissance/probes';
import { updateSessions } from '../detection/sessions/sessions';
import { hashRoute } from '../shared/hash';

const HOUR_MS = 3_600_000;

/**
 * Appends one request to a client's behavioural history (timestamps, active
 * hours, sessions and hashed routes), keeping every collection sorted and
 * bounded so memory per client stays constant.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class HistoryRecorder {
  private readonly classifier: RouteClassifier;

  /**
   * Creates a recorder.
   *
   * @param config - Detector configuration (history sizes, probe patterns).
   * @param classifier - Probe classifier. Default: patterns from `config.scanning.probePatterns`.
   */
  constructor(
    private readonly config: DetectionConfig,
    classifier?: RouteClassifier,
  ) {
    this.classifier = classifier ?? new PatternProbeClassifier(config.scanning.probePatterns);
  }

  /**
   * Records a request.
   *
   * @param state - Client state (mutated).
   * @param now - Request time (epoch ms).
   * @param route - Optional route, e.g. `"GET /login"`.
   */
  record(state: ClientState, now: number, route?: string): void {
    this.recordTimestamp(state.timestamps, now);
    this.recordHour(state.activeHours, now);
    const sessions = (state.sessions ??= []);
    updateSessions(sessions, now, this.config.sessions.gapMs, this.config.sessions.maxTracked);
    if (route !== undefined) {
      this.recordRoute((state.routes ??= []), route);
      const { method, path } = parseRoute(route);
      this.bounded((state.methods ??= []), `${hashRoute(path)}:${method}`);
      if (this.classifier.isProbe(route)) state.probeHits = (state.probeHits ?? 0) + 1;
    }
  }

  /**
   * Records the status the application answered for a route.
   *
   * @param state - Client state (mutated).
   * @param route - Route of the request.
   * @param status - HTTP status code.
   */
  recordResponse(state: ClientState, route: string, status: number): void {
    const responses = (state.responses ??= []);
    responses.push(`${hashRoute(route)}:${Math.trunc(status)}`);
    if (responses.length > this.config.navigation.historySize) {
      responses.splice(0, responses.length - this.config.navigation.historySize);
    }
  }

  private recordTimestamp(timestamps: number[], now: number): void {
    const last = timestamps[timestamps.length - 1];
    if (last === undefined || now >= last) {
      timestamps.push(now);
    } else {
      // Clock skew between instances: insert in order.
      timestamps.splice(
        timestamps.findIndex((t) => t > now),
        0,
        now,
      );
    }
    if (timestamps.length > this.config.historySize) {
      timestamps.splice(0, timestamps.length - this.config.historySize);
    }
  }

  private recordHour(activeHours: number[], now: number): void {
    const hour = Math.floor(now / HOUR_MS);
    if (!activeHours.includes(hour)) {
      activeHours.push(hour);
      activeHours.sort((a, b) => a - b);
    }
    const oldestAllowed = hour - this.config.continuity.maxTrackedHours + 1;
    while (activeHours.length > 0 && (activeHours[0] ?? 0) < oldestAllowed) activeHours.shift();
  }

  private recordRoute(routes: string[], route: string): void {
    this.bounded(routes, hashRoute(route));
  }

  /** Appends to a history capped at `navigation.historySize`. */
  private bounded(history: string[], entry: string): void {
    history.push(entry);
    if (history.length > this.config.navigation.historySize) {
      history.splice(0, history.length - this.config.navigation.historySize);
    }
  }
}
