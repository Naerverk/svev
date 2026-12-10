import { describe, expect, it } from 'vitest';
import {
  Biquad,
  biquadCoeffs,
  clampFilterFreq,
  FilterChain,
  magnitudeDb,
  type FilterSettings,
  type FilterSlope,
} from './filter';

const SR = 48000;

function settings(p: Partial<{ lp: number | null; hp: number | null; slope: FilterSlope }>): FilterSettings {
  return {
    lp: { on: p.lp != null, freq: p.lp ?? 2000 },
    hp: { on: p.hp != null, freq: p.hp ?? 100 },
    slope: p.slope ?? 12,
  };
}

function sine(f: number, n: number, sr = SR): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * f * i) / sr);
  return out;
}

/** Målt forsterkning (dB) for en sinus gjennom kjeden (etter innsvinging). */
function measuredGainDb(chain: FilterChain, f: number, sr = SR): number {
  const n = Math.round(sr * 0.5);
  const y = chain.process(sine(f, n, sr), sr);
  let peak = 0;
  for (let i = Math.floor(n / 2); i < n; i++) peak = Math.max(peak, Math.abs(y[i]));
  return 20 * Math.log10(peak);
}

describe('magnitudeDb (analytisk)', () => {
  for (const slope of [12, 24] as const) {
    it(`LP ${slope} dB/okt: −3 dB ved knekk, ${slope}/${2 * slope} dB demping 1/2 oktaver over`, () => {
      const s = settings({ lp: 1000, slope });
      expect(magnitudeDb(s, 1000, SR)).toBeCloseTo(-3.01, 1);
      expect(magnitudeDb(s, 20, SR)).toBeCloseTo(0, 2);
      // asymptotisk helning: fra 1 til 2 oktaver over knekk faller den slope dB
      const d1 = magnitudeDb(s, 2000, SR);
      const d2 = magnitudeDb(s, 4000, SR);
      expect(Math.abs(d1 - d2 - slope)).toBeLessThan(1);
      // Butterworth: |H(2fc)| = −10·log10(1 + 2^(2n))
      const order = slope / 6;
      expect(d1).toBeCloseTo(-10 * Math.log10(1 + 2 ** (2 * order)), 0);
    });
    it(`HP ${slope} dB/okt: −3 dB ved knekk, ${slope} dB per oktav under`, () => {
      const s = settings({ hp: 1000, slope });
      expect(magnitudeDb(s, 1000, SR)).toBeCloseTo(-3.01, 1);
      expect(magnitudeDb(s, 15000, SR)).toBeCloseTo(0, 1);
      const d1 = magnitudeDb(s, 500, SR);
      const d2 = magnitudeDb(s, 250, SR);
      expect(Math.abs(d1 - d2 - slope)).toBeLessThan(1);
    });
  }
  it('av = 0 dB, HP og LP summeres', () => {
    expect(magnitudeDb(settings({}), 1234, SR)).toBe(0);
    const both = magnitudeDb(settings({ lp: 2000, hp: 2000 }), 2000, SR);
    expect(both).toBeCloseTo(-6.02, 1);
  });
});

describe('FilterChain (målt)', () => {
  for (const slope of [12, 24] as const) {
    it(`LP ${slope}: målt −3 dB ved knekk og ≈ ${slope} dB/okt`, () => {
      const g = (f: number) => measuredGainDb(new FilterChain(settings({ lp: 1000, slope })), f);
      expect(g(1000)).toBeCloseTo(-3, 0);
      expect(Math.abs(g(2000) - g(4000) - slope)).toBeLessThan(1);
    });
    it(`HP ${slope}: målt −3 dB ved knekk og ≈ ${slope} dB/okt`, () => {
      const g = (f: number) => measuredGainDb(new FilterChain(settings({ hp: 1000, slope })), f);
      expect(g(1000)).toBeCloseTo(-3, 0);
      expect(Math.abs(g(500) - g(250) - slope)).toBeLessThan(1);
    });
  }

  it('HP fjerner DC', () => {
    const chain = new FilterChain(settings({ hp: 50 }));
    const x = new Float32Array(SR).fill(0.5);
    const y = chain.process(x, SR);
    expect(Math.abs(y[y.length - 1])).toBeLessThan(1e-4);
  });

  it('av: returnerer input uendret', () => {
    const chain = new FilterChain(settings({}));
    const x = sine(440, 256);
    expect(chain.process(x, SR)).toBe(x);
  });

  it('stabil ved knekk nær Nyquist og ved 20 Hz (begge flanker)', () => {
    for (const slope of [12, 24] as const) {
      for (const s of [
        settings({ lp: 0.45 * SR, slope }),
        settings({ hp: 0.45 * SR, slope }),
        settings({ lp: 20, slope }),
        settings({ hp: 20, slope }),
        settings({ lp: 1e9, slope }), // klemmes til 0,45 · sr
      ]) {
        const chain = new FilterChain(s);
        const noise = new Float32Array(SR);
        let seed = 1;
        for (let i = 0; i < noise.length; i++) {
          seed = (seed * 16807) % 2147483647;
          noise[i] = (seed / 2147483647) * 2 - 1;
        }
        const y = chain.process(noise, SR);
        let max = 0;
        for (const v of y) {
          expect(Number.isFinite(v)).toBe(true);
          max = Math.max(max, Math.abs(v));
        }
        expect(max).toBeLessThan(4);
      }
    }
    // poler innenfor enhetssirkelen: |a2| < 1 og |a1| < 1 + a2
    for (const f of [10, 20, 0.45 * SR]) {
      for (const kind of ['lp', 'hp'] as const) {
        const c = biquadCoeffs(kind, f, SR);
        expect(Math.abs(c.a2)).toBeLessThan(1);
        expect(Math.abs(c.a1)).toBeLessThan(1 + c.a2);
      }
    }
  });

  it('kontinuerlig: blokkvis filtrering = én stor blokk', () => {
    const x = sine(300, 4000);
    for (let i = 0; i < x.length; i++) x[i] += 0.3 * Math.sin(i * 0.9);
    for (const slope of [12, 24] as const) {
      const s = settings({ lp: 800, hp: 120, slope });
      const whole = Float32Array.from(new FilterChain(s).process(x, SR));
      const chain = new FilterChain(s);
      const parts = new Float32Array(x.length);
      let pos = 0;
      for (const size of [1, 7, 128, 1024, 333, 2000, 507]) {
        const block = x.subarray(pos, pos + size);
        parts.set(chain.process(block, SR), pos);
        pos += size;
      }
      expect(pos).toBe(x.length);
      for (let i = 0; i < x.length; i++) expect(parts[i]).toBeCloseTo(whole[i], 6);
    }
  });

  it('endret samplerate: ny respons og nullstilt tilstand', () => {
    const chain = new FilterChain(settings({ lp: 1000 }));
    expect(measuredGainDb(chain, 1000, 48000)).toBeCloseTo(-3, 0);
    expect(measuredGainDb(chain, 1000, 44100)).toBeCloseTo(-3, 0);
    expect(chain.magnitudeDb(1000, 44100)).toBeCloseTo(-3.01, 1);
    expect(measuredGainDb(chain, 2000, 22050)).toBeCloseTo(-12.3, 0);
  });

  it('frekvensendring bytter koeffisienter uten å nullstille (ingen hopp), av/på nullstiller', () => {
    const chain = new FilterChain(settings({ lp: 1000 }));
    const dc = new Float32Array(4800).fill(1);
    chain.process(dc, SR);
    // utgangen har satt seg på 1; ny frekvens skal gi omtrent 1 i første sampel
    expect(chain.set(settings({ lp: 1200 }))).toBe(true);
    const y = chain.process(new Float32Array(1).fill(1), SR);
    expect(y[0]).toBeCloseTo(1, 2);
    // av → på: tilstand nullstilt, første sampel er b0 · 1 (langt under 1)
    chain.set(settings({}));
    chain.set(settings({ lp: 1200 }));
    const z = chain.process(new Float32Array(1).fill(1), SR);
    expect(z[0]).toBeLessThan(0.1);
  });

  it('set: rapporterer bare reelle endringer', () => {
    const chain = new FilterChain(settings({}));
    expect(chain.set(settings({}))).toBe(false);
    // frekvens på et filter som er av: ingen endring i signalet
    expect(chain.set({ ...settings({}), lp: { on: false, freq: 500 } })).toBe(false);
    expect(chain.set({ ...settings({}), lp: { on: true, freq: 500 } })).toBe(true);
    expect(chain.set({ ...settings({}), lp: { on: true, freq: 500 }, slope: 24 })).toBe(true);
  });

  it('Biquad prosesserer på stedet', () => {
    const b = new Biquad(biquadCoeffs('lp', 1000, SR));
    const x = sine(100, 64);
    const ref = new Float32Array(64);
    new Biquad(biquadCoeffs('lp', 1000, SR)).process(x, ref);
    b.process(x, x);
    expect([...x]).toEqual([...ref]);
  });
});

describe('clampFilterFreq', () => {
  it('10 Hz – 0,45 · sr', () => {
    expect(clampFilterFreq(1, 48000)).toBe(10);
    expect(clampFilterFreq(30000, 48000)).toBe(21600);
    expect(clampFilterFreq(30000)).toBe(30000);
    expect(clampFilterFreq(NaN, 48000)).toBe(10);
  });
});
