// Ren tilstandslogikk for svev·spor (uten runes/Web Audio) – brukes av spor.svelte.ts og testes direkte.
// Alle handlinger muterer `state` på stedet, slik at de virker både på vanlige objekter og $state-proxyer.
import { A4_OPTIONS, DEFAULT_A4 } from './note';
import {
  DEFAULT_TIME_PER_DIV,
  DEFAULT_Y_PER_DIV,
  DIVS_X,
  DIVS_Y,
  GAIN_MAX,
  GAIN_MIN,
  snapToStep,
  stepBy,
  TIME_STEPS,
  Y_STEPS,
} from './dsp';
import { defaultFilterSettings, FILTER_FREQ_MIN, type FilterBand, type FilterSettings, type FilterSlope } from './filter';
import { isHarmonicRef, type HarmonicRef } from './harmonics';
import type { AutosetResult, Edge, SourceId, SourceMode, View } from './types';

export const STORAGE_KEY = 'svev.spor.v1';

export interface TraceState {
  gain: number;
  visible: boolean;
}

export interface CursorState {
  enabled: boolean;
  /** Vertikale markører: ruter fra venstre kant (0–10). */
  t1: number;
  t2: number;
  /** Horisontale markører: ruter fra midtlinjen (−4 … 4, opp = positiv). */
  v1: number;
  v2: number;
}

export interface TriggerState {
  source: SourceId;
  /** I råe signalenheter (full skala, før gain): −1 … 1. Tegnes ved level · gain / yPerDiv ruter. */
  level: number;
  edge: Edge;
}

export interface SporState {
  sources: { mic: { enabled: boolean; deviceId: string | null }; klang: { enabled: boolean } };
  traces: { mic: TraceState; klang: TraceState };
  timePerDiv: number;
  yPerDiv: number;
  trigger: TriggerState;
  hold: boolean;
  view: View;
  cursors: CursorState;
  /** Lav-/høypassfilter per kilde (brukes på samplene når de kommer inn, før ringbufferen). */
  filters: Record<SourceId, FilterSettings>;
  /** Referansekurve for overtoner i spekteret (tillegg; gamle data → 'ingen'). */
  spectrumRef: HarmonicRef;
  /** Tunerens referanse: A4 i Hz (tillegg; gamle data → 440). */
  tunerA4: number;
  /** Gjennomsnitt over flere målinger i spekteret (tillegg; gamle data → på). */
  spectrumAvg: boolean;
  /** Vis Nyquist-grensen i spekteret (tillegg; gamle data → på). */
  spectrumNyquist: boolean;
}

/**
 * Øvre grense for lagret knekkfrekvens. Den faktiske grensen er 0,45 · samplerate, som klemmes i
 * DSP-en (filter.ts) når samplerate er kjent (19,8 kHz ved 44,1 kHz, 21,6 kHz ved 48 kHz).
 */
export const FILTER_FREQ_MAX = 20000;

export const SOURCE_COLORS: Record<SourceId, string> = { klang: '#4BE39B', mic: '#7DD3FC' };
export const SOURCE_LABELS: Record<SourceId, string> = { klang: 'klang', mic: 'Mikrofon' };

const T_MAX = DIVS_X;
const V_MAX = DIVS_Y / 2;

export function defaultState(): SporState {
  return {
    sources: { mic: { enabled: false, deviceId: null }, klang: { enabled: true } },
    traces: { mic: { gain: 1, visible: true }, klang: { gain: 1, visible: true } },
    timePerDiv: DEFAULT_TIME_PER_DIV,
    yPerDiv: DEFAULT_Y_PER_DIV,
    trigger: { source: 'klang', level: 0, edge: 'rising' },
    hold: false,
    view: 'tid',
    cursors: { enabled: false, t1: 3, t2: 7, v1: 2, v2: -2 },
    filters: { mic: defaultFilterSettings(), klang: defaultFilterSettings() },
    spectrumRef: 'ingen',
    tunerA4: DEFAULT_A4,
    spectrumAvg: true,
    spectrumNyquist: true,
  };
}

// ── hjelpere ──

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is SourceId => v === 'mic' || v === 'klang';

export const clampGain = (g: number): number => (isNum(g) ? clamp(g, GAIN_MIN, GAIN_MAX) : 1);
export const clampLevel = (v: number): number => (isNum(v) ? clamp(v, -1, 1) : 0);

export const clampFilterFreq = (f: number, fallback: number): number =>
  isNum(f) && f > 0 ? clamp(f, FILTER_FREQ_MIN, FILTER_FREQ_MAX) : fallback;

export const otherSource = (id: SourceId): SourceId => (id === 'mic' ? 'klang' : 'mic');

/** Kildevalget som UI viser: «Mikrofon», «klang» eller «Begge». */
export function sourceMode(state: SporState): SourceMode {
  const m = state.sources.mic.enabled;
  const k = state.sources.klang.enabled;
  return m && k ? 'begge' : m ? 'mic' : 'klang';
}

/** Kildene som er slått på (klang først). */
export function enabledSources(state: SporState): SourceId[] {
  const out: SourceId[] = [];
  if (state.sources.klang.enabled) out.push('klang');
  if (state.sources.mic.enabled) out.push('mic');
  return out;
}

/** Triggerkilden hvis den er på, ellers den andre. */
export function effectiveTriggerSource(state: SporState): SourceId {
  const t = state.trigger.source;
  return state.sources[t].enabled ? t : otherSource(t);
}

/** Etter endring i kildevalg: minst én kilde på, trigger på en aktiv kilde. */
function normalizeSources(state: SporState): void {
  if (!state.sources.mic.enabled && !state.sources.klang.enabled) state.sources.klang.enabled = true;
  if (!state.sources[state.trigger.source].enabled) state.trigger.source = otherSource(state.trigger.source);
}

// ── handlinger ──

/** ±1 = ett 1–2–5-trinn opp/ned; ellers verdi i sekunder (snappes). `asValue` tvinger verdi. */
export function setTimePerDiv(state: SporState, x: number, asValue = false): void {
  if (!isNum(x)) return;
  state.timePerDiv =
    !asValue && (x === 1 || x === -1) ? stepBy(TIME_STEPS, state.timePerDiv, x) : snapToStep(TIME_STEPS, x);
}

/** ±1 = ett trinn; ellers verdi (snappes). Bruk `asValue = true` for å sette nøyaktig 1. */
export function setYPerDiv(state: SporState, x: number, asValue = false): void {
  if (!isNum(x)) return;
  state.yPerDiv = !asValue && (x === 1 || x === -1) ? stepBy(Y_STEPS, state.yPerDiv, x) : snapToStep(Y_STEPS, x);
}

export function setGain(state: SporState, id: SourceId, g: number): void {
  if (!isId(id) || !isNum(g)) return;
  state.traces[id].gain = clampGain(g);
}

export function setTraceVisible(state: SporState, id: SourceId, visible: boolean): void {
  if (!isId(id)) return;
  state.traces[id].visible = visible;
}

export function setTrigger(state: SporState, partial: Partial<TriggerState>): void {
  if (partial.level !== undefined && isNum(partial.level)) state.trigger.level = clampLevel(partial.level);
  if (partial.edge === 'rising' || partial.edge === 'falling') state.trigger.edge = partial.edge;
  if (isId(partial.source)) state.trigger.source = partial.source;
}

export function toggleHold(state: SporState): void {
  state.hold = !state.hold;
}

export function setView(state: SporState, v: View): void {
  if (v === 'tid' || v === 'spekter') state.view = v;
}

export function setCursors(state: SporState, partial: Partial<CursorState>): void {
  const c = state.cursors;
  if (typeof partial.enabled === 'boolean') c.enabled = partial.enabled;
  if (isNum(partial.t1)) c.t1 = clamp(partial.t1, 0, T_MAX);
  if (isNum(partial.t2)) c.t2 = clamp(partial.t2, 0, T_MAX);
  if (isNum(partial.v1)) c.v1 = clamp(partial.v1, -V_MAX, V_MAX);
  if (isNum(partial.v2)) c.v2 = clamp(partial.v2, -V_MAX, V_MAX);
}

/** Endrer LP eller HP for kilden `id` (av/på og/eller knekkfrekvens, klemt til 10 Hz – 20 kHz). */
export function setFilter(state: SporState, id: SourceId, kind: 'lp' | 'hp', partial: Partial<FilterBand>): void {
  if (!isId(id) || (kind !== 'lp' && kind !== 'hp') || !isObj(partial)) return;
  const band = state.filters[id][kind];
  if (typeof partial.on === 'boolean') band.on = partial.on;
  if (partial.freq !== undefined) band.freq = clampFilterFreq(partial.freq, band.freq);
}

export function setFilterSlope(state: SporState, id: SourceId, slope: FilterSlope): void {
  if (!isId(id) || (slope !== 12 && slope !== 24)) return;
  state.filters[id].slope = slope;
}

export function setTunerA4(state: SporState, a4: number): void {
  if (A4_OPTIONS.includes(a4)) state.tunerA4 = a4;
}

export function toggleSpectrumAvg(state: SporState): void {
  state.spectrumAvg = !state.spectrumAvg;
}

export function toggleSpectrumNyquist(state: SporState): void {
  state.spectrumNyquist = !state.spectrumNyquist;
}

export function setSpectrumRef(state: SporState, ref: HarmonicRef): void {
  if (isHarmonicRef(ref)) state.spectrumRef = ref;
}

/** Slår en kilde av/på. Den siste kilden kan ikke slås av. */
export function toggleSource(state: SporState, id: SourceId): void {
  if (!isId(id)) return;
  const s = state.sources[id];
  if (s.enabled && !state.sources[otherSource(id)].enabled) return;
  s.enabled = !s.enabled;
  normalizeSources(state);
}

export function setSourceMode(state: SporState, mode: SourceMode): void {
  if (mode !== 'mic' && mode !== 'klang' && mode !== 'begge') return;
  state.sources.mic.enabled = mode !== 'klang';
  state.sources.klang.enabled = mode !== 'mic';
  normalizeSources(state);
}

export function setDevice(state: SporState, id: string | null): void {
  state.sources.mic.deviceId = typeof id === 'string' && id !== '' ? id : null;
}

/** Bruker autoset-resultat: tid, y-skala og triggernivå fra triggerkilden, gain for sporet `id`. */
export function applyAutoset(state: SporState, id: SourceId, r: AutosetResult, isTriggerSource = true): void {
  if (isTriggerSource) {
    state.timePerDiv = snapToStep(TIME_STEPS, r.timePerDiv);
    state.yPerDiv = snapToStep(Y_STEPS, r.yPerDiv);
    state.trigger.level = clampLevel(r.triggerLevel);
  }
  state.traces[id].gain = clampGain(r.gain);
}

/** Tilbake til standard; kildevalg og inngangsenhet beholdes. */
export function reset(state: SporState): void {
  const d = defaultState();
  state.traces = d.traces;
  state.timePerDiv = d.timePerDiv;
  state.yPerDiv = d.yPerDiv;
  state.trigger = { ...d.trigger, source: state.trigger.source };
  state.hold = false;
  state.view = d.view;
  state.cursors = d.cursors;
  state.filters = d.filters;
  state.spectrumRef = d.spectrumRef;
  state.spectrumAvg = d.spectrumAvg;
  state.spectrumNyquist = d.spectrumNyquist;
  normalizeSources(state);
}

// ── persistens ──

/** `hold` lagres ikke (alltid LIVE ved oppstart). */
export function serialize(state: SporState): string {
  const { hold: _hold, ...rest } = state;
  return JSON.stringify(rest);
}

/** Validerer innlest JSON felt for felt; ugyldige felt får standardverdi. */
export function deserialize(raw: string | null | undefined): SporState {
  const s = defaultState();
  if (!raw) return s;
  let d: unknown;
  try {
    d = JSON.parse(raw);
  } catch {
    return s;
  }
  if (!isObj(d)) return s;

  if (isObj(d.sources)) {
    const { mic, klang } = d.sources;
    if (isObj(mic)) {
      if (typeof mic.enabled === 'boolean') s.sources.mic.enabled = mic.enabled;
      if (typeof mic.deviceId === 'string' && mic.deviceId !== '') s.sources.mic.deviceId = mic.deviceId;
    }
    if (isObj(klang) && typeof klang.enabled === 'boolean') s.sources.klang.enabled = klang.enabled;
  }
  if (isObj(d.traces)) {
    for (const id of ['mic', 'klang'] as const) {
      const t = d.traces[id];
      if (!isObj(t)) continue;
      if (isNum(t.gain)) s.traces[id].gain = clampGain(t.gain);
      if (typeof t.visible === 'boolean') s.traces[id].visible = t.visible;
    }
  }
  if (isNum(d.timePerDiv) && d.timePerDiv > 0) s.timePerDiv = snapToStep(TIME_STEPS, d.timePerDiv);
  if (isNum(d.yPerDiv) && d.yPerDiv > 0) s.yPerDiv = snapToStep(Y_STEPS, d.yPerDiv);
  if (isObj(d.trigger)) setTrigger(s, d.trigger as Partial<TriggerState>);
  if (d.view === 'tid' || d.view === 'spekter') s.view = d.view;
  if (isObj(d.cursors)) setCursors(s, d.cursors as Partial<CursorState>);
  if (isObj(d.filters)) {
    for (const id of ['mic', 'klang'] as const) {
      const f = d.filters[id];
      if (!isObj(f)) continue;
      for (const kind of ['lp', 'hp'] as const) {
        if (isObj(f[kind])) setFilter(s, id, kind, f[kind] as Partial<FilterBand>);
      }
      if (f.slope === 12 || f.slope === 24) s.filters[id].slope = f.slope;
    }
  }
  if (isHarmonicRef(d.spectrumRef)) s.spectrumRef = d.spectrumRef;
  if (isNum(d.tunerA4)) setTunerA4(s, d.tunerA4);
  if (typeof d.spectrumAvg === 'boolean') s.spectrumAvg = d.spectrumAvg;
  if (typeof d.spectrumNyquist === 'boolean') s.spectrumNyquist = d.spectrumNyquist;
  normalizeSources(s);
  return s;
}

/** Minimal Storage-type, slik at tester kan sende inn egen implementasjon. */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function loadState(storage: KeyValueStorage | null): SporState {
  if (!storage) return defaultState();
  try {
    return deserialize(storage.getItem(STORAGE_KEY));
  } catch {
    return defaultState();
  }
}

export function saveState(storage: KeyValueStorage | null, state: SporState): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, serialize(state));
  } catch {
    /* kvote/privat modus – ignorer */
  }
}

/** localStorage hvis tilgjengelig (ikke i Node / blokkert). */
export function browserStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
