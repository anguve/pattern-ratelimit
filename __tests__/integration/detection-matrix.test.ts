/**
 * Statistical acceptance test: false-positive rate on simulated humans and
 * detection rate per attack family, through the full BotGuard pipeline.
 */
import { BotGuard, type Decision } from '../../src';
import * as traffic from '../helpers/traffic';

const START = Date.UTC(2026, 0, 1) + 123;

async function finalDecision(timestamps: number[]): Promise<Decision> {
  const clock = { now: START };
  const guard = new BotGuard({ now: () => clock.now, rateLimit: { maxRequests: 10_000 } });
  let worst: Decision | undefined;
  const rank = { allow: 0, challenge: 1, block: 2 };
  for (const t of timestamps) {
    clock.now = t;
    const decision = await guard.check('198.51.100.7');
    if (!worst || rank[decision.action] > rank[worst.action]) worst = decision;
  }
  return worst!;
}

async function rate(generator: (rng: traffic.Rng) => number[], runs: number, action: 'challenge' | 'block') {
  let hits = 0;
  for (let seed = 1; seed <= runs; seed++) {
    const decision = await finalDecision(generator(traffic.mulberry32(seed * 7919)));
    if (decision.action === action || (action === 'challenge' && decision.action === 'block')) hits++;
  }
  return hits / runs;
}

describe('false positives (simulated humans)', () => {
  it.each([
    ['i.i.d. log-normal think time', (r: traffic.Rng) => traffic.humanTimestamps(START, 150, r)],
    ['narrow log-normal think time', (r: traffic.Rng) => traffic.humanTimestamps(START, 150, r, 8000, 0.6)],
    ['sessions with memory', (r: traffic.Rng) => traffic.sessionHumanTimestamps(START, 200, r)],
  ])('never challenges %s', async (_, generator) => {
    expect(await rate(generator, 25, 'challenge')).toBe(0);
  });
});

describe('detection rate per attack family', () => {
  it.each([
    ['fixed 5 s', () => traffic.patternTimestamps(START, 120, [5000]), 'block', 1],
    [
      '5 s ± 20% jitter',
      (r: traffic.Rng) => traffic.patternTimestamps(START, 120, [5000], r, 0.2),
      'block',
      1,
    ],
    [
      '5 s → 1 min → 2 min',
      (r: traffic.Rng) => traffic.patternTimestamps(START, 120, [5000, 60_000, 120_000], r, 0.05),
      'block',
      1,
    ],
    [
      'cron with 35% skipped beats',
      (r: traffic.Rng) => traffic.cronBotTimestamps(START, 120, r, 60_000, 0.35),
      'block',
      1,
    ],
    [
      'sleep(randint(1, 20)) seconds',
      (r: traffic.Rng) => traffic.integerSleepBotTimestamps(START, 120, r, 1, 20),
      'block',
      1,
    ],
    [
      'bursts of 10 every 2 h',
      (r: traffic.Rng) => traffic.burstBotTimestamps(START, 200, r, 7_200_000, 10),
      'block',
      1,
    ],
    [
      'random(2 s, 10 s)',
      (r: traffic.Rng) => traffic.uniformBotTimestamps(START, 150, r, 2000, 10_000),
      'challenge',
      0.9,
    ],
    [
      'exponential (Poisson) imitation',
      (r: traffic.Rng) => traffic.exponentialBotTimestamps(START, 150, r, 15_000),
      'challenge',
      0.6,
    ],
  ] as const)('%s → at least %s', async (_, generator, action, minimumRate) => {
    expect(await rate(generator, 10, action)).toBeGreaterThanOrEqual(minimumRate);
  });
});
