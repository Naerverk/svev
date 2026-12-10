// Overtoner (harmoniske) for spekteret i svev·spor: posisjoner n·f og forventede nivåer for
// lærebok-bølgeformer, slik at elevene kan skille signalets overtoner fra forvrengning/aliasing.
// Rene funksjoner – testes i harmonics.test.ts.

export type HarmonicRef = 'ingen' | 'firkant' | 'sagtann' | 'trekant';

export const HARMONIC_REFS: readonly { value: HarmonicRef; label: string; short: string }[] = [
  { value: 'ingen', label: 'Ingen', short: 'Ingen' },
  { value: 'firkant', label: 'Firkant (1/n, odde)', short: 'firkant 1/n, odde' },
  { value: 'sagtann', label: 'Sagtann (1/n)', short: 'sagtann 1/n' },
  { value: 'trekant', label: 'Trekant (1/n², odde)', short: 'trekant 1/n², odde' },
];

export function isHarmonicRef(v: unknown): v is HarmonicRef {
  return v === 'ingen' || v === 'firkant' || v === 'sagtann' || v === 'trekant';
}

/** Øvre grense for markører (spekterets akse viser 20 Hz–20 kHz + området opp til Nyquist). */
export const HARMONIC_F_MAX = 20000;

export interface Harmonic {
  n: number;
  freq: number;
}

/**
 * Harmoniske n·f0 for n = 1, 2, … opp til `fMax` (standard 20 kHz), men aldri over Nyquist
 * (sampleRate/2). Ugyldig grunntone → tom liste. `maxCount` begrenser antallet.
 */
export function harmonicFreqs(f0: number, sampleRate: number, fMax = HARMONIC_F_MAX, maxCount = 1000): Harmonic[] {
  if (!(f0 > 0) || !Number.isFinite(f0)) return [];
  const limit = sampleRate > 0 ? Math.min(fMax, sampleRate / 2) : fMax;
  const out: Harmonic[] = [];
  for (let n = 1; n * f0 <= limit && out.length < maxCount; n++) out.push({ n, freq: n * f0 });
  return out;
}

/**
 * Forventet amplitude for overtone n relativt til grunntonen (lineær, 1 for n = 1):
 * firkant 1/n (kun odde), sagtann 1/n, trekant 1/n² (kun odde). 0 = overtonen finnes ikke.
 * `ingen` → 0 for alle n > 1.
 */
export function expectedAmplitude(ref: HarmonicRef, n: number): number {
  if (!(n >= 1) || !Number.isInteger(n)) return 0;
  if (n === 1) return ref === 'ingen' ? 0 : 1;
  switch (ref) {
    case 'firkant':
      return n % 2 === 1 ? 1 / n : 0;
    case 'sagtann':
      return 1 / n;
    case 'trekant':
      return n % 2 === 1 ? 1 / (n * n) : 0;
    default:
      return 0;
  }
}

/** Forventet nivå i dB relativt til grunntonen (0 dB for n = 1), null når overtonen mangler. */
export function expectedRelDb(ref: HarmonicRef, n: number): number | null {
  const a = expectedAmplitude(ref, n);
  return a > 0 ? 20 * Math.log10(a) : null;
}

/**
 * Forventede nivåer (dBFS) for overtonene, regnet fra målt grunntone-topp `fundamentalDb`.
 * Bare overtoner som finnes i referansen tas med.
 */
export function expectedLevels(
  ref: HarmonicRef,
  harmonics: readonly Harmonic[],
  fundamentalDb: number,
): { n: number; freq: number; db: number }[] {
  if (ref === 'ingen' || !Number.isFinite(fundamentalDb)) return [];
  const out: { n: number; freq: number; db: number }[] = [];
  for (const h of harmonics) {
    const rel = expectedRelDb(ref, h.n);
    if (rel !== null) out.push({ n: h.n, freq: h.freq, db: fundamentalDb + rel });
  }
  return out;
}

/**
 * Høyeste nivå (dB) i spekteret innenfor ±`tolerance`·f (minst ±2 bin) rundt f – brukes for å
 * finne målt grunntone-topp. `db[i]` gjelder frekvens i·binHz. Utenfor spekteret → null.
 */
export function peakNear(db: ArrayLike<number>, binHz: number, f: number, tolerance = 0.03): number | null {
  if (!(binHz > 0) || !(f > 0)) return null;
  const c = f / binHz;
  const w = Math.max(2, c * tolerance);
  const a = Math.max(0, Math.floor(c - w));
  const b = Math.min(db.length - 1, Math.ceil(c + w));
  if (a > b) return null;
  let best = -Infinity;
  for (let i = a; i <= b; i++) if (db[i] > best) best = db[i];
  return Number.isFinite(best) ? best : null;
}

/**
 * Retter opp en oktavfeil i målt grunntone før markørene tegnes. Autokorrelasjonen kan gi
 * halv frekvens når signalet ikke gjentar seg nøyaktig hver periode (typisk naiv firkant med
 * aliasing: samplene gjentar seg først etter flere perioder). Er det ingen tydelig topp ved f
 * eller 3f, men en ved 2f, brukes 2f. Manglende grunntone (topper ved 2f, 3f, 4f …) beholdes,
 * siden 3f da har en topp. «Tydelig» = innenfor `dropDb` fra spekterets høyeste topp.
 */
export function refineFundamental(
  db: ArrayLike<number>,
  binHz: number,
  f: number,
  sampleRate: number,
  dropDb = 40,
): number {
  if (!(f > 0) || !(binHz > 0)) return f;
  let gmax = -Infinity;
  for (let i = 1; i < db.length; i++) if (db[i] > gmax) gmax = db[i];
  if (!Number.isFinite(gmax)) return f;
  const nyq = sampleRate > 0 ? sampleRate / 2 : Infinity;
  const strong = (x: number) => x < nyq && (peakNear(db, binHz, x, 0.01) ?? -Infinity) >= gmax - dropDb;
  return !strong(f) && !strong(3 * f) && strong(2 * f) ? 2 * f : f;
}
