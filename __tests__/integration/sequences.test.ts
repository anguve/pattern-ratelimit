import {
  BotGuard,
  extractFeatures,
  hashRoute,
  MemoryFingerprintRegistry,
  resolveDetectionConfig,
  SequenceSignal,
  type Decision,
} from '../../src';
import { humanTimestamps, mulberry32, patternTimestamps } from '../helpers/traffic';

const START = Date.UTC(2026, 0, 6) + 321;
const config = resolveDetectionConfig();
const rank = { allow: 0, challenge: 1, block: 2 };

async function replay(
  timestamps: number[],
  routeAt: (i: number) => string,
  ip = '203.0.113.50',
  guard?: BotGuard,
  clock = { now: START },
) {
  const g = guard ?? new BotGuard({ now: () => clock.now });
  let worst: Decision | undefined;
  for (const [i, t] of timestamps.entries()) {
    clock.now = t;
    const decision = await g.check(ip, { route: routeAt(i) });
    if (!worst || rank[decision.action] > rank[worst.action]) worst = decision;
  }
  return worst as Decision;
}

describe('repeated request sequences', () => {
  it('challenges A → B → A → B with human-like waits', async () => {
    const worst = await replay(humanTimestamps(START, 60, mulberry32(1)), (i) =>
      i % 2 ? 'POST /b' : 'GET /a',
    );
    expect(worst.action).toBe('challenge');
    expect(worst.analysis?.metrics.sequencePeriod).toBe(2);
  });

  it('blocks A → B when the same wait precedes each step (2 s, then 30 s)', async () => {
    const worst = await replay(patternTimestamps(START, 60, [2000, 30_000], mulberry32(2), 0.1), (i) =>
      i % 2 ? 'POST /b' : 'GET /a',
    );
    expect(worst.action).toBe('block');
    expect(worst.analysis?.metrics.sequenceRhythmCv).toBeLessThan(0.15);
  });

  it('blocks a 3-step loop repeated many times, even with human waits', async () => {
    const worst = await replay(
      humanTimestamps(START, 60, mulberry32(3)),
      (i) => ['GET /login', 'POST /login', 'GET /account'][i % 3] as string,
    );
    expect(worst.action).toBe('block');
    expect(worst.reason).toBe('bot-pattern');
  });

  it('flags the same sequence on several IPs as a coordinated attack, whatever step each starts at', async () => {
    const clock = { now: START };
    const guard = new BotGuard({
      now: () => clock.now,
      fingerprints: new MemoryFingerprintRegistry({ windowMs: 86_400_000 }),
    });
    const unit = ['GET /a', 'POST /b'];
    const events = Array.from({ length: 4 }, (_, n) =>
      humanTimestamps(START + n * 999, 30, mulberry32(40 + n)).map((t, i) => ({
        ip: `198.51.100.${n + 1}`,
        t,
        route: unit[(i + n) % 2] as string,
      })),
    )
      .flat()
      .sort((a, b) => a.t - b.t);
    const reasons = new Set<string>();
    let maxClients = 0;
    for (const { ip, t, route } of events) {
      clock.now = t;
      const decision = await guard.check(ip, { route });
      reasons.add(decision.reason);
      maxClients = Math.max(maxClients, decision.analysis?.metrics.sequenceClients ?? 0);
    }
    expect(maxClients).toBe(4);
    expect(reasons.has('coordinated-attack')).toBe(true);
  });

  it('allows people browsing at random', async () => {
    const rng = mulberry32(7);
    const routes = ['GET /', 'GET /products', 'GET /products/:id', 'GET /cart', 'GET /help', 'GET /blog'];
    const worst = await replay(
      humanTimestamps(START, 120, rng),
      () => routes[Math.floor(rng() * routes.length)] as string,
    );
    expect(worst.action).toBe('allow');
  });
});

describe('SequenceSignal', () => {
  const detector = new SequenceSignal();

  it('scores 0 without a cycle', () => {
    const features = extractFeatures({ timestamps: [1, 2, 3], activeHours: [0], routes: [] }, config);
    expect(detector.evaluate(features, config)).toMatchObject({ score: 0, metrics: { sequencePeriod: 0 } });
  });

  it('handles routes longer than the timestamp history (unmeasurable rhythm)', () => {
    const routes = Array.from({ length: 20 }, (_, i) => hashRoute(i % 2 ? 'B' : 'A'));
    const features = extractFeatures({ timestamps: [1], activeHours: [0], routes }, config);
    const result = detector.evaluate(features, config);
    expect(result.metrics?.['sequenceRhythmCv']).toBeNull();
    expect(result.score).toBeCloseTo(config.sequence.baseScore);
  });

  it('uses shared clients as extra evidence', () => {
    const routes = Array.from({ length: 20 }, (_, i) => hashRoute(i % 2 ? 'B' : 'A'));
    const base = { timestamps: [1], activeHours: [0], routes };
    const alone = detector.evaluate(extractFeatures(base, config), config).score;
    const shared = detector.evaluate(extractFeatures({ ...base, sequenceClients: 3 }, config), config);
    expect(shared.score).toBeCloseTo(1);
    expect(alone).toBeLessThan(shared.score);
    expect(shared.metrics?.['sequenceFingerprint']).toEqual(expect.any(String));
  });
});
