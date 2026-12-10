import { describe, expect, it } from 'vitest';
import {
  audibleChannels,
  beatInfo,
  dbToGain,
  formatDb,
  formatHz,
  freqToKnob,
  gainToDb,
  knobToFreq,
  normalizePhase,
  periodicWaveCoefficients,
  renderWave,
  waveSample,
} from './math';
import type { ChannelState } from './types';

const ch = (id: string, frequency: number, extra: Partial<ChannelState> = {}): ChannelState => ({
  id,
  name: id.toUpperCase(),
  color: '#000',
  waveform: 'sine',
  frequency,
  level: 0.7,
  muted: false,
  solo: false,
  phase: 0,
  inverted: false,
  naive: false,
  ...extra,
});

describe('frekvensknapp', () => {
  it('endepunkter og midtpunkt', () => {
    expect(freqToKnob(20)).toBe(0);
    expect(freqToKnob(20000)).toBeCloseTo(1);
    expect(freqToKnob(632.46)).toBeCloseTo(0.5, 3);
    expect(freqToKnob(5)).toBe(0);
    expect(freqToKnob(1e6)).toBe(1);
  });
  it('invers med avrunding', () => {
    expect(knobToFreq(0)).toBe(20);
    expect(knobToFreq(1)).toBe(20000);
    expect(knobToFreq(freqToKnob(440))).toBe(440);
    expect(knobToFreq(freqToKnob(55.5))).toBe(55.5);
    expect(Number.isInteger(knobToFreq(0.73))).toBe(true);
  });
});

describe('dB', () => {
  it('konverterer', () => {
    expect(gainToDb(1)).toBe(0);
    expect(gainToDb(0)).toBe(-Infinity);
    expect(gainToDb(0.1)).toBeCloseTo(-20);
    expect(dbToGain(-20)).toBeCloseTo(0.1);
    expect(dbToGain(-Infinity)).toBe(0);
  });
  it('formaterer med typografisk minus', () => {
    expect(formatDb(0.1)).toBe('−20 dB');
    expect(formatDb(0.708)).toBe('−3 dB');
    expect(formatDb(1)).toBe('0 dB');
    expect(formatDb(0)).toBe('−∞ dB');
    expect(formatDb(0.9999)).toBe('0 dB');
  });
});

describe('formatHz', () => {
  it('norsk desimalkomma og k', () => {
    expect(formatHz(440)).toBe('440');
    expect(formatHz(261.63)).toBe('261,63');
    expect(formatHz(55.5)).toBe('55,5');
    expect(formatHz(1200)).toBe('1,2 k');
    expect(formatHz(1000)).toBe('1 k');
    expect(formatHz(20000)).toBe('20 k');
  });
});

describe('bølgeformer', () => {
  it('waveSample', () => {
    expect(waveSample('sine', 0.25)).toBeCloseTo(1);
    expect(waveSample('sine', 1.25)).toBeCloseTo(1);
    expect(waveSample('square', 0.1)).toBe(1);
    expect(waveSample('square', 0.6)).toBe(-1);
    expect(waveSample('triangle', 0.25)).toBeCloseTo(1);
    expect(waveSample('triangle', 0.75)).toBeCloseTo(-1);
    expect(waveSample('sawtooth', 0)).toBe(0);
    expect(waveSample('sawtooth', 0.49)).toBeCloseTo(0.98);
    expect(waveSample('sawtooth', 0.51)).toBeCloseTo(-0.98);
  });
  it('alle verdier i −1..1', () => {
    for (const w of ['sine', 'square', 'sawtooth', 'triangle', 'noise'] as const) {
      for (const v of renderWave(w, 3, 500)) {
        expect(v).toBeGreaterThanOrEqual(-1);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
  it('renderWave gir n+1 punkter og deterministisk støy', () => {
    expect(renderWave('sine', 2, 100)).toHaveLength(101);
    expect(renderWave('noise', 2, 64)).toEqual(renderWave('noise', 2, 64));
    expect(waveSample('noise', 0.123)).toBe(waveSample('noise', 0.123));
    const r = renderWave('sine', 1, 4);
    expect(r[1]).toBeCloseTo(1);
    expect(r[3]).toBeCloseTo(-1);
  });
});

describe('audibleChannels', () => {
  it('uten solo: alle som ikke er muted', () => {
    const r = audibleChannels([ch('k1', 440), ch('k2', 443, { muted: true })]);
    expect(r.map((c) => c.id)).toEqual(['k1']);
  });
  it('med solo: kun solo og ikke muted', () => {
    const r = audibleChannels([
      ch('k1', 440, { solo: true }),
      ch('k2', 443),
      ch('k3', 880, { solo: true, muted: true }),
    ]);
    expect(r.map((c) => c.id)).toEqual(['k1']);
  });
});

describe('beatInfo', () => {
  it('svevning', () => {
    expect(beatInfo([ch('k1', 440), ch('k2', 443)])).toEqual({ kind: 'beat', hz: 3, text: 'Svevning 3 Hz' });
  });
  it('differanse', () => {
    expect(beatInfo([ch('k1', 440), ch('k2', 880)])).toEqual({
      kind: 'diff',
      hz: 440,
      text: 'Differanse 440 Hz',
    });
  });
  it('én tone (nivå 0, muted og støy teller ikke)', () => {
    const r = beatInfo([
      ch('k1', 440),
      ch('k2', 443, { level: 0 }),
      ch('k3', 500, { muted: true }),
      ch('k4', 600, { waveform: 'noise' }),
    ]);
    expect(r).toEqual({ kind: 'single', hz: 440, text: '440 Hz' });
    expect(beatInfo([ch('k1', 1000)]).text).toBe('1 kHz');
  });
  it('solo', () => {
    expect(beatInfo([ch('k1', 440), ch('k2', 443, { solo: true })]).kind).toBe('single');
  });
  it('ingen', () => {
    expect(beatInfo([ch('k1', 440, { level: 0 })])).toEqual({ kind: 'none', hz: null, text: '—' });
  });
  it('desimal svevning', () => {
    expect(beatInfo([ch('k1', 440), ch('k2', 442.5)]).text).toBe('Svevning 2,5 Hz');
  });
});

describe('fase og invertering', () => {
  it('normalizePhase', () => {
    expect(normalizePhase(0)).toBe(0);
    expect(normalizePhase(360)).toBe(0);
    expect(normalizePhase(-90)).toBe(270);
    expect(normalizePhase(725)).toBe(5);
    expect(normalizePhase(359.6)).toBe(0);
    expect(normalizePhase(NaN)).toBe(0);
    expect(Object.is(normalizePhase(-360), -0)).toBe(false);
  });
  it('waveSample med fase og invertering', () => {
    expect(waveSample('sine', 0, 90)).toBeCloseTo(1);
    expect(waveSample('sine', 0.25, 0, true)).toBeCloseTo(-1);
    expect(waveSample('sine', 0.1, 180)).toBeCloseTo(-waveSample('sine', 0.1));
    expect(waveSample('square', 0.1, 180)).toBe(-1);
    expect(waveSample('noise', 0.3, 90)).toBe(waveSample('noise', 0.3)); // fase ignoreres for støy
    expect(waveSample('noise', 0.3, 0, true)).toBe(-waveSample('noise', 0.3));
  });
  it('renderWave: 180° og invertering gir utslukking for sinus', () => {
    const a = renderWave('sine', 3, 300);
    const b = renderWave('sine', 3, 300, 180);
    const c = renderWave('sine', 3, 300, 0, true);
    for (let i = 0; i < a.length; i++) {
      expect(a[i] + b[i]).toBeCloseTo(0, 5);
      expect(a[i] + c[i]).toBeCloseTo(0, 5);
    }
    const q = renderWave('sine', 1, 4, 90);
    expect(q[0]).toBeCloseTo(1);
  });
  it('PeriodicWave-koeffisienter gjenskaper waveSample (fortegn og fase)', () => {
    const synth = (w: Parameters<typeof periodicWaveCoefficients>[0], phaseCycles: number, p: number) => {
      const { real, imag } = periodicWaveCoefficients(w, phaseCycles);
      let v = 0;
      for (let n = 1; n < real.length; n++) v += real[n] * Math.cos(2 * Math.PI * n * p) + imag[n] * Math.sin(2 * Math.PI * n * p);
      return v;
    };
    // sinus eksakt
    for (const ph of [0, 0.25, 0.5, 0.125]) {
      for (const p of [0, 0.1, 0.37, 0.8]) expect(synth('sine', ph, p)).toBeCloseTo(waveSample('sine', p, ph * 360), 5);
    }
    // øvrige: nær waveSample unna sprang
    const pts = [0.05, 0.15, 0.3, 0.4, 0.6, 0.7, 0.85, 0.95];
    for (const w of ['square', 'sawtooth', 'triangle'] as const) {
      for (const ph of [0, 0.25]) {
        for (const p of pts) {
          const x = (p + ph) % 1;
          if (Math.abs(x - 0.5) < 0.03 || x < 0.03 || x > 0.97) continue; // Gibbs ved sprang
          expect(Math.abs(synth(w, ph, p) - waveSample(w, p, ph * 360))).toBeLessThan(0.05);
        }
      }
    }
    // starter i 0 og stiger (φ = 0)
    for (const w of ['sine', 'sawtooth', 'triangle'] as const) {
      expect(synth(w, 0, 0)).toBeCloseTo(0, 5);
      expect(synth(w, 0, 0.01)).toBeGreaterThan(0);
    }
  });
});
