// Lavpass- og høypassfilter for spor: 2. ordens biquad (RBJ Audio EQ Cookbook) med Butterworth-Q,
// og 4. ordens Butterworth (24 dB/okt) som to kaskaderte biquads. Ren DSP – ingen Web Audio.
//
// Filteret er kontinuerlig: tilstanden (z1/z2) bevares mellom blokker, slik at blokkvis filtrering gir
// samme resultat som å filtrere alt i én blokk. Ved endret frekvens byttes bare koeffisientene
// (transponert direkte form II tåler det uten store hopp); ved av/på, endret flanke eller samplerate
// nullstilles tilstanden.

export type FilterKind = 'lp' | 'hp';
export type FilterSlope = 12 | 24;

export interface FilterBand {
  on: boolean;
  /** Knekkfrekvens (−3 dB) i Hz. */
  freq: number;
}

export interface FilterSettings {
  lp: FilterBand;
  hp: FilterBand;
  slope: FilterSlope;
}

/** Laveste tillatte knekkfrekvens (Hz). */
export const FILTER_FREQ_MIN = 10;
/** Øvre grense som andel av samplerate (holder god avstand til Nyquist). */
export const FILTER_NYQUIST_FRACTION = 0.45;

/** Q for 2. ordens Butterworth. */
export const Q_BUTTER_2 = Math.SQRT1_2;
/** Q-verdier for 4. ordens Butterworth (to seksjoner): 1 / (2·cos(π/8)) og 1 / (2·cos(3π/8)). */
export const Q_BUTTER_4: readonly [number, number] = [1 / (2 * Math.cos(Math.PI / 8)), 1 / (2 * Math.cos((3 * Math.PI) / 8))];

/** Klemmer knekkfrekvensen til [10 Hz, 0,45 · samplerate] (bare nedre grense hvis samplerate er ukjent). */
export function clampFilterFreq(freq: number, sampleRate = 0): number {
  const hi = sampleRate > 0 ? FILTER_NYQUIST_FRACTION * sampleRate : Infinity;
  if (!Number.isFinite(freq)) return FILTER_FREQ_MIN;
  return Math.min(hi, Math.max(FILTER_FREQ_MIN, freq));
}

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ-koeffisienter (normalisert med a0) for lavpass/høypass. */
export function biquadCoeffs(kind: FilterKind, freq: number, sampleRate: number, q = Q_BUTTER_2): BiquadCoeffs {
  const f = clampFilterFreq(freq, sampleRate);
  const w0 = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const k = kind === 'lp' ? (1 - cos) / 2 : (1 + cos) / 2;
  return {
    b0: k / a0,
    b1: (kind === 'lp' ? 2 * k : -2 * k) / a0,
    b2: k / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** |H(e^jω)| i dB for én biquad. */
export function biquadMagnitudeDb(c: BiquadCoeffs, f: number, sampleRate: number): number {
  const w = (2 * Math.PI * f) / sampleRate;
  const c1 = Math.cos(w);
  const s1 = Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = Math.sin(2 * w);
  const nr = c.b0 + c.b1 * c1 + c.b2 * c2;
  const ni = -(c.b1 * s1 + c.b2 * s2);
  const dr = 1 + c.a1 * c1 + c.a2 * c2;
  const di = -(c.a1 * s1 + c.a2 * s2);
  const num = nr * nr + ni * ni;
  const den = dr * dr + di * di;
  if (num <= 0) return -Infinity;
  return 10 * Math.log10(num / den);
}

/** Én biquad-seksjon (transponert direkte form II, tilstand i float64). */
export class Biquad {
  c: BiquadCoeffs;
  private z1 = 0;
  private z2 = 0;

  constructor(c: BiquadCoeffs) {
    this.c = c;
  }

  setCoeffs(c: BiquadCoeffs): void {
    this.c = c;
  }

  reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }

  /** Filtrerer `input` inn i `out` (kan være samme array). */
  process(input: ArrayLike<number>, out: Float32Array | number[], n = input.length): void {
    const { b0, b1, b2, a1, a2 } = this.c;
    let z1 = this.z1;
    let z2 = this.z2;
    for (let i = 0; i < n; i++) {
      const x = input[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      out[i] = y;
    }
    // denormaler/ustabilitet (skal ikke skje) → nullstill i stedet for å spre NaN
    if (!Number.isFinite(z1) || !Number.isFinite(z2)) {
      z1 = 0;
      z2 = 0;
    }
    this.z1 = Math.abs(z1) < 1e-30 ? 0 : z1;
    this.z2 = Math.abs(z2) < 1e-30 ? 0 : z2;
  }
}

/** Q-verdiene for seksjonene ved gitt flanke. */
export function sectionQs(slope: FilterSlope): readonly number[] {
  return slope === 24 ? Q_BUTTER_4 : [Q_BUTTER_2];
}

/**
 * Samlet frekvensrespons (dB) for innstillingene ved frekvens f. 0 dB i passbåndet;
 * filtre som er av bidrar ikke.
 */
export function magnitudeDb(settings: FilterSettings, f: number, sampleRate: number): number {
  if (!(sampleRate > 0) || !(f > 0)) return 0;
  let db = 0;
  for (const kind of ['hp', 'lp'] as const) {
    const band = settings[kind];
    if (!band.on) continue;
    for (const q of sectionQs(settings.slope)) {
      db += biquadMagnitudeDb(biquadCoeffs(kind, band.freq, sampleRate, q), f, sampleRate);
    }
  }
  return db;
}

export function filterActive(s: FilterSettings): boolean {
  return s.lp.on || s.hp.on;
}

export function cloneFilterSettings(s: FilterSettings): FilterSettings {
  return { lp: { ...s.lp }, hp: { ...s.hp }, slope: s.slope };
}

export function defaultFilterSettings(): FilterSettings {
  return { lp: { on: false, freq: 2000 }, hp: { on: false, freq: 100 }, slope: 12 };
}

/**
 * HP + LP-kjede for én kilde. `process` tar blokker i den rekkefølgen de kommer og husker tilstand.
 * Samplerate oppgis per blokk; endres den, beregnes koeffisientene på nytt og tilstanden nullstilles.
 */
export class FilterChain {
  private settings: FilterSettings = defaultFilterSettings();
  private sr = 0;
  private sections: Record<FilterKind, Biquad[]> = { lp: [], hp: [] };

  constructor(settings?: FilterSettings) {
    if (settings) this.settings = cloneFilterSettings(settings);
  }

  get active(): boolean {
    return filterActive(this.settings);
  }

  get current(): FilterSettings {
    return cloneFilterSettings(this.settings);
  }

  /**
   * Nye innstillinger. Returnerer true hvis noe faktisk endret seg (for å vite om buffere skal tømmes).
   * Frekvensendring: bare nye koeffisienter. Av/på eller flanke: nullstiller det berørte filteret.
   */
  set(next: FilterSettings): boolean {
    const prev = this.settings;
    const n = cloneFilterSettings(next);
    let changed = false;
    for (const kind of ['lp', 'hp'] as const) {
      const a = prev[kind];
      const b = n[kind];
      const onChanged = a.on !== b.on;
      const slopeChanged = prev.slope !== n.slope;
      const freqChanged = a.freq !== b.freq;
      if (onChanged || (b.on && (slopeChanged || freqChanged))) changed = true;
      if (!this.sr) continue;
      if (onChanged || slopeChanged) this.sections[kind] = this.build(kind, b, n.slope);
      else if (freqChanged) {
        const qs = sectionQs(n.slope);
        this.sections[kind].forEach((s, i) => s.setCoeffs(biquadCoeffs(kind, b.freq, this.sr, qs[i])));
      }
    }
    this.settings = n;
    return changed;
  }

  reset(): void {
    for (const kind of ['lp', 'hp'] as const) for (const s of this.sections[kind]) s.reset();
  }

  /** Respons (dB) for gjeldende innstillinger. Uten oppgitt samplerate brukes den siste blokkens. */
  magnitudeDb(f: number, sampleRate = this.sr): number {
    return magnitudeDb(this.settings, f, sampleRate);
  }

  private build(kind: FilterKind, band: FilterBand, slope: FilterSlope): Biquad[] {
    if (!band.on || !this.sr) return [];
    return sectionQs(slope).map((q) => new Biquad(biquadCoeffs(kind, band.freq, this.sr, q)));
  }

  private setSampleRate(sr: number): void {
    this.sr = sr;
    this.sections = {
      hp: this.build('hp', this.settings.hp, this.settings.slope),
      lp: this.build('lp', this.settings.lp, this.settings.slope),
    };
  }

  /**
   * Filtrerer en blokk. Returnerer `input` uendret når ingen filtre er på; ellers `out`
   * (lages/utvides ved behov – send inn forrige returverdi for å gjenbruke den).
   */
  process(input: Float32Array, sampleRate: number, out?: Float32Array): Float32Array {
    if (!(sampleRate > 0)) return input;
    if (sampleRate !== this.sr) this.setSampleRate(sampleRate);
    if (!this.active) return input;
    const n = input.length;
    const dst = out && out.length >= n ? out.subarray(0, n) : new Float32Array(n);
    let src: ArrayLike<number> = input;
    for (const kind of ['hp', 'lp'] as const) {
      for (const s of this.sections[kind]) {
        s.process(src, dst, n);
        src = dst;
      }
    }
    return dst;
  }
}
