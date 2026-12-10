// Rene hjelpere for UI-laget: faderskala, knappegeometri, tolking av tallinput.

/**
 * Faderskala (posisjon 0–1 ↔ lineær gain). Stykkevis lineær i dB slik at
 * merkene 0 / −6 / −12 / −24 / −∞ står med lik avstand.
 * Nederste segment (−24 dB → −∞) er lineært i gain.
 */
const MARKS_DB = [-24, -12, -6, 0]; // ved posisjon 0.25, 0.5, 0.75, 1
const G24 = Math.pow(10, -24 / 20);

export const FADER_MARKS = ['0', '−6', '−12', '−24', '−∞'];

export function gainToFader(g: number): number {
  if (!(g > 0)) return 0;
  if (g <= G24) return 0.25 * (g / G24);
  const db = Math.min(0, 20 * Math.log10(g));
  for (let i = 0; i < MARKS_DB.length - 1; i++) {
    const a = MARKS_DB[i];
    const b = MARKS_DB[i + 1];
    if (db <= b) return 0.25 * (i + 1) + 0.25 * ((db - a) / (b - a));
  }
  return 1;
}

export function faderToGain(p: number): number {
  const x = Math.min(1, Math.max(0, p));
  if (x <= 0) return 0;
  if (x <= 0.25) return G24 * (x / 0.25);
  const seg = Math.min(2, Math.floor((x - 0.25) / 0.25));
  const a = MARKS_DB[seg];
  const b = MARKS_DB[seg + 1];
  const t = (x - 0.25 * (seg + 1)) / 0.25;
  return Math.pow(10, (a + (b - a) * t) / 20);
}

/** Tolker «440», «1,2k», «1.2 kHz», «261,63 Hz». Gir null ved ugyldig input. */
export function parseHz(text: string): number | null {
  const m = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(',', '.')
    .match(/^(\d+(?:\.\d*)?|\.\d+)(k)?(hz)?$/);
  if (!m) return null;
  const n = parseFloat(m[1]) * (m[2] ? 1000 : 1);
  return Number.isFinite(n) ? n : null;
}

/** Tolker «−6», «-6 dB», «−∞», «0». Gir dB eller null. */
export function parseDb(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, '').replace('−', '-').replace(',', '.').replace(/db$/, '');
  if (s === '-∞' || s === '-inf' || s === '∞') return -Infinity;
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

// --- knappegeometri (viewBox 100×100) ---
const fmt = (n: number) => n.toFixed(2);

export function polar(angleDeg: number, r: number): [number, number] {
  const t = (angleDeg * Math.PI) / 180;
  return [50 + r * Math.cos(t), 50 + r * Math.sin(t)];
}

export function arcPath(a0: number, a1: number, r: number): string {
  const [x0, y0] = polar(a0, r);
  const [x1, y1] = polar(a1, r);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${fmt(x0)} ${fmt(y0)} A${r} ${r} 0 ${large} 1 ${fmt(x1)} ${fmt(y1)}`;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
