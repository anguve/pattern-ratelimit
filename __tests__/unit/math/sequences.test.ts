import { canonicalRotation, detectSequenceCycle, phaseRhythmCv } from '../../../src';
import { mulberry32 } from '../../helpers/traffic';

const options = { maxPeriod: 12, minRepetitions: 4 };
const loop = (unit: string[], n: number) =>
  Array.from({ length: n }, (_, i) => unit[i % unit.length] as string);

describe('detectSequenceCycle', () => {
  it('finds a two-step loop A → B → A → B', () => {
    const cycle = detectSequenceCycle(loop(['A', 'B'], 40), options);
    expect(cycle).toMatchObject({ period: 2, matchRatio: 1, repetitions: 20, unit: ['A', 'B'] });
    expect(cycle?.chance).toBeCloseTo(0.5);
    expect(cycle?.excess).toBe(1);
  });

  it('prefers the shortest period among its multiples', () => {
    expect(detectSequenceCycle(loop(['A', 'B', 'C'], 60), options)?.period).toBe(3);
  });

  it('tolerates substitution noise and reports the majority unit', () => {
    const rng = mulberry32(3);
    const noisy = loop(['A', 'B', 'C', 'D'], 80).map((token) => (rng() < 0.1 ? 'Z' : token));
    const cycle = detectSequenceCycle(noisy, options);
    expect(cycle?.period).toBe(4);
    expect(cycle?.unit).toEqual(['A', 'B', 'C', 'D']);
    expect(cycle?.excess).toBeGreaterThan(0.6);
  });

  it('gives a near-zero excess for random routes', () => {
    const rng = mulberry32(5);
    const random = Array.from({ length: 120 }, () => String(Math.floor(rng() * 10)));
    expect(detectSequenceCycle(random, options)?.excess ?? 0).toBeLessThan(0.15);
  });

  it('ignores single-route fixation and short sequences', () => {
    expect(detectSequenceCycle(loop(['A'], 40), options)).toBeNull();
    expect(detectSequenceCycle(loop(['A', 'B'], 7), options)).toBeNull();
    expect(detectSequenceCycle(loop(['A', 'B'], 7), { maxPeriod: 12, minRepetitions: 0 })?.period).toBe(2);
  });
});

describe('phaseRhythmCv', () => {
  it('is ~0 when the same wait precedes each step', () => {
    const deltas = [Number.NaN, ...loop(['2000', '30000'], 39).map(Number)];
    expect(phaseRhythmCv(deltas, 2)).toBeCloseTo(0);
  });

  it('is large for human-like waits and Infinity when unmeasurable', () => {
    const rng = mulberry32(1);
    const deltas = Array.from({ length: 60 }, () => 1000 * Math.exp(2 * (rng() - 0.5) * 2));
    expect(phaseRhythmCv(deltas, 2)).toBeGreaterThan(0.5);
    expect(phaseRhythmCv([1, 2, 3, 4], 2)).toBe(Infinity);
  });
});

describe('canonicalRotation', () => {
  it('is invariant to the starting step', () => {
    expect(canonicalRotation(['B', 'C', 'A'])).toBe('A>B>C');
    expect(canonicalRotation(['C', 'A', 'B'])).toBe(canonicalRotation(['A', 'B', 'C']));
    expect(canonicalRotation(['A', 'C', 'B'])).not.toBe(canonicalRotation(['A', 'B', 'C']));
  });
});
