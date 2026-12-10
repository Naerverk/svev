import { describe, expect, it } from 'vitest';
import {
  expectedAmplitude,
  expectedLevels,
  expectedRelDb,
  harmonicFreqs,
  HARMONIC_REFS,
  isHarmonicRef,
  peakNear,
  refineFundamental,
} from './harmonics';

describe('harmonicFreqs', () => {
  it('n·f opp til 20 kHz', () => {
    const h = harmonicFreqs(3520, 48000);
    expect(h.map((x) => x.n)).toEqual([1, 2, 3, 4, 5]);
    expect(h.map((x) => x.freq)).toEqual([3520, 7040, 10560, 14080, 17600]);
    expect(harmonicFreqs(1000, 48000).length).toBe(20);
  });
  it('aldri over Nyquist', () => {
    const h = harmonicFreqs(3000, 16000);
    expect(h.map((x) => x.freq)).toEqual([3000, 6000]);
    expect(harmonicFreqs(4000, 8000).map((x) => x.n)).toEqual([1]);
    expect(harmonicFreqs(5000, 8000)).toEqual([]);
  });
  it('ugyldig grunntone og maks antall', () => {
    expect(harmonicFreqs(0, 48000)).toEqual([]);
    expect(harmonicFreqs(NaN, 48000)).toEqual([]);
    expect(harmonicFreqs(-5, 48000)).toEqual([]);
    expect(harmonicFreqs(20, 48000, 20000, 30).length).toBe(30);
  });
});

describe('forventede nivåer', () => {
  it('firkant 1/n odde, sagtann 1/n, trekant 1/n² odde', () => {
    expect([1, 2, 3, 4, 5].map((n) => expectedAmplitude('firkant', n))).toEqual([1, 0, 1 / 3, 0, 1 / 5]);
    expect([1, 2, 3, 4].map((n) => expectedAmplitude('sagtann', n))).toEqual([1, 1 / 2, 1 / 3, 1 / 4]);
    expect([1, 2, 3, 5].map((n) => expectedAmplitude('trekant', n))).toEqual([1, 0, 1 / 9, 1 / 25]);
    expect(expectedAmplitude('ingen', 1)).toBe(0);
    expect(expectedAmplitude('firkant', 0)).toBe(0);
    expect(expectedAmplitude('firkant', 2.5)).toBe(0);
  });
  it('dB relativt til grunntonen', () => {
    expect(expectedRelDb('firkant', 1)).toBe(0);
    expect(expectedRelDb('firkant', 3)!).toBeCloseTo(-9.542, 3);
    expect(expectedRelDb('firkant', 2)).toBeNull();
    expect(expectedRelDb('sagtann', 2)!).toBeCloseTo(-6.021, 3);
    expect(expectedRelDb('trekant', 3)!).toBeCloseTo(-19.085, 3);
    expect(expectedRelDb('ingen', 3)).toBeNull();
  });
  it('expectedLevels fra målt grunntone-topp', () => {
    const lv = expectedLevels('firkant', harmonicFreqs(3520, 48000), -10);
    expect(lv.map((x) => x.n)).toEqual([1, 3, 5]);
    expect(lv[0].db).toBe(-10);
    expect(lv[1].db).toBeCloseTo(-19.542, 3);
    expect(lv[1].freq).toBe(10560);
    expect(expectedLevels('ingen', harmonicFreqs(440, 48000), -10)).toEqual([]);
    expect(expectedLevels('sagtann', harmonicFreqs(440, 48000), -Infinity)).toEqual([]);
  });
  it('referansevalg', () => {
    expect(HARMONIC_REFS.map((r) => r.value)).toEqual(['ingen', 'firkant', 'sagtann', 'trekant']);
    expect(isHarmonicRef('firkant')).toBe(true);
    expect(isHarmonicRef('sinus')).toBe(false);
  });
});

describe('peakNear', () => {
  it('finner toppen nær f', () => {
    const db = new Float32Array(100).fill(-100);
    db[44] = -6; // 44 · 10 Hz = 440 Hz
    db[60] = 0;
    expect(peakNear(db, 10, 440)).toBe(-6);
    expect(peakNear(db, 10, 445)).toBe(-6);
    expect(peakNear(db, 10, 300)).toBe(-100);
    expect(peakNear(db, 10, 5000)).toBeNull();
    expect(peakNear(db, 0, 440)).toBeNull();
  });
});

describe('refineFundamental', () => {
  const spectrum = (peaks: Record<number, number>, binHz = 10, n = 2401) => {
    const db = new Float32Array(n).fill(-120);
    for (const [f, v] of Object.entries(peaks)) db[Math.round(Number(f) / binHz)] = v;
    return db;
  };
  it('beholder riktig grunntone', () => {
    expect(refineFundamental(spectrum({ 440: -6, 1320: -16 }), 10, 440, 48000)).toBe(440);
  });
  it('dobler ved oktavfeil (ingen topp ved f og 3f, men ved 2f)', () => {
    // naiv firkant 3 520 Hz målt som 1 760 Hz; aliaser ved 2 240 og 4 800 Hz
    expect(refineFundamental(spectrum({ 3520: -6, 2240: -28, 4800: -29, 10560: -16 }), 10, 1760, 48000)).toBe(3520);
  });
  it('manglende grunntone beholdes (topp ved 3f)', () => {
    expect(refineFundamental(spectrum({ 440: -6, 660: -6, 880: -6, 1100: -6 }), 10, 220, 48000)).toBe(220);
  });
  it('ugyldige verdier', () => {
    expect(refineFundamental(spectrum({}), 10, 440, 48000)).toBe(440);
    expect(refineFundamental(spectrum({ 440: 0 }), 0, 440, 48000)).toBe(440);
  });
});
