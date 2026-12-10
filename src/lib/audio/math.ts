// Rene hjelpefunksjoner for svev·klang – ingen Web Audio, trygt å teste i Node.
import { FREQ_MAX, FREQ_MIN, type ChannelState, type Waveform } from './types';

const MINUS = '−'; // typografisk minus «−»
const LOG_RANGE = Math.log(FREQ_MAX / FREQ_MIN);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Hz → knappeposisjon 0–1 (logaritmisk 20 Hz–20 kHz). */
export function freqToKnob(hz: number): number {
  if (!Number.isFinite(hz)) return 0;
  return clamp(Math.log(clamp(hz, FREQ_MIN, FREQ_MAX) / FREQ_MIN) / LOG_RANGE, 0, 1);
}

/** Knappeposisjon 0–1 → Hz, avrundet (<100 Hz: 0,1 Hz, ellers heltall). */
export function knobToFreq(v: number): number {
  const hz = FREQ_MIN * Math.exp(clamp(Number.isFinite(v) ? v : 0, 0, 1) * LOG_RANGE);
  const rounded = hz < 100 ? Math.round(hz * 10) / 10 : Math.round(hz);
  return clamp(rounded, FREQ_MIN, FREQ_MAX);
}

/** Lineær gain → dB (−Infinity for 0). */
export function gainToDb(g: number): number {
  if (!(g > 0)) return -Infinity;
  return 20 * Math.log10(g);
}

/** dB → lineær gain. */
export function dbToGain(db: number): number {
  if (db === -Infinity) return 0;
  return Math.pow(10, db / 20);
}

/** Norsk tall med desimalkomma, typografisk minus og maks `decimals` desimaler (uten etterfølgende nuller). */
function formatNumber(n: number, decimals: number): string {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  if (r === 0) return '0'; // unngå «−0»
  let s = Math.abs(r).toFixed(decimals);
  if (s.includes('.')) s = s.replace(/\.?0+$/, '');
  s = s.replace('.', ',');
  return r < 0 ? MINUS + s : s;
}

/** Gain → «−3 dB», «0 dB», «−∞ dB». */
export function formatDb(g: number): string {
  const db = gainToDb(g);
  if (db === -Infinity) return `${MINUS}∞ dB`;
  const s = formatNumber(db, 0);
  return `${db > 0 && s !== '0' ? '+' : ''}${s} dB`;
}

/** Hz → «440», «261,63», «1,2 k», «20 k». */
export function formatHz(hz: number): string {
  if (!Number.isFinite(hz)) return '—';
  if (Math.abs(hz) >= 1000) return `${formatNumber(hz / 1000, 2)} k`;
  return formatNumber(hz, 2);
}

/** Hz med enhet: «440 Hz», «1,2 kHz». */
export function formatHzUnit(hz: number): string {
  const s = formatHz(hz);
  return s.endsWith(' k') ? `${s}Hz` : `${s} Hz`;
}

/** Deterministisk pseudo-støy i −1..1 ut fra et tall. */
function hashNoise(x: number): number {
  const s = Math.sin(x * 12.9898 + 78.233) * 43758.5453;
  return 2 * (s - Math.floor(s)) - 1;
}

/** Normaliserer grader til 0–359 (heltall). Ikke-endelig → 0. */
export function normalizePhase(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const r = Math.round(deg) % 360;
  return r < 0 ? r + 360 : r === 0 ? 0 : r; // unngå −0
}

/**
 * Én sample av bølgeformen, `phase` i perioder. Følger Web Audio-fasene:
 * sinus/sagtann/trekant starter i 0 og stiger.
 * `phaseDeg` forskyver bølgen (x(t) = w(t + φ/360), som Web Audio-motorens PeriodicWave),
 * `inverted` snur fortegnet. For støy ignoreres fasen, men invertering virker.
 */
export function waveSample(w: Waveform, phase: number, phaseDeg = 0, inverted = false): number {
  const sign = inverted ? -1 : 1;
  if (w === 'noise') return sign * hashNoise(phase * 1000);
  const x = phase + (Number.isFinite(phaseDeg) ? phaseDeg : 0) / 360;
  const p = x - Math.floor(x);
  let v: number;
  switch (w) {
    case 'sine':
      v = Math.sin(2 * Math.PI * p);
      break;
    case 'square':
      v = p < 0.5 ? 1 : -1;
      break;
    case 'sawtooth':
      v = p < 0.5 ? 2 * p : 2 * p - 2;
      break;
    case 'triangle':
      v = p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
      break;
  }
  return sign * v;
}

/** `n + 1` punkter over `cycles` perioder (forhåndsvisning), valgfritt med fase (grader) og invertering. */
export function renderWave(
  w: Waveform,
  cycles: number,
  n: number,
  phaseDeg = 0,
  inverted = false,
): Float32Array {
  const count = Math.max(0, Math.floor(n));
  const out = new Float32Array(count + 1);
  const sign = inverted ? -1 : 1;
  for (let i = 0; i <= count; i++) {
    out[i] =
      w === 'noise'
        ? sign * hashNoise(i + 1)
        : waveSample(w, count === 0 ? 0 : (i / count) * cycles, phaseDeg, inverted);
  }
  return out;
}

/** Antall harmoniske i PeriodicWave-ene motoren bygger (fast, uavhengig av frekvens). */
export const WAVE_HARMONICS = 256;

/**
 * Sinusrekke-koeffisienter b[n] (n = 0..harmonics) slik at
 * Σ b[n]·sin(2π n p) ≈ waveSample(w, p) – samme fortegn/startpunkt som waveSample.
 * Støy har ingen rekke (kun nuller).
 */
export function fourierSine(w: Waveform, harmonics = WAVE_HARMONICS): Float32Array {
  const b = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) {
    switch (w) {
      case 'sine':
        b[n] = n === 1 ? 1 : 0;
        break;
      case 'square':
        b[n] = n % 2 === 1 ? 4 / (n * Math.PI) : 0;
        break;
      case 'sawtooth':
        b[n] = ((n % 2 === 1 ? 1 : -1) * 2) / (n * Math.PI);
        break;
      case 'triangle':
        b[n] = n % 2 === 1 ? ((n % 4 === 1 ? 1 : -1) * 8) / (Math.PI * Math.PI * n * n) : 0;
        break;
      case 'noise':
        break;
    }
  }
  return b;
}

/**
 * Koeffisienter til `createPeriodicWave(real, imag, { disableNormalization: true })` for
 * bølgeformen forskjøvet `phaseCycles` perioder: harmonisk n roteres n·φ, dvs.
 * b·sin(n(ωt) + nφ) = b·cos(nφ)·sin(nωt) + b·sin(nφ)·cos(nωt).
 */
export function periodicWaveCoefficients(
  w: Waveform,
  phaseCycles: number,
  harmonics = WAVE_HARMONICS,
): { real: Float32Array; imag: Float32Array } {
  const b = fourierSine(w, harmonics);
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  const p = phaseCycles - Math.floor(phaseCycles);
  const theta = 2 * Math.PI * p;
  for (let n = 1; n <= harmonics; n++) {
    if (b[n] === 0) continue;
    real[n] = b[n] * Math.sin(n * theta);
    imag[n] = b[n] * Math.cos(n * theta);
  }
  return { real, imag };
}

/** Solo-regel: finnes solo → kun solo-kanaler som ikke er muted; ellers alle som ikke er muted. */
export function audibleChannels(channels: ChannelState[]): ChannelState[] {
  const anySolo = channels.some((c) => c.solo);
  return channels.filter((c) => !c.muted && (!anySolo || c.solo));
}

/** Grense for når to toner oppfattes som svevning (Hz). */
export const BEAT_MAX_HZ = 20;

export interface BeatInfo {
  kind: 'beat' | 'diff' | 'single' | 'none';
  hz: number | null;
  text: string;
}

/**
 * Beskriver det som høres: svevning (nærmeste tonepar ≤ 20 Hz fra hverandre),
 * differanse (nærmeste par lenger fra hverandre), én tone, eller ingenting.
 * Kun hørbare, ikke-støy-kanaler med nivå > 0 teller.
 */
export function beatInfo(channels: ChannelState[]): BeatInfo {
  const freqs = [
    ...new Set(
      audibleChannels(channels)
        .filter((c) => c.level > 0 && c.waveform !== 'noise' && Number.isFinite(c.frequency))
        .map((c) => c.frequency),
    ),
  ].sort((a, b) => a - b);

  if (freqs.length === 0) return { kind: 'none', hz: null, text: '—' };
  if (freqs.length === 1) return { kind: 'single', hz: freqs[0], text: formatHzUnit(freqs[0]) };

  let d = Infinity;
  for (let i = 1; i < freqs.length; i++) d = Math.min(d, freqs[i] - freqs[i - 1]);
  d = Math.round(d * 100) / 100;

  if (d <= BEAT_MAX_HZ) return { kind: 'beat', hz: d, text: `Svevning ${formatHzUnit(d)}` };
  return { kind: 'diff', hz: d, text: `Differanse ${formatHzUnit(d)}` };
}
