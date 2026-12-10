import { describe, expect, it } from 'vitest';
import {
  autoset,
  averageSpectrum,
  crossingFraction,
  cursorReadout,
  DB_FLOOR,
  DEFAULT_TIME_PER_DIV,
  estimatePeriod,
  fft,
  fftBinHz,
  fftComplex,
  findLastTrigger,
  findTrigger,
  GAIN_MAX,
  measure,
  niceSteps,
  snapToStep,
  stepBy,
  stepIndex,
  TIME_STEPS,
  Y_STEPS,
} from './dsp';

const SR = 48000;

function sine(freq: number, n: number, amp = 1, phase = 0, dc = 0, sr = SR): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = dc + amp * Math.sin((2 * Math.PI * freq * i) / sr + phase);
  return out;
}

function square(freq: number, n: number, amp = 1, dc = 0, sr = SR): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = dc + ((((freq * i) / sr) % 1) < 0.5 ? amp : -amp);
  return out;
}

/** Deterministisk hvit støy (LCG) i [−amp, amp]. */
function noise(n: number, amp = 1, seed = 12345): Float32Array {
  const out = new Float32Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = amp * ((s / 2 ** 32) * 2 - 1);
  }
  return out;
}

const add = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + b[i]);

describe('niceSteps / stepIndex', () => {
  it('gir 1–2–5 for tid/rute 10 µs … 100 ms', () => {
    expect(TIME_STEPS).toEqual([1e-5, 2e-5, 5e-5, 1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 5e-3, 0.01, 0.02, 0.05, 0.1]);
  });
  it('gir 1–2–5 for y 0,01 … 1', () => {
    expect(Y_STEPS).toEqual([0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1]);
  });
  it('håndterer ugyldig område', () => {
    expect(niceSteps(0, 1)).toEqual([]);
    expect(niceSteps(2, 1)).toEqual([]);
    expect(niceSteps(3, 4)).toEqual([]);
  });
  it('finner nærmeste trinn logaritmisk', () => {
    expect(stepIndex(TIME_STEPS, 1e-3)).toBe(6);
    expect(snapToStep(TIME_STEPS, 1.3e-3)).toBe(1e-3);
    expect(snapToStep(TIME_STEPS, 1.5e-3)).toBe(2e-3);
    expect(snapToStep(TIME_STEPS, 1)).toBe(0.1);
    expect(snapToStep(TIME_STEPS, 1e-9)).toBe(1e-5);
    expect(stepIndex(Y_STEPS, -1)).toBe(0);
    expect(stepIndex([], 1)).toBe(-1);
  });
  it('stepBy klemmer i endene', () => {
    expect(stepBy(TIME_STEPS, 1e-3, 1)).toBe(2e-3);
    expect(stepBy(TIME_STEPS, 1e-3, -1)).toBe(5e-4);
    expect(stepBy(TIME_STEPS, 0.1, 1)).toBe(0.1);
    expect(stepBy(Y_STEPS, 0.01, -1)).toBe(0.01);
  });
});

describe('findTrigger', () => {
  it('finner stigende og fallende flanke på sinus', () => {
    const s = sine(1000, 480, 1, -Math.PI / 2); // starter i −1, krysser 0 stigende ved ≈ 12
    const r = findTrigger(s, 0, 'rising');
    expect(r).toBeGreaterThanOrEqual(12);
    expect(r).toBeLessThanOrEqual(13);
    expect(s[r - 1]).toBeLessThan(0);
    expect(s[r]).toBeGreaterThanOrEqual(0);
    const f = findTrigger(s, 0, 'falling');
    expect(f).toBeGreaterThanOrEqual(36);
    expect(f).toBeLessThanOrEqual(37);
  });
  it('respekterer nivå, from og to', () => {
    const s = sine(1000, 480, 1, -Math.PI / 2);
    const i = findTrigger(s, 0.5, 'rising');
    expect(s[i - 1]).toBeLessThan(0.5);
    expect(s[i]).toBeGreaterThanOrEqual(0.5);
    const j = findTrigger(s, 0, 'rising', 0, 20);
    expect(j).toBeGreaterThanOrEqual(60);
    expect(j).toBeLessThanOrEqual(61);
    expect(findTrigger(s, 0, 'rising', 0, 20, 50)).toBe(-1);
  });
  it('returnerer −1 når nivået aldri krysses', () => {
    expect(findTrigger(sine(1000, 480, 0.3), 0.5, 'rising')).toBe(-1);
    expect(findTrigger(new Float32Array(100), 0, 'rising')).toBe(-1);
  });
  it('hysterese hindrer falsk trigging på støy rundt nivået', () => {
    // langsom rampe −1 → 1 med liten støy: uten hysterese mange kryss, med hysterese ett
    const n = 2000;
    const s = new Float32Array(n);
    const z = noise(n, 0.05);
    for (let i = 0; i < n; i++) s[i] = -1 + (2 * i) / n + z[i];
    let count0 = 0;
    for (let i = findTrigger(s, 0, 'rising'); i >= 0; i = findTrigger(s, 0, 'rising', 0, i)) count0++;
    let countH = 0;
    for (let i = findTrigger(s, 0, 'rising', 0.1); i >= 0; i = findTrigger(s, 0, 'rising', 0.1, i)) countH++;
    expect(count0).toBeGreaterThan(1);
    expect(countH).toBe(1);
  });
  it('krever armering etter from (hysterese)', () => {
    const s = Float32Array.from([0.05, 0.2, 0.3, -0.5, 0.4]);
    expect(findTrigger(s, 0.1, 'rising', 0.1)).toBe(4); // første kryss ved 1 er ikke armert
    expect(findTrigger(s, 0.1, 'rising', 0)).toBe(1);
  });
  it('findLastTrigger gir siste flanke', () => {
    const s = sine(1000, 480, 1, -Math.PI / 2);
    const last = findLastTrigger(s, 0, 'rising');
    expect(last).toBeGreaterThan(400);
    expect(s[last - 1]).toBeLessThan(0);
    expect(s[last]).toBeGreaterThanOrEqual(0);
    expect(findLastTrigger(new Float32Array(10), 0.5, 'rising')).toBe(-1);
  });
  it('fungerer med DC-forskyvning og firkant', () => {
    const s = square(500, 960, 0.5, 0.3);
    const i = findTrigger(s, 0.3, 'rising');
    expect(s[i - 1]).toBeCloseTo(-0.2, 5);
    expect(s[i]).toBeCloseTo(0.8, 5);
  });
  it('crossingFraction interpolerer', () => {
    const s = [-1, 1];
    expect(crossingFraction(s, 1, 0)).toBeCloseTo(0.5);
    expect(crossingFraction(s, 1, 0.5)).toBeCloseTo(0.75);
    expect(crossingFraction(s, 0, 0)).toBe(0);
  });
});

describe('fft', () => {
  it('fftComplex stemmer med naiv DFT', () => {
    const n = 16;
    const x = Array.from({ length: n }, (_, i) => Math.sin(i) + 0.3 * Math.cos(3 * i));
    const re = Float64Array.from(x);
    const im = new Float64Array(n);
    fftComplex(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0;
      let m = 0;
      for (let j = 0; j < n; j++) {
        r += x[j] * Math.cos((2 * Math.PI * k * j) / n);
        m -= x[j] * Math.sin((2 * Math.PI * k * j) / n);
      }
      expect(re[k]).toBeCloseTo(r, 9);
      expect(im[k]).toBeCloseTo(m, 9);
    }
  });
  it('avviser lengde som ikke er 2^k', () => {
    expect(() => fftComplex(new Float64Array(12), new Float64Array(12))).toThrow();
  });
  it('sinus med amplitude 1 gir ≈ 0 dB i riktig bin', () => {
    const size = 8192;
    const binHz = fftBinHz(size, SR);
    const f = 100 * binHz; // midt i en bin
    const db = fft(sine(f, size), size);
    expect(db.length).toBe(size / 2 + 1);
    let best = 0;
    for (let k = 1; k < db.length; k++) if (db[k] > db[best]) best = k;
    expect(best).toBe(100);
    expect(db[100]).toBeCloseTo(0, 1);
    expect(db[400]).toBeLessThan(-60);
  });
  it('halv amplitude gir ≈ −6 dB, firkant har odde harmoniske', () => {
    const size = 4096;
    const f = 40 * fftBinHz(size, SR);
    expect(fft(sine(f, size, 0.5), size)[40]).toBeCloseTo(-6.02, 1);
    const sq = fft(square(f, size), size);
    // 3. harmoniske ≈ 1/3 av grunntonen (−9,5 dB), 2. harmoniske svak
    expect(sq[120] - sq[40]).toBeCloseTo(-9.54, 0);
    expect(sq[80]).toBeLessThan(sq[40] - 40);
  });
  it('stillhet gir gulv, kort buffer nullpolstres, out gjenbrukes', () => {
    const db = fft(new Float32Array(100), 4096);
    expect(db.every((v) => v === DB_FLOOR)).toBe(true);
    const out = new Float32Array(2049);
    expect(fft(sine(1000, 1000), 4096, out)).toBe(out);
    expect(fft(sine(1000, 10), 1000).length).toBe(513); // runder opp til 1024
  });
});

describe('estimatePeriod / measure', () => {
  it.each([50, 110, 440, 1000, 3520, 10000])('måler sinus %d Hz nøyaktig', (f) => {
    const m = measure(sine(f, 8192, 0.5), SR);
    expect(m.frequency).not.toBeNull();
    expect(Math.abs(m.frequency! - f) / f).toBeLessThan(0.002);
    expect(m.period).toBeCloseTo(1 / f, 6);
    expect(m.vpp).toBeCloseTo(1, 2);
    expect(m.rmsDbfs).toBeCloseTo(-6.02 - 3.01, 1);
    expect(m.peakDbfs).toBeCloseTo(-6.02, 1);
  });
  it('måler firkant og DC-forskjøvet signal', () => {
    const sq = measure(square(440, 8192, 0.5), SR);
    expect(Math.abs(sq.frequency! - 440)).toBeLessThan(1);
    expect(sq.rmsDbfs).toBeCloseTo(-6.02, 1);
    const dc = measure(sine(440, 8192, 0.3, 0, 0.4), SR);
    expect(Math.abs(dc.frequency! - 440)).toBeLessThan(1);
    expect(dc.vpp).toBeCloseTo(0.6, 2);
    expect(dc.peakDbfs).toBeCloseTo(20 * Math.log10(0.7), 1);
  });
  it('finner grunntonen i sammensatte signaler (oktav, firkant = sum av sinuser)', () => {
    const okt = add(sine(440, 8192, 0.5), sine(880, 8192, 0.5));
    expect(Math.abs(measure(okt, SR).frequency! - 440)).toBeLessThan(1);
    let fk = sine(220, 8192, 0.7);
    for (const h of [3, 5, 7]) fk = add(fk, sine(220 * h, 8192, 0.7 / h));
    expect(Math.abs(measure(fk, SR).frequency! - 220)).toBeLessThan(0.5);
  });
  it('tåler litt støy på periodisk signal', () => {
    const s = add(sine(440, 8192, 0.5), noise(8192, 0.05));
    expect(Math.abs(measure(s, SR).frequency! - 440)).toBeLessThan(2);
  });
  it('stillhet: ingen frekvens, −∞ dBFS', () => {
    const m = measure(new Float32Array(4096), SR);
    expect(m).toEqual({ frequency: null, period: null, vpp: 0, rmsDbfs: -Infinity, peakDbfs: -Infinity, clarity: null });
    expect(measure(new Float32Array(0), SR).frequency).toBeNull();
  });
  it('ren DC: ingen frekvens, men nivå', () => {
    const m = measure(new Float32Array(4096).fill(0.5), SR);
    expect(m.frequency).toBeNull();
    expect(m.vpp).toBe(0);
    expect(m.rmsDbfs).toBeCloseTo(-6.02, 1);
  });
  it('hvit støy: ingen frekvens', () => {
    const m = measure(noise(8192, 0.5), SR);
    expect(m.frequency).toBeNull();
    expect(m.vpp).toBeGreaterThan(0.9);
    expect(Number.isFinite(m.rmsDbfs)).toBe(true);
  });
  it('ignorerer NaN (tomme deler av ramme)', () => {
    const s = sine(440, 8192, 0.5);
    s.fill(NaN, 0, 1000);
    const m = measure(s, SR);
    expect(Math.abs(m.frequency! - 440)).toBeLessThan(1);
    expect(m.vpp).toBeCloseTo(1, 2);
  });
  it('estimatePeriod gir høy klarhet for sinus', () => {
    const e = estimatePeriod(sine(1000, 4096), SR)!;
    expect(e.lag).toBeCloseTo(48, 1);
    expect(e.clarity).toBeGreaterThan(0.95);
    expect(estimatePeriod(sine(1000, 4096), 0)).toBeNull();
  });
});

describe('autoset', () => {
  it('velger 1–2–5 tid/rute for ≈ 3 perioder og gain for 80 % av 4 ruter', () => {
    const r = autoset(sine(440, 16384, 0.25), SR, { yPerDiv: 0.2 });
    expect(r.period).toBeCloseTo(1 / 440, 5);
    expect(r.timePerDiv).toBe(5e-4); // 3 · 2,27 ms / 10 = 0,68 ms → 0,5 ms
    expect(r.gain).toBeCloseTo((0.8 * 4 * 0.2) / 0.25, 1); // 2,56 → 2,6
    expect(r.triggerLevel).toBeCloseTo(0, 3);
    expect(r.yPerDiv).toBe(0.2);
  });
  it('lavere frekvens gir lengre tid/rute', () => {
    expect(autoset(sine(50, 16384), SR).timePerDiv).toBe(5e-3); // 3 · 20 ms / 10 = 6 ms → 5 ms
    expect(autoset(sine(5000, 16384), SR).timePerDiv).toBe(5e-5); // 60 µs → 50 µs
  });
  it('triggernivå midt i signalet ved DC-forskyvning', () => {
    const r = autoset(sine(1000, 8192, 0.2, 0, 0.5), SR);
    expect(r.triggerLevel).toBeCloseTo(0.5, 2);
    expect(r.gain).toBeCloseTo((0.8 * 4 * 0.2) / 0.7, 1);
  });
  it('stillhet gir standardverdier', () => {
    expect(autoset(new Float32Array(8192), SR, { yPerDiv: 0.5 })).toEqual({
      period: null,
      timePerDiv: DEFAULT_TIME_PER_DIV,
      gain: 1,
      triggerLevel: 0,
      yPerDiv: 0.5,
    });
    expect(autoset(new Float32Array(0), SR).timePerDiv).toBe(DEFAULT_TIME_PER_DIV);
  });
  it('støy: standard tid/rute, gain fra topp', () => {
    const r = autoset(noise(8192, 0.4), SR);
    expect(r.period).toBeNull();
    expect(r.timePerDiv).toBe(DEFAULT_TIME_PER_DIV);
    expect(r.gain).toBeGreaterThan(1.5);
    expect(r.gain).toBeLessThan(2.5);
  });
  it('svært svakt signal: gain klemmes og y-skala senkes', () => {
    const r = autoset(sine(440, 8192, 0.0002), SR, { yPerDiv: 1 });
    expect(r.gain).toBeLessThanOrEqual(GAIN_MAX);
    expect(r.yPerDiv).toBeLessThan(1);
    // toppen havner fortsatt på skjermen
    expect((r.gain * 0.0002) / r.yPerDiv).toBeLessThanOrEqual(4);
  });
});

describe('cursorReadout', () => {
  it('regner Δt, 1/Δt og ΔV', () => {
    const r = cursorReadout({ t1: 2, t2: 4.5, v1: -1, v2: 2 }, 1e-3, 0.2);
    expect(r.dt).toBeCloseTo(2.5e-3);
    expect(r.frequency).toBeCloseTo(400);
    expect(r.dv).toBeCloseTo(0.6);
  });
  it('rekkefølge spiller ingen rolle, Δt = 0 gir null', () => {
    expect(cursorReadout({ t1: 5, t2: 3, v1: 1, v2: -1 }, 1e-3, 0.1).dt).toBeCloseTo(2e-3);
    expect(cursorReadout({ t1: 3, t2: 3, v1: 0, v2: 0 }, 1e-3, 0.1).frequency).toBeNull();
  });
});

describe('estimatePeriod – oktavvakt', () => {
  const freqOf = (b: Float32Array, sr = SR) => {
    const e = estimatePeriod(b, sr);
    return e ? sr / e.lag : null;
  };

  it('naiv firkant på høye toner gir ikke halv frekvens', () => {
    for (const sr of [44100, 48000]) {
      for (const f of [3520, 4186]) {
        expect(freqOf(square(f, 16384, 0.5, 0, sr), sr)).toBeCloseTo(f, 0);
      }
    }
  });

  it('oktav (A3 + A4 like sterke) gir fortsatt A3', () => {
    const a = sine(220, 16384, 0.5);
    const b = sine(440, 16384, 0.5);
    expect(freqOf(a.map((v, i) => v + b[i]))).toBeCloseTo(220, 0);
  });

  it('svak grunntone (−20 dB) gir fortsatt grunntonen', () => {
    const a = sine(220, 16384, 0.05);
    const b = sine(440, 16384, 0.5);
    expect(freqOf(a.map((v, i) => v + b[i]))).toBeCloseTo(220, 0);
  });
});

describe('averageSpectrum', () => {
  it('gjennomsnitt i effekt: to målinger −10 og −20 dB med vekt ½ gir 10·log10((0,1 + 0,01)/2)', () => {
    const pow = Float32Array.of(0.1);
    const out = new Float32Array(1);
    averageSpectrum(pow, [-20], 0.5, out);
    expect(out[0]).toBeCloseTo(10 * Math.log10(0.055), 4);
  });

  it('konvergerer mot et stabilt nivå og holder seg over gulvet', () => {
    const pow = new Float32Array(2);
    const out = new Float32Array(2);
    for (let k = 0; k < 200; k++) averageSpectrum(pow, [-30, -400], 0.15, out);
    expect(out[0]).toBeCloseTo(-30, 3);
    expect(out[1]).toBe(DB_FLOOR);
  });
});
