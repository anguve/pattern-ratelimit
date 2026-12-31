/**
 * Deterministic traffic generators for tests and the demo.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/** Pseudo-random generator returning values in `[0, 1)`. */
export type Rng = () => number;

/**
 * Mulberry32 — tiny seeded PRNG so every test run sees the same traffic.
 *
 * @param seed - 32-bit seed.
 * @returns A PRNG.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Standard normal sample (Box–Muller).
 *
 * @param rng - PRNG.
 * @returns A sample of N(0, 1).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function gaussian(rng: Rng): number {
  const u = Math.max(rng(), Number.EPSILON);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * Human-like timestamps: log-normal think time (median `medianMs`, spread `sigma`)
 * plus occasional long pauses.
 *
 * @param start - First timestamp.
 * @param count - Number of timestamps.
 * @param rng - PRNG.
 * @param medianMs - Median think time.
 * @param sigma - Log-normal sigma.
 * @returns Ascending timestamps.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function humanTimestamps(
  start: number,
  count: number,
  rng: Rng,
  medianMs = 15_000,
  sigma = 1.1,
): number[] {
  const out = [start];
  for (let i = 1; i < count; i++) {
    let delay = medianMs * Math.exp(sigma * gaussian(rng));
    if (rng() < 0.08) delay += 60_000 + rng() * 600_000;
    out.push(out[i - 1]! + Math.round(Math.max(300, delay)));
  }
  return out;
}

/**
 * Bot timestamps that cycle through `pattern` (ms), with optional jitter.
 *
 * @param start - First timestamp.
 * @param count - Number of timestamps.
 * @param pattern - Intervals to repeat, e.g. `[5000, 60000, 120000]`.
 * @param rng - PRNG.
 * @param jitterRatio - Uniform jitter as a fraction of each interval (e.g. `0.1` = ±10%).
 * @returns Ascending timestamps.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function patternTimestamps(
  start: number,
  count: number,
  pattern: readonly number[],
  rng: Rng = mulberry32(1),
  jitterRatio = 0,
): number[] {
  const out = [start];
  for (let i = 1; i < count; i++) {
    const base = pattern[(i - 1) % pattern.length]!;
    const jitter = (rng() * 2 - 1) * jitterRatio * base;
    out.push(out[i - 1]! + Math.round(base + jitter));
  }
  return out;
}

/**
 * Realistic human: sessions of geometric length (mean ~12 requests), think
 * time log-normal with a per-session median and AR(1) memory in log space,
 * and long breaks (30 min – 10 h) between sessions.
 *
 * @param start - First timestamp.
 * @param count - Number of timestamps.
 * @param rng - PRNG.
 * @returns Ascending timestamps.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function sessionHumanTimestamps(start: number, count: number, rng: Rng): number[] {
  const out = [start];
  let sessionMedian = 5000 + rng() * 25_000;
  let previous = 0;
  while (out.length < count) {
    if (rng() < 1 / 12) {
      out.push(out[out.length - 1]! + Math.round(1_800_000 + Math.exp(gaussian(rng)) * 5_400_000));
      sessionMedian = 5000 + rng() * 25_000;
      previous = 0;
      continue;
    }
    previous = 0.4 * previous + 0.9 * gaussian(rng);
    out.push(out[out.length - 1]! + Math.round(Math.max(250, sessionMedian * Math.exp(previous))));
  }
  return out;
}

/**
 * Bot waiting `random(minMs, maxMs)` between requests.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function uniformBotTimestamps(
  start: number,
  count: number,
  rng: Rng,
  minMs: number,
  maxMs: number,
): number[] {
  const out = [start];
  for (let i = 1; i < count; i++) out.push(out[i - 1]! + Math.round(minMs + rng() * (maxMs - minMs)));
  return out;
}

/**
 * Bot emulating a Poisson process: exponential delays plus a fixed overhead.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function exponentialBotTimestamps(start: number, count: number, rng: Rng, meanMs: number): number[] {
  const out = [start];
  for (let i = 1; i < count; i++) {
    out.push(out[i - 1]! + Math.round(200 - Math.log(1 - rng()) * meanMs));
  }
  return out;
}

/**
 * Bot doing `sleep(randint(minS, maxS))` seconds, plus network latency jitter.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function integerSleepBotTimestamps(
  start: number,
  count: number,
  rng: Rng,
  minS: number,
  maxS: number,
  latencyJitterMs = 30,
): number[] {
  const out = [start];
  let base = start;
  for (let i = 1; i < count; i++) {
    base += (minS + Math.floor(rng() * (maxS - minS + 1))) * 1000;
    out.push(base + Math.round(rng() * latencyJitterMs));
  }
  return out;
}

/**
 * Cron-like bot locked to a clock period that randomly skips beats.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function cronBotTimestamps(
  start: number,
  count: number,
  rng: Rng,
  periodMs: number,
  skipProbability: number,
  jitterMs = 40,
): number[] {
  const out: number[] = [];
  for (let beat = 0; out.length < count; beat++) {
    if (beat > 0 && rng() < skipProbability) continue;
    out.push(start + beat * periodMs + Math.round((rng() * 2 - 1) * jitterMs));
  }
  return out;
}

/**
 * Bot attacking in bursts: `burstSize` requests with random spacing, every `everyMs`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function burstBotTimestamps(
  start: number,
  count: number,
  rng: Rng,
  everyMs: number,
  burstSize: number,
): number[] {
  const out: number[] = [];
  for (let burst = 0; out.length < count; burst++) {
    let t = start + burst * everyMs + Math.round(rng() * 60_000);
    for (let i = 0; i < burstSize && out.length < count; i++) {
      out.push(t);
      t += Math.round(1000 + rng() * 4000);
    }
  }
  return out;
}
