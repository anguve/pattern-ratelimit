import {
  lempelZivComplexity,
  markovPredictability,
  millerMadowEntropy,
  normalizedLempelZiv,
  sampleEntropy,
  symbolize,
} from '../../../src/math/complexity';
import { mulberry32 } from '../../helpers/traffic';

const random = (n: number, k: number, seed = 1) => {
  const rng = mulberry32(seed);
  return Array.from({ length: n }, () => Math.floor(rng() * k));
};

describe('symbolize', () => {
  it('quantises intervals logarithmically', () => {
    expect(symbolize([1024, 1100, 4096], 1)).toEqual([10, 10, 12]);
  });
});

describe('lempelZivComplexity', () => {
  it('matches the reference value of Kaspar & Schuster', () => {
    expect(lempelZivComplexity('0001101001000101'.split(''))).toBe(6);
  });

  it('handles trivial sequences', () => {
    expect(lempelZivComplexity([])).toBe(0);
    expect(lempelZivComplexity([1])).toBe(1);
    expect(lempelZivComplexity([1, 1, 1, 1, 1, 1])).toBe(2);
  });
});

describe('normalizedLempelZiv', () => {
  it('is near 1 for i.i.d. sequences and low for periodic ones', () => {
    expect(normalizedLempelZiv(random(200, 6))).toBeGreaterThan(0.8);
    const periodic = Array.from({ length: 200 }, (_, i) => [1, 5, 2, 9, 3][i % 5]!);
    expect(normalizedLempelZiv(periodic)).toBeLessThan(0.3);
  });

  it('is 0 for constant or tiny sequences', () => {
    expect(normalizedLempelZiv([4, 4, 4, 4])).toBe(0);
    expect(normalizedLempelZiv([4])).toBe(0);
  });
});

describe('millerMadowEntropy', () => {
  it('adds the bias correction', () => {
    expect(millerMadowEntropy([])).toBe(0);
    expect(millerMadowEntropy([5])).toBe(0);
    expect(millerMadowEntropy([1, 1])).toBeCloseTo(1 + 1 / (4 * Math.LN2));
  });
});

describe('markovPredictability', () => {
  it('is 1 for deterministic sequences', () => {
    const cycle = Array.from({ length: 60 }, (_, i) => [1, 2, 3][i % 3]!);
    expect(markovPredictability(cycle)).toBeCloseTo(1, 1);
    expect(markovPredictability([7, 7, 7, 7])).toBe(1);
  });

  it('is low for random sequences', () => {
    expect(markovPredictability(random(400, 3))).toBeLessThan(0.1);
  });

  it('returns 0 when there is too little data for the transition matrix', () => {
    expect(markovPredictability([1, 2])).toBe(0);
    expect(markovPredictability(random(20, 8))).toBe(0);
  });
});

describe('sampleEntropy', () => {
  it('is 0 for a constant series and high for noise', () => {
    expect(sampleEntropy(new Array(30).fill(1), 2, 0.1)).toBe(0);
    const rng = mulberry32(2);
    const noise = Array.from({ length: 120 }, () => rng() * 10);
    expect(sampleEntropy(noise, 2, 0.15)).toBeGreaterThan(1.5);
  });

  it('is undefined (Infinity) without matches or data', () => {
    expect(sampleEntropy([1, 2, 3], 2, 0.1)).toBe(Number.POSITIVE_INFINITY);
    expect(sampleEntropy([1, 10, 100, 1000, 10_000], 2, 0.1)).toBe(Number.POSITIVE_INFINITY);
  });
});
