import { resolveDetectionConfig } from '../../../src';
import { analyzeSessions, updateSessions } from '../../../src/detection/sessions/sessions';
import type { SessionRecord } from '../../../src';

const config = resolveDetectionConfig();
const HOUR = 3_600_000;

function sessionsOf(timestamps: number[]): SessionRecord[] {
  const sessions: SessionRecord[] = [];
  for (const t of timestamps) updateSessions(sessions, t, config.sessions.gapMs, config.sessions.maxTracked);
  return sessions;
}

describe('updateSessions', () => {
  it('merges close requests, opens new sessions and trims', () => {
    const sessions: SessionRecord[] = [];
    updateSessions(sessions, 0, 1000, 2);
    updateSessions(sessions, 500, 1000, 2);
    expect(sessions).toEqual([{ start: 0, end: 500, count: 2 }]);
    updateSessions(sessions, 5000, 1000, 2);
    updateSessions(sessions, 9000, 1000, 2);
    expect(sessions.map((s) => s.start)).toEqual([5000, 9000]);
    updateSessions(sessions, 8000, 1000, 2); // out-of-order request before the open session
    expect(sessions).toHaveLength(2);
  });
});

describe('analyzeSessions', () => {
  it('needs enough sessions', () => {
    expect(analyzeSessions(sessionsOf([0, HOUR]), config).cadence).toBe(0);
  });

  it('flags bursts of identical size on a 2-hour cadence', () => {
    const ts: number[] = [];
    for (let b = 0; b < 10; b++) for (let i = 0; i < 5; i++) ts.push(b * 2 * HOUR + i * 3000);
    const result = analyzeSessions(sessionsOf(ts), config);
    expect(result.cadence).toBe(1);
    expect(result.uniformity).toBe(1);
    expect(result.humanRhythm).toBe(false);
  });

  it('ignores daily rhythms and single-request sessions', () => {
    const ts = Array.from({ length: 10 }, (_, d) => d * 24 * HOUR);
    const result = analyzeSessions(sessionsOf(ts), config);
    expect(result.humanRhythm).toBe(true);
    expect(result.cadence).toBe(0);
    expect(result.uniformity).toBe(0);
  });
});
