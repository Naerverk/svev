// Triggerjustering av rammer for tegning – ren logikk mot ScopeSource, testbar i Node.
import { crossingFraction, DIVS_X, findLastTrigger } from './dsp';
import type { Edge, Frame, ScopeSource } from './types';

/** Triggerpunktet ligger så mange ruter fra venstre skjermkant (resten er etter-trigger). */
export const TRIGGER_DIV = 1;
/** Minste søkevindu for trigger (s) – nok til én periode ned mot 20 Hz. */
const MIN_SEARCH_S = 0.05;

export interface TriggerSettings {
  level: number;
  edge: Edge;
}

/**
 * Tidsankeret for en ramme: tidspunktet (ms, kildens `latestTime`-tidslinje) for venstre
 * skjermkant. Brukes for å vise en annen kilde i samme vindu.
 */
export interface FrameAnchor {
  time: number;
  triggered: boolean;
}

function ensure(out: Float32Array | undefined, n: number): Float32Array {
  return out && out.length >= n ? out : new Float32Array(Math.max(n, 16));
}

/** Leser de siste n samplene inn i data[0..n) med de nyeste til høyre; manglende = NaN. */
function readAligned(src: ScopeSource, data: Float32Array, n: number): number {
  const got = src.readLatest(data, n);
  if (got < n) {
    data.copyWithin(n - got, 0, got);
    data.fill(NaN, 0, n - got);
  }
  return got;
}

/** Hysterese: 5 % av topp–topp i vinduet, minst 0,001. */
function hysteresisFor(data: Float32Array, from: number, to: number): number {
  let min = Infinity;
  let max = -Infinity;
  for (let i = from; i < to; i++) {
    const v = data[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max > min ? Math.max(0.001, 0.05 * (max - min)) : 0.001;
}

/**
 * Triggerjustert ramme fra én kilde: siste flanke som gir plass til hele skjermen. Uten flanke
 * (eller trigger = null) vises de nyeste samplene (frittløpende). null når kilden ikke har data.
 */
export function triggeredFrame(
  src: ScopeSource,
  timePerDiv: number,
  trigger: TriggerSettings | null,
  out?: Float32Array,
): { frame: Frame; anchor: FrameAnchor } | null {
  const sr = src.sampleRate;
  if (!(sr > 0) || src.totalWritten === 0) return null;
  const count = DIVS_X * timePerDiv * sr;
  const pre = (TRIGGER_DIV / DIVS_X) * count;
  const post = count - pre;
  const search = Math.max(count, MIN_SEARCH_S * sr);
  const L = Math.ceil(count + search) + 2;
  const data = ensure(out, L);
  const got = readAligned(src, data, L);

  let start = L - 1 - count; // nyeste sampler (frittløpende)
  let triggered = false;
  if (trigger) {
    const from = Math.max(L - got, Math.ceil(pre) + 1);
    const to = Math.floor(L - 1 - post) + 1;
    if (to > from) {
      const h = hysteresisFor(data, Math.max(0, L - got), L);
      const i = findLastTrigger(data, trigger.level, trigger.edge, h, from, to);
      if (i > 0) {
        const pos = i - 1 + crossingFraction(data, i, trigger.level);
        start = pos - pre;
        triggered = true;
      }
    }
  }
  const ageMs = ((L - 1 - start) / sr) * 1000;
  return {
    frame: { data, start, count, sampleRate: sr, triggered },
    anchor: { time: src.latestTime - ageMs, triggered },
  };
}

/**
 * Viser `src` for samme tidsvindu som `anchor` (fra en annen kilde). Kildene har ulike klokker og
 * leveres i blokker, så justeringen er et anslag (typisk innen noen ms, ikke fasestabil).
 * Mangler tidsinformasjon, vises de nyeste samplene.
 */
export function alignedFrame(
  src: ScopeSource,
  timePerDiv: number,
  anchor: FrameAnchor,
  out?: Float32Array,
): Frame | null {
  const sr = src.sampleRate;
  if (!(sr > 0) || src.totalWritten === 0) return null;
  const count = DIVS_X * timePerDiv * sr;
  const latest = src.latestTime;
  let back = Number.isFinite(latest) && Number.isFinite(anchor.time) ? ((latest - anchor.time) / 1000) * sr : count;
  // utenfor det vi har (eller i fremtiden) → nyeste vindu
  const maxBack = src.totalWritten;
  if (!(back >= count) || back > maxBack) back = count;
  const L = Math.ceil(back) + 2;
  const data = ensure(out, L);
  readAligned(src, data, L);
  return { data, start: L - 1 - back, count, sampleRate: sr, triggered: anchor.triggered };
}
