import { scanPhaseLocking, significanceScore, type PhaseLockResult } from '../../math/circular';
import { clamp, coefficientOfVariation, intervals, mean, median } from '../../math/statistics';
import type { DetectionConfig, SessionRecord } from '../../core/types';

/**
 * Long-horizon session tracking. Some bots hide inside short bursts ("attack
 * for a minute every two hours"). The per-request history cannot see that,
 * so bursts are folded into sessions (requests separated by less than
 * `gapMs`) and their cadence and size are analysed separately.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/**
 * Registers a request into the session list (mutates `sessions`).
 *
 * @param sessions - Ascending session records.
 * @param now - Request time (ms).
 * @param gapMs - Inactivity that closes a session.
 * @param maxTracked - Max sessions retained.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function updateSessions(
  sessions: SessionRecord[],
  now: number,
  gapMs: number,
  maxTracked: number,
): void {
  const last = sessions[sessions.length - 1];
  if (last && now - last.end <= gapMs && now >= last.start) {
    last.end = Math.max(last.end, now);
    last.count += 1;
  } else {
    sessions.push({ start: now, end: now, count: 1 });
  }
  if (sessions.length > maxTracked) sessions.splice(0, sessions.length - maxTracked);
}

/**
 * Result of {@link analyzeSessions}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface SessionAnalysis {
  sessionCount: number;
  /** Score for a regular session cadence (bursts every N hours). */
  cadence: number;
  /** Score for sessions of (almost) identical size. */
  uniformity: number;
  /** CV of the gaps between session starts. */
  gapCv: number;
  /** CV of the request count of closed sessions. */
  sizeCv: number;
  /** Phase locking of session starts. */
  phaseLock: PhaseLockResult | null;
  /** Whether the cadence matches a human rhythm (daily/weekly) and was ignored. */
  humanRhythm: boolean;
}

/**
 * Analyses session cadence and size.
 *
 * - **cadence** = `max(1 − CV_gaps / 0.3, phase-locking score)` of session
 *   starts, ignored when the period is close to a human rhythm (24 h, 7 d).
 * - **uniformity** = `1 − CV_sizes / maxSizeCv` for sessions with ≥ 3 requests
 *   on average (a burst of exactly N requests every time).
 *
 * @param sessions - Ascending session records.
 * @param config - Detector configuration.
 * @returns Session signals.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function analyzeSessions(
  sessions: readonly SessionRecord[],
  config: DetectionConfig,
): SessionAnalysis {
  const options = config.sessions;
  const empty: SessionAnalysis = {
    sessionCount: sessions.length,
    cadence: 0,
    uniformity: 0,
    gapCv: 0,
    sizeCv: 0,
    phaseLock: null,
    humanRhythm: false,
  };
  if (sessions.length < options.minSessions) return empty;

  const starts = sessions.map((session) => session.start);
  const gaps = intervals(starts);
  const gapCv = coefficientOfVariation(gaps);
  const period = median(gaps);
  const humanRhythm = options.humanPeriodsMs.some(
    (human) => Math.abs(period - human) <= options.humanPeriodTolerance * human,
  );
  const phaseLock = scanPhaseLocking(starts, [period], config.phase);
  const phaseScore = phaseLock
    ? significanceScore(phaseLock.adjustedPValue, config.phase.significance, config.phase.fullSignificance)
    : 0;
  const cadence = humanRhythm ? 0 : Math.max(clamp(1 - gapCv / 0.3), phaseScore);

  const closed = sessions.slice(0, -1).map((session) => session.count);
  const sizeCv = coefficientOfVariation(closed);
  const uniformity =
    closed.length >= options.minSessions - 1 && mean(closed) >= 3 ? clamp(1 - sizeCv / options.maxSizeCv) : 0;

  return { sessionCount: sessions.length, cadence, uniformity, gapCv, sizeCv, phaseLock, humanRhythm };
}
