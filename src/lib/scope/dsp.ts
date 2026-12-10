// Rene signalbehandlingsfunksjoner for svev·spor – ingen Web Audio, trygt å teste i Node.
import type { AutosetResult, CursorReadout, Edge, Measurement } from './types';

// ── 1–2–5-trinn ──

/** Alle 1–2–5-verdier i [min, max] (stigende). Verdiene er avrundet for å unngå flyttallsstøy. */
export function niceSteps(min: number, max: number): number[] {
  if (!(min > 0) || !(max >= min)) return [];
  const out: number[] = [];
  const e0 = Math.floor(Math.log10(min)) - 1;
  const e1 = Math.ceil(Math.log10(max)) + 1;
  for (let e = e0; e <= e1; e++) {
    for (const m of [1, 2, 5]) {
      const v = Number((m * 10 ** e).toPrecision(6));
      if (v >= min * (1 - 1e-9) && v <= max * (1 + 1e-9)) out.push(v);
    }
  }
  return out;
}

/** Tid/rute: 10 µs … 100 ms. */
export const TIME_STEPS: readonly number[] = niceSteps(10e-6, 0.1);
/** Y-skala (full skala per rute): 0,01 … 1. */
export const Y_STEPS: readonly number[] = niceSteps(0.01, 1);

/** Indeksen til nærmeste trinn (logaritmisk avstand). */
export function stepIndex(steps: readonly number[], value: number): number {
  if (steps.length === 0) return -1;
  if (!(value > 0)) return 0;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const d = Math.abs(Math.log(value / steps[i]));
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Nærmeste trinn til value. */
export function snapToStep(steps: readonly number[], value: number): number {
  return steps[stepIndex(steps, value)];
}

/** Flytter dir trinn fra nærmeste trinn (klemt til endene). */
export function stepBy(steps: readonly number[], value: number, dir: number): number {
  const i = Math.min(steps.length - 1, Math.max(0, stepIndex(steps, value) + Math.round(dir)));
  return steps[i];
}

// ── trigger ──

/**
 * Første triggerpunkt i [from+1, to): indeks i der buf[i−1] < level ≤ buf[i] (stigende) eller
 * buf[i−1] > level ≥ buf[i] (fallende). Hysterese: flanken må først ha vært under
 * level − hysteresis (stigende) / over level + hysteresis (fallende) etter `from`.
 * Returnerer −1 hvis ingen.
 */
export function findTrigger(
  buf: ArrayLike<number>,
  level: number,
  edge: Edge,
  hysteresis = 0,
  from = 0,
  to = buf.length,
): number {
  return scanTrigger(buf, level, edge, hysteresis, from, to, true);
}

/** Som findTrigger, men returnerer det siste triggerpunktet i området. */
export function findLastTrigger(
  buf: ArrayLike<number>,
  level: number,
  edge: Edge,
  hysteresis = 0,
  from = 0,
  to = buf.length,
): number {
  return scanTrigger(buf, level, edge, hysteresis, from, to, false);
}

function scanTrigger(
  buf: ArrayLike<number>,
  level: number,
  edge: Edge,
  hysteresis: number,
  from: number,
  to: number,
  first: boolean,
): number {
  const h = Math.max(0, hysteresis);
  const lo = Math.max(0, Math.floor(from));
  const hi = Math.min(buf.length, Math.ceil(to));
  const sign = edge === 'rising' ? 1 : -1;
  const lvl = sign * level;
  const arm = lvl - h;
  let armed = false;
  let found = -1;
  for (let i = lo; i < hi; i++) {
    const v = sign * buf[i];
    if (armed && i > lo && sign * buf[i - 1] < lvl && v >= lvl) {
      if (first) return i;
      found = i;
      armed = false;
    }
    if (v < arm || (h === 0 && v < lvl)) armed = true;
  }
  return found;
}

/** Brøkdel (0–1) mellom i−1 og i der signalet krysser level (for subsample-presis trigger). */
export function crossingFraction(buf: ArrayLike<number>, i: number, level: number): number {
  if (i <= 0 || i >= buf.length) return 0;
  const a = buf[i - 1];
  const b = buf[i];
  const d = b - a;
  if (d === 0 || !Number.isFinite(d)) return 0;
  return Math.min(1, Math.max(0, (level - a) / d));
}

// ── FFT ──

const tables = new Map<number, { cos: Float64Array; sin: Float64Array; rev: Uint32Array }>();

function fftTables(n: number) {
  let t = tables.get(n);
  if (!t) {
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    const bits = Math.round(Math.log2(n));
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    t = { cos, sin, rev };
    tables.set(n, t);
  }
  return t;
}

export const isPowerOfTwo = (n: number): boolean => n >= 1 && Number.isInteger(n) && (n & (n - 1)) === 0;

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Kompleks radix-2 FFT på stedet (fremover, e^{−i…}). Lengde må være 2^k. */
export function fftComplex(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (!isPowerOfTwo(n) || im.length !== n) throw new RangeError('FFT-lengde må være 2^k');
  if (n === 1) return;
  const { cos, sin, rev } = fftTables(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = n / size;
    for (let s = 0; s < n; s += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const wr = cos[k];
        const wi = -sin[k];
        const a = s + j;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

export const FFT_MIN_SIZE = 4096;
export const FFT_MAX_SIZE = 16384;
export const FFT_DEFAULT_SIZE = 8192;
/** Gulv for dB-verdier fra fft(). */
export const DB_FLOOR = -200;

/**
 * Magnitudespekter i dB (0 dB = sinus med amplitude 1) av de siste `size` samplene i buf,
 * Hann-vindu, radix-2. Kortere buffer nullpolstres. Returnerer `size/2 + 1` verdier
 * (bin k ↔ k · sampleRate / size Hz, se `fftBinHz`).
 */
export function fft(buf: ArrayLike<number>, size = FFT_DEFAULT_SIZE, out?: Float32Array): Float32Array {
  const n = isPowerOfTwo(size) ? size : nextPowerOfTwo(Math.max(2, size));
  const bins = n / 2 + 1;
  const res = out && out.length >= bins ? out : new Float32Array(bins);
  const len = Math.min(n, buf.length);
  const off = buf.length - len;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let wsum = 0;
  for (let i = 0; i < len; i++) {
    const w = len > 1 ? 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1)) : 1;
    const v = buf[off + i];
    re[i] = Number.isFinite(v) ? v * w : 0;
    wsum += w;
  }
  fftComplex(re, im);
  const scale = wsum > 0 ? 2 / wsum : 0;
  for (let k = 0; k < bins; k++) {
    let mag = Math.hypot(re[k], im[k]) * scale;
    if (k === 0 || k === n / 2) mag /= 2; // DC/Nyquist har ikke speilbin
    res[k] = mag > 0 ? Math.max(DB_FLOOR, 20 * Math.log10(mag)) : DB_FLOOR;
  }
  return res;
}

/** FFT-lengde i spekter-visningen: 16384 gir ≈ 2,9 Hz per bin ved 48 kHz (god oppløsning i bassen). */
export const FFT_SPECTRUM_SIZE = FFT_MAX_SIZE;

/**
 * Glidende gjennomsnitt av effekten (ikke dB) per bin, som på en spektrumanalysator: støygulvet blir
 * roligere uten at nivåene forskyves. `pow` holder tilstanden (lineær effekt) og oppdateres; resultatet
 * skrives som dB til `outDb`. `alpha` = vekt for ny måling (0–1).
 */
export function averageSpectrum(pow: Float32Array, db: ArrayLike<number>, alpha: number, outDb: Float32Array): void {
  const n = Math.min(pow.length, db.length, outDb.length);
  for (let i = 0; i < n; i++) {
    const p = 10 ** (db[i] / 10);
    const v = (pow[i] += alpha * (p - pow[i]));
    outDb[i] = v > 0 ? Math.max(DB_FLOOR, 10 * Math.log10(v)) : DB_FLOOR;
  }
}

/** Hz per bin for en FFT med `size` punkter. */
export const fftBinHz = (size: number, sampleRate: number): number => sampleRate / size;

// ── periode (McLeod / NSDF via FFT-autokorrelasjon) ──

const PITCH_MAX_SAMPLES = 16384;
const MIN_FREQ = 15;
const MIN_CLARITY = 0.5;
const PEAK_THRESHOLD = 0.9;
/** RMS under dette (≈ −100 dBFS) regnes som stillhet. */
export const SILENCE_RMS = 1e-5;

export interface PeriodEstimate {
  /** Periode i sampler (brøk). */
  lag: number;
  /** 0–1: hvor periodisk signalet er (normalisert autokorrelasjon i toppen). */
  clarity: number;
}

/**
 * Finner grunnperioden med normalisert kvadrat-differansefunksjon (NSDF, McLeod–Wyvill),
 * regnet via FFT-autokorrelasjon. Bruker de siste ≤ 16384 samplene. null for stillhet/støy.
 */
export function estimatePeriod(buf: ArrayLike<number>, sampleRate: number): PeriodEstimate | null {
  const N = Math.min(buf.length, PITCH_MAX_SAMPLES);
  if (N < 8 || !(sampleRate > 0)) return null;
  const off = buf.length - N;
  const x = new Float64Array(N);
  let mean = 0;
  for (let i = 0; i < N; i++) {
    const v = buf[off + i];
    x[i] = Number.isFinite(v) ? v : 0;
    mean += x[i];
  }
  mean /= N;
  let energy = 0;
  for (let i = 0; i < N; i++) {
    x[i] -= mean;
    energy += x[i] * x[i];
  }
  if (Math.sqrt(energy / N) < SILENCE_RMS) return null;

  // autokorrelasjon r(k) = Σ x[j]·x[j+k] via FFT (nullpolstret til ≥ 2N)
  const M = nextPowerOfTwo(2 * N);
  const re = new Float64Array(M);
  const im = new Float64Array(M);
  re.set(x);
  fftComplex(re, im);
  for (let i = 0; i < M; i++) {
    re[i] = re[i] * re[i] + im[i] * im[i];
    im[i] = 0;
  }
  fftComplex(re, im); // effektspekteret er reelt og symmetrisk → fremover-FFT = M · invers
  const maxLag = Math.min(Math.floor(N / 2), Math.floor(sampleRate / MIN_FREQ));
  const nsdf = new Float64Array(maxLag + 2);
  let m = 2 * energy;
  for (let k = 0; k <= maxLag + 1 && k < N; k++) {
    if (k > 0) m -= x[k - 1] * x[k - 1] + x[N - k] * x[N - k];
    nsdf[k] = m > 1e-20 ? (2 * (re[k] / M)) / m : 0;
  }

  // positive områder etter første nullgjennomgang; maks i hvert område
  const peaks: number[] = [];
  let k = 1;
  while (k <= maxLag && nsdf[k] > 0) k++;
  while (k <= maxLag) {
    while (k <= maxLag && nsdf[k] <= 0) k++;
    if (k > maxLag) break;
    let best = k;
    while (k <= maxLag && nsdf[k] > 0) {
      if (nsdf[k] > nsdf[best]) best = k;
      k++;
    }
    if (k <= maxLag) peaks.push(best); // forkast område som er kuttet av maxLag
  }
  if (peaks.length === 0) return null;
  let globalMax = 0;
  for (const p of peaks) globalMax = Math.max(globalMax, nsdf[p]);
  let chosen = peaks.find((p) => nsdf[p] >= PEAK_THRESHOLD * globalMax) ?? peaks[0];
  // Hann-spekter (lite lekkasje) regnes bare ut hvis oktavvakten trenger det.
  let spec: Float32Array | null = null;
  const level = (f: number): number => {
    spec ??= fft(x, M);
    const c = Math.round((f * M) / sampleRate);
    let m = DB_FLOOR;
    for (let i = Math.max(0, c - 2); i <= Math.min(spec.length - 1, c + 2); i++) m = Math.max(m, spec[i]);
    return m;
  };
  const maxLevel = (): number => {
    spec ??= fft(x, M);
    let m = DB_FLOOR;
    for (let i = 1; i < spec.length; i++) m = Math.max(m, spec[i]);
    return m;
  };
  chosen = guardOctave(nsdf, chosen, sampleRate, level, maxLevel);
  const first = interpolatePeak(nsdf, chosen);
  const clarity = Math.min(1, first.y);
  if (clarity < MIN_CLARITY) return null;
  let lag = first.x;

  // forfin: følg toppene ved 2, 4, 8 … perioder (feilen deles på multiplumet)
  for (let j = 2; j * lag < maxLag - 1; j *= 2) {
    const c = Math.round(j * lag);
    let b = -1;
    for (let q = Math.max(1, c - 2); q <= Math.min(maxLag - 1, c + 2); q++) if (b < 0 || nsdf[q] > nsdf[b]) b = q;
    if (!(b > 0 && nsdf[b] >= nsdf[b - 1] && nsdf[b] >= nsdf[b + 1])) break;
    const p = interpolatePeak(nsdf, b);
    if (p.y < 0.9 * clarity) break;
    lag = p.x / j;
  }
  return { lag, clarity };
}

/**
 * Oktavvakt (viktig for tuneren). Opp: ved få sampler per periode treffer kantene i en firkant ikke
 * samme sted fra periode til periode, så toppen ved 2 perioder kan vinne. Finnes en topp ved halv
 * periode og nesten ingen energi ved den lave frekvensen (> 30 dB under sterkeste komponent), er
 * grunntonen dobbelt så høy (gjentas, så to oktaver feil også rettes). Ned: se under.
 */
function guardOctave(
  nsdf: Float64Array,
  lag: number,
  sampleRate: number,
  level: (f: number) => number,
  maxLevel: () => number,
): number {
  const start = lag;
  // Opp: høy tone der toppen ved 2 perioder vant, men uten energi ved den lave frekvensen.
  while (lag / 2 >= 2) {
    const b = nearPeak(nsdf, lag / 2);
    if (b < 0 || nsdf[b] < 0.5) break;
    if (level(sampleRate / lag) > maxLevel() - 30) break;
    lag = b;
  }
  if (lag !== start) return lag;
  // Ned: svak grunntone (f.eks. −20 dB). Toppen ved 2 perioder er minst like høy, og det finnes
  // tydelig energi ved halv frekvens (under 26 dB under sterkeste komponent) → en oktav lavere.
  for (;;) {
    const d = nearPeak(nsdf, 2 * lag);
    if (d < 0 || nsdf[d] < 0.97 * nsdf[lag]) break;
    if (level(sampleRate / lag / 2) < maxLevel() - 26) break;
    lag = d;
  }
  return lag;
}

/** Høyeste lokale positive topp i NSDF innenfor ±1 sample fra `x`, ellers −1. */
function nearPeak(nsdf: Float64Array, x: number): number {
  let b = -1;
  for (let q = Math.max(1, Math.floor(x) - 1); q <= Math.min(nsdf.length - 2, Math.ceil(x) + 1); q++) {
    if (nsdf[q] > 0 && nsdf[q] >= nsdf[q - 1] && nsdf[q] >= nsdf[q + 1] && (b < 0 || nsdf[q] > nsdf[b])) b = q;
  }
  return b;
}

/** Parabolsk interpolasjon rundt topp i: posisjon og høyde. */
function interpolatePeak(y: ArrayLike<number>, i: number): { x: number; y: number } {
  if (i <= 0 || i >= y.length - 1) return { x: i, y: y[i] };
  const a = y[i - 1];
  const b = y[i];
  const c = y[i + 1];
  const d = a - 2 * b + c;
  if (d >= 0) return { x: i, y: b };
  const delta = (0.5 * (a - c)) / d;
  return { x: i + delta, y: b - 0.25 * (a - c) * delta };
}

// ── måling ──

const toDb = (v: number): number => (v > 0 ? 20 * Math.log10(v) : -Infinity);

/** Frekvens, periode, topp–topp og nivå (dBFS) for hele bufferen. */
export function measure(buf: ArrayLike<number>, sampleRate: number): Measurement {
  let min = Infinity;
  let max = -Infinity;
  let sq = 0;
  let n = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sq += v * v;
    n++;
  }
  if (n === 0) return { frequency: null, period: null, vpp: 0, rmsDbfs: -Infinity, peakDbfs: -Infinity };
  const rms = Math.sqrt(sq / n);
  const peak = Math.max(Math.abs(min), Math.abs(max));
  const est = estimatePeriod(buf, sampleRate);
  const period = est ? est.lag / sampleRate : null;
  return {
    frequency: period ? 1 / period : null,
    period,
    clarity: est ? est.clarity : null,
    vpp: max - min,
    rmsDbfs: rms < SILENCE_RMS ? -Infinity : toDb(rms),
    peakDbfs: peak < SILENCE_RMS ? -Infinity : toDb(peak),
  };
}

// ── autoset ──

export const DIVS_X = 10;
export const DIVS_Y = 8;
export const GAIN_MIN = 0.1;
export const GAIN_MAX = 100;
export const DEFAULT_TIME_PER_DIV = 1e-3;
export const DEFAULT_Y_PER_DIV = 0.2;
/** Antall perioder autoset prøver å vise på 10 ruter. */
const AUTOSET_PERIODS = 3;
/** Toppen skal fylle ≈ 80 % av 4 ruter (halve skjermhøyden). */
const AUTOSET_FILL = 0.8;

export interface AutosetOptions {
  /** Gjeldende y-skala; gain beregnes mot denne. */
  yPerDiv?: number;
}

const round2 = (v: number): number => Number(v.toPrecision(2));

/**
 * Autokorrelasjonsbasert autoset: tid/rute (1–2–5) slik at ≈ 3 perioder vises, gain slik at toppen
 * fyller ≈ 80 % av 4 ruter, triggernivå midt mellom min og maks (håndterer DC-forskyvning).
 * Stillhet → standardverdier (1 ms/rute, gain 1, nivå 0). Støy → 1 ms/rute, gain fra topp.
 */
export function autoset(buf: ArrayLike<number>, sampleRate: number, opts: AutosetOptions = {}): AutosetResult {
  let yPerDiv = snapToStep(Y_STEPS, opts.yPerDiv ?? DEFAULT_Y_PER_DIV);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const peak = Math.max(Math.abs(min), Math.abs(max));
  if (!Number.isFinite(peak) || max - min < SILENCE_RMS * 2 || !(sampleRate > 0)) {
    return { period: null, timePerDiv: DEFAULT_TIME_PER_DIV, gain: 1, triggerLevel: 0, yPerDiv };
  }
  const est = estimatePeriod(buf, sampleRate);
  const period = est ? est.lag / sampleRate : null;
  const timePerDiv = period ? snapToStep(TIME_STEPS, (AUTOSET_PERIODS * period) / DIVS_X) : DEFAULT_TIME_PER_DIV;

  let gain = (AUTOSET_FILL * (DIVS_Y / 2) * yPerDiv) / peak;
  if (gain > GAIN_MAX || gain < GAIN_MIN) {
    // flytt y-skala så gain havner innenfor
    const clamped = Math.min(GAIN_MAX, Math.max(GAIN_MIN, gain));
    yPerDiv = snapToStep(Y_STEPS, (clamped * peak) / (AUTOSET_FILL * (DIVS_Y / 2)));
    gain = (AUTOSET_FILL * (DIVS_Y / 2) * yPerDiv) / peak;
  }
  gain = Math.min(GAIN_MAX, Math.max(GAIN_MIN, round2(gain)));
  return { period, timePerDiv, gain, triggerLevel: (max + min) / 2, yPerDiv };
}

// ── målemarkører ──

/**
 * Avlesning for to vertikale (t1, t2: ruter fra venstre) og to horisontale (v1, v2: ruter fra
 * midten) markører. `voltsPerDiv` er skjermenheter per rute – del y-skala på sporets gain for å få
 * ΔV i signalenheter.
 */
export function cursorReadout(
  cursors: { t1: number; t2: number; v1: number; v2: number },
  timePerDiv: number,
  voltsPerDiv: number,
): CursorReadout {
  const dt = Math.abs(cursors.t2 - cursors.t1) * timePerDiv;
  return {
    dt,
    frequency: dt > 0 ? 1 / dt : null,
    dv: Math.abs(cursors.v2 - cursors.v1) * voltsPerDiv,
  };
}
