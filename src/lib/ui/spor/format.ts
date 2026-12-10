// Formatering og trinn for spor-UI (bokmål: desimalkomma, ekte minus).

const MINUS = '−';

export function num(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  const s = Math.abs(v).toFixed(digits).replace('.', ',');
  return v < 0 && !/^0(,0*)?$/.test(s) ? MINUS + s : s;
}

/** Rund til «pene» signifikante sifre: 440,2 · 2,27 · 0,62 */
export function sig(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  const mag = Math.floor(Math.log10(Math.abs(v)));
  const d = Math.max(0, Math.min(6, digits - 1 - mag));
  return num(v, d);
}

/** Sekunder → { value, unit } i µs / ms / s. */
export function timeParts(s: number, digits = 3): { value: string; unit: string } {
  if (!Number.isFinite(s) || s <= 0) return { value: '—', unit: 's' };
  if (s < 1e-3) return { value: sig(s * 1e6, digits), unit: 'µs' };
  if (s < 1) return { value: sig(s * 1e3, digits), unit: 'ms' };
  return { value: sig(s, digits), unit: 's' };
}

export function formatTime(s: number, digits = 3): string {
  const p = timeParts(s, digits);
  return `${p.value} ${p.unit}`;
}

/** Hz → { value, unit } i Hz / kHz. */
export function freqParts(hz: number, digits = 4): { value: string; unit: string } {
  if (!Number.isFinite(hz) || hz <= 0) return { value: '—', unit: 'Hz' };
  if (hz >= 1000) return { value: sig(hz / 1000, digits), unit: 'kHz' };
  return { value: sig(hz, digits), unit: 'Hz' };
}

export function formatFreq(hz: number, digits = 4): string {
  const p = freqParts(hz, digits);
  return `${p.value} ${p.unit}`;
}

/** Tid per rute uten desimalstøy: 10 µs, 1 ms, 100 ms. */
export function formatDiv(s: number): string {
  return formatTime(s, 2).replace(/,0+ /, ' ');
}

export function formatGain(g: number): string {
  return `×${sig(g, 2).replace(/,0+$/, '')}`;
}

export function formatDb(db: number, digits = 0): string {
  if (!Number.isFinite(db)) return `${MINUS}∞`;
  return num(db, digits);
}

/** Signert verdi med fortegn for trigger o.l.: «0,00», «−0,25», «+0,10». */
export function signed(v: number, digits = 2): string {
  const s = num(v, digits);
  return v > 0 && s !== num(0, digits) ? `+${s}` : s;
}

// --- 1–2–5-trinn ---
function steps125(from: number, to: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(from)) - 1; e <= Math.ceil(Math.log10(to)) + 1; e++) {
    for (const m of [1, 2, 5]) {
      const v = Number((m * Math.pow(10, e)).toPrecision(3));
      if (v >= from * 0.999 && v <= to * 1.001) out.push(v);
    }
  }
  return out;
}

export const TIME_STEPS = steps125(10e-6, 100e-3); // 10 µs … 100 ms
export const Y_STEPS = steps125(0.01, 1); // 0,01 … 1
export const GAIN_STEPS = steps125(0.1, 100); // ×0,1 … ×100

/** Knekkfrekvenser for −/+ på filtrene (1–2–5): 10 Hz … 20 kHz. Skrevne verdier kan ligge mellom. */
export const FILTER_STEPS = steps125(10, 20000);

/** Filterfrekvens kort: «100 Hz», «35 Hz», «2,0 kHz», «1,25 kHz», «12 kHz». */
export function formatFilterFreq(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) return '—';
  if (hz < 1000) return `${Math.round(hz)} Hz`;
  const k = hz / 1000;
  if (k >= 10) return `${sig(k, 3).replace(/,0+$/, '')} kHz`;
  const d = Math.abs(Math.round(k * 10) - k * 10) < 1e-6 ? 1 : 2;
  return `${num(k, d)} kHz`;
}

/** Tekst i redigeringsfeltet: «2000», «1,25k» → tall uten enhet (Hz). */
export function filterEditText(hz: number): string {
  return hz >= 1000 ? `${sig(hz / 1000, 4).replace(/,?0+$/, '')}k` : String(Math.round(hz));
}

/**
 * Neste trinn over (dir = 1) eller under (dir = −1) den faktiske verdien – også når verdien ligger
 * mellom trinn (f.eks. skrevet inn). Holder seg innenfor listen.
 */
export function stepFrom(steps: readonly number[], v: number, dir: 1 | -1): number {
  if (dir > 0) return steps.find((s) => s > v * 1.001) ?? steps[steps.length - 1];
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i] < v * 0.999) return steps[i];
  return steps[0];
}

export function nearestIndex(steps: readonly number[], v: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const d = Math.abs(Math.log(steps[i]) - Math.log(Math.max(v, 1e-12)));
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

export function stepIn(steps: readonly number[], v: number, dir: 1 | -1): number {
  const i = nearestIndex(steps, v);
  return steps[Math.max(0, Math.min(steps.length - 1, i + dir))];
}

/** Tolker «1 ms», «200µs», «0,5», «2k», «×4». Enhet valgfri; `unit` angir standard (s, ms, µs). */
export function parseNumber(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, '').replace('×', '').replace('x', '').replace('−', '-').replace(',', '.');
  const m = s.match(/^([-+]?(?:\d+(?:\.\d*)?|\.\d+))(µs|us|ms|s|khz|hz|k)?$/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  switch (m[2]) {
    case 'µs':
    case 'us':
      n *= 1e-6;
      break;
    case 'ms':
      n *= 1e-3;
      break;
    case 'k':
    case 'khz':
      n *= 1e3;
      break;
  }
  return Number.isFinite(n) ? n : null;
}

/** Tid per rute fra tekst: et tall uten enhet tolkes som ms. */
export function parseTimeDiv(text: string): number | null {
  const t = text.trim().toLowerCase();
  const n = parseNumber(t);
  if (n === null) return null;
  return /(µs|us|ms|s)$/.test(t.replace(/\s+/g, '')) ? n : n * 1e-3;
}

/** svev-spor-ÅÅÅÅ-MM-DD-hhmmss.png */
export function snapshotFilename(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `svev-spor-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

interface FilterLike {
  lp: { on: boolean; freq: number };
  hp: { on: boolean; freq: number };
  slope: 12 | 24;
}

/** «HP 100 Hz · LP 2,0 kHz · 12 dB/okt» for filtrene som er på; null når ingen er på. */
export function filterSummary(f: FilterLike): string | null {
  const parts: string[] = [];
  if (f.hp.on) parts.push(`HP ${formatFilterFreq(f.hp.freq)}`);
  if (f.lp.on) parts.push(`LP ${formatFilterFreq(f.lp.freq)}`);
  if (parts.length === 0) return null;
  return `${parts.join(' · ')} · ${f.slope} dB/okt`;
}
