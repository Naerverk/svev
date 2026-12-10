import { describe, expect, it } from 'vitest';
import { waveSample } from './math';
import { isNaiveWaveform, NAIVE_WAVEFORM_LIST, naiveSample, NaiveVoice, referencePhase } from './naive-wave';

const SR = 48000;

function run(v: NaiveVoice, frames: number, hz: number | Float32Array, from = 0, block = 128): Float32Array {
  const out = new Float32Array(frames);
  const buf = new Float32Array(block);
  for (let f = from; f < from + frames; f += block) {
    v.render(buf, f, hz, SR);
    out.set(buf.subarray(0, Math.min(block, from + frames - f)), f - from);
  }
  return out;
}

describe('naiveSample', () => {
  it('samme fortegn/startpunkt som waveSample for firkant, sagtann og trekant', () => {
    for (const w of NAIVE_WAVEFORM_LIST) {
      for (let i = 0; i < 200; i++) {
        const p = i / 37 - 1.3;
        expect(naiveSample(w, p)).toBeCloseTo(waveSample(w, p), 12);
      }
    }
  });
  it('startpunkt: sagtann og trekant starter i 0 og stiger, firkant +1', () => {
    expect(naiveSample('square', 0)).toBe(1);
    expect(naiveSample('sawtooth', 0)).toBe(0);
    expect(naiveSample('sawtooth', 0.25)).toBe(0.5);
    expect(naiveSample('sawtooth', 0.75)).toBe(-0.5);
    expect(naiveSample('triangle', 0)).toBe(0);
    expect(naiveSample('triangle', 0.25)).toBe(1);
    expect(naiveSample('triangle', 0.75)).toBe(-1);
  });
  it('isNaiveWaveform: ikke sinus/støy', () => {
    expect(['sine', 'square', 'sawtooth', 'triangle', 'noise'].map(isNaiveWaveform)).toEqual([false, true, true, true, false]);
  });
});

describe('NaiveVoice (AudioWorklet-logikken)', () => {
  it('naiv firkant inneholder bare ±1 (ingen båndbegrensning / Gibbs)', () => {
    const v = new NaiveVoice({ waveform: 'square', startFrame: 0, t0Frame: 0 });
    const out = run(v, 4800, 3520);
    expect(out.every((x) => x === 1 || x === -1)).toBe(true);
    expect(out.filter((x) => x === 1).length / out.length).toBeCloseTo(0.5, 1);
  });
  it('sagtann og trekant følger formen fra start (fase 0 i t0)', () => {
    for (const w of ['sawtooth', 'triangle'] as const) {
      const v = new NaiveVoice({ waveform: w, startFrame: 0, t0Frame: 0 });
      const out = run(v, 960, 97);
      for (let i = 0; i < 960; i++) expect(out[i]).toBeCloseTo(waveSample(w, (97 * i) / SR), 5);
    }
  });
  it('stille før startFrame; fasen ved start følger felles t0 (f·(start − t0)/fs) og φ', () => {
    const t0 = 1000;
    const start = 1000 + 123;
    const hz = 441;
    const v = new NaiveVoice({ waveform: 'sawtooth', startFrame: start, t0Frame: t0, shift: 90 / 360 });
    const out = run(v, 1024, hz, 1000);
    for (let i = 0; i < 123; i++) expect(out[i]).toBe(0);
    for (let i = 123; i < 1024; i++) {
      const ideal = waveSample('sawtooth', (hz * (1000 + i - t0)) / SR, 90);
      expect(out[i]).toBeCloseTo(ideal, 5);
    }
  });
  it('to kilder startet på ulike tidspunkt mot samme t0 er i fase', () => {
    const a = new NaiveVoice({ waveform: 'triangle', startFrame: 0, t0Frame: 0 });
    const b = new NaiveVoice({ waveform: 'triangle', startFrame: 777, t0Frame: 0 });
    const oa = run(a, 2048, 523.25);
    const ob = run(b, 2048, 523.25);
    for (let i = 777; i < 2048; i++) expect(ob[i]).toBeCloseTo(oa[i], 5);
  });
  it('referencePhase', () => {
    expect(referencePhase(440, 48000, 0, SR)).toBeCloseTo(0, 9);
    expect(referencePhase(1, 12000, 0, SR)).toBeCloseTo(0.25, 9);
    expect(referencePhase(1, 0, 12000, SR)).toBeCloseTo(0.75, 9);
  });
  it('a-rate frekvens (én verdi per sample) og stopp', () => {
    const v = new NaiveVoice({ waveform: 'square', startFrame: 0, t0Frame: 0 });
    const buf = new Float32Array(128);
    expect(v.render(buf, 0, new Float32Array(128).fill(1000), SR)).toBe(true);
    v.stopFrame = 200;
    expect(v.render(buf, 128, new Float32Array(128).fill(1000), SR)).toBe(false);
    for (let i = 72; i < 128; i++) expect(buf[i]).toBe(0);
  });
});
