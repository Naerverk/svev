// Naiv (ikke båndbegrenset) oscillator – rene funksjoner uten import, slik at AudioWorklet-modulen
// (naive-osc.worklet.ts) kan bruke dem direkte og de kan testes i Node.
//
// Samplene beregnes rett fra fasen (som `waveSample` i math.ts): firkanten er ±1, sagtannen og
// trekanten har knekk/sprang uten avrunding. Alle overtoner er med, også de over Nyquist – de
// speiles ned i hørbart område (aliasing). OscillatorNode/PeriodicWave fjerner dem.

export type NaiveWaveform = 'square' | 'sawtooth' | 'triangle';

export const NAIVE_WAVEFORM_LIST: readonly NaiveWaveform[] = ['square', 'sawtooth', 'triangle'];

export function isNaiveWaveform(w: string): w is NaiveWaveform {
  return w === 'square' || w === 'sawtooth' || w === 'triangle';
}

/**
 * Én sample, `phase` i perioder. Samme fortegn/startpunkt som `waveSample`:
 * firkant +1 i første halvperiode; sagtann 2·frac stigende fra 0 (sprang til −1 midt i perioden);
 * trekant starter i 0 og stiger.
 */
export function naiveSample(w: NaiveWaveform, phase: number): number {
  const p = phase - Math.floor(phase);
  switch (w) {
    case 'square':
      return p < 0.5 ? 1 : -1;
    case 'sawtooth':
      return p < 0.5 ? 2 * p : 2 * p - 2;
    case 'triangle':
      return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
  }
}

/** Referansefase (perioder, 0–1) i sample `frame` for en tone med frekvens `hz` mot felles `t0Frame`. */
export function referencePhase(hz: number, frame: number, t0Frame: number, sampleRate: number): number {
  const x = (hz * (frame - t0Frame)) / sampleRate;
  return x - Math.floor(x);
}

export interface NaiveVoiceOptions {
  waveform: NaiveWaveform;
  /** Første sample kilden lyder (ctx-tid · fs, heltall). */
  startFrame: number;
  /** Felles fasereferanse t0 i sampler. */
  t0Frame: number;
  /** Kanalens fase φ/360 (perioder). */
  shift?: number;
}

/**
 * Tilstanden til én naiv kilde (det AudioWorklet-prosessoren kjører): stille før `startFrame`,
 * referansefasen f·(startFrame − t0)/fs ved start, deretter akkumulert fase (frekvens kan gli),
 * stille fra `stopFrame`.
 */
export class NaiveVoice {
  waveform: NaiveWaveform;
  startFrame: number;
  t0Frame: number;
  shift: number;
  stopFrame = Infinity;
  private phase = 0;
  private started = false;

  constructor(o: NaiveVoiceOptions) {
    this.waveform = o.waveform;
    this.startFrame = o.startFrame;
    this.t0Frame = o.t0Frame;
    this.shift = o.shift ?? 0;
  }

  /**
   * Fyller `out` for blokken som starter på sample `frame`. `hz` er én verdi (k-rate) eller én per
   * sample (a-rate). Returnerer false når kilden er ferdig (stoppet).
   */
  render(out: Float32Array, frame: number, hz: ArrayLike<number> | number, sampleRate: number): boolean {
    const n = out.length;
    const perSample = typeof hz !== 'number' && hz.length > 1;
    for (let i = 0; i < n; i++) {
      const fr = frame + i;
      if (fr < this.startFrame || fr >= this.stopFrame) {
        out[i] = 0;
        continue;
      }
      const f = typeof hz === 'number' ? hz : perSample ? hz[i] : hz[0];
      if (!this.started) {
        this.started = true;
        this.phase = referencePhase(f, fr, this.t0Frame, sampleRate);
      }
      out[i] = naiveSample(this.waveform, this.phase + this.shift);
      this.phase += f / sampleRate;
      if (this.phase >= 1) this.phase -= Math.floor(this.phase);
    }
    return frame + n < this.stopFrame;
  }
}
