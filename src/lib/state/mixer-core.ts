// Ren mikserlogikk (uten runes/Web Audio) – brukes av mixer.svelte.ts og testes direkte.
// Alle handlinger muterer `state` på stedet, slik at de virker både på vanlige objekter og $state-proxyer.
import { normalizePhase } from '../audio/math';
import {
  FREQ_MAX,
  FREQ_MIN,
  type ChannelState,
  type ChordTuning,
  type MixerState,
  type Preset,
  type VoicingState,
  type Waveform,
} from '../audio/types';

export const STORAGE_KEY = 'svev.klang.v1';

export const WAVEFORMS: readonly Waveform[] = ['sine', 'square', 'sawtooth', 'triangle', 'noise'];

export const CHANNEL_DEFS = [
  { id: 'k1', name: 'K1', color: '#3B82F6' },
  { id: 'k2', name: 'K2', color: '#F59E0B' },
  { id: 'k3', name: 'K3', color: '#A78BFA' },
  { id: 'k4', name: 'K4', color: '#94A3B8' },
] as const;

export const DEFAULT_MASTER_LEVEL = 0.1; // −20 dB
export const DEFAULT_PRESET_ID = 'svevning';

const S = 0.7; // skalering for «Firkant = sum av sinuser»

export const PRESETS: Preset[] = [
  {
    id: 'svevning',
    label: 'Svevning · 440 + 443 Hz',
    channels: [
      { waveform: 'sine', frequency: 440, level: 0.7 },
      { waveform: 'sine', frequency: 443, level: 0.7 },
      { waveform: 'square', frequency: 880, level: 0 },
      { waveform: 'triangle', frequency: 220, level: 0 },
    ],
  },
  {
    id: 'oktav',
    label: 'Oktav · 440 + 880 Hz',
    channels: [
      { waveform: 'sine', frequency: 440, level: 0.7 },
      { waveform: 'sine', frequency: 880, level: 0.7 },
      { waveform: 'square', frequency: 880, level: 0 },
      { waveform: 'triangle', frequency: 220, level: 0 },
    ],
  },
  {
    id: 'firkant',
    label: 'Firkant = sum av sinuser',
    channels: [
      { waveform: 'sine', frequency: 220, level: 1 * S },
      { waveform: 'sine', frequency: 660, level: (1 / 3) * S },
      { waveform: 'sine', frequency: 1100, level: (1 / 5) * S },
      { waveform: 'sine', frequency: 1540, level: (1 / 7) * S },
    ],
  },
  {
    id: 'horselstest',
    label: 'Hørselstest · 1 kHz',
    channels: [
      { waveform: 'sine', frequency: 1000, level: 0.7 },
      { waveform: 'sine', frequency: 443, level: 0 },
      { waveform: 'square', frequency: 880, level: 0 },
      { waveform: 'triangle', frequency: 220, level: 0 },
    ],
  },
  {
    // K1 naiv firkant på 3 520 Hz (A7): 7., 9., 11., 13. … overtone ligger over Nyquist og speiles
    // ned til frekvenser som ikke er n·f (ved 48 kHz bl.a. 2 240 Hz – under grunntonen). Slå «Naiv»
    // av for å høre/se den båndbegrensede firkanten.
    id: 'aliasing',
    label: 'Aliasing · 3,5 kHz',
    channels: [
      { waveform: 'square', frequency: 3520, level: 0.5, naive: true },
      { waveform: 'sine', frequency: 443, level: 0 },
      { waveform: 'square', frequency: 880, level: 0 },
      { waveform: 'triangle', frequency: 220, level: 0 },
    ],
  },
];

// ── hjelpere ──

export const clampFrequency = (hz: number): number =>
  Number.isFinite(hz) ? Math.min(FREQ_MAX, Math.max(FREQ_MIN, Math.round(hz * 100) / 100)) : FREQ_MIN;

export const clampLevel = (g: number): number => (Number.isFinite(g) ? Math.min(1, Math.max(0, g)) : 0);

function channel(state: MixerState, id: string): ChannelState | undefined {
  return state.channels.find((c) => c.id === id);
}

/** Bygger en kanalliste fra et forhåndsvalg (mute/solo/fase/invertering nullstilles). */
function channelsFromPreset(preset: Preset): ChannelState[] {
  const base = PRESETS[0].channels;
  return CHANNEL_DEFS.map((def, i) => {
    const p = { ...base[i], ...preset.channels[i] };
    return {
      ...def,
      waveform: p.waveform ?? 'sine',
      frequency: clampFrequency(p.frequency ?? 440),
      level: clampLevel(p.level ?? 0),
      muted: p.muted ?? false,
      solo: p.solo ?? false,
      phase: normalizePhase(p.phase ?? 0),
      inverted: p.inverted ?? false,
      naive: p.naive ?? false,
    };
  });
}

export function defaultState(): MixerState {
  return {
    channels: channelsFromPreset(PRESETS[0]),
    master: { level: DEFAULT_MASTER_LEVEL, muted: false, speaker: true },
    running: false,
    presetId: DEFAULT_PRESET_ID,
  };
}

// ── handlinger (muterer state, nuller presetId) ──

function edit(state: MixerState, id: string, fn: (c: ChannelState) => void): void {
  const c = channel(state, id);
  if (!c) return;
  fn(c);
  state.presetId = null;
}

export function setWaveform(state: MixerState, id: string, w: Waveform): void {
  if (!WAVEFORMS.includes(w)) return;
  edit(state, id, (c) => (c.waveform = w));
}

export function setFrequency(state: MixerState, id: string, hz: number): void {
  edit(state, id, (c) => (c.frequency = clampFrequency(hz)));
}

export function nudge(state: MixerState, id: string, deltaHz: number): void {
  edit(state, id, (c) => (c.frequency = clampFrequency(c.frequency + deltaHz)));
}

export function octave(state: MixerState, id: string, dir: 1 | -1): void {
  edit(state, id, (c) => (c.frequency = clampFrequency(dir > 0 ? c.frequency * 2 : c.frequency / 2)));
}

export function setLevel(state: MixerState, id: string, g: number): void {
  edit(state, id, (c) => (c.level = clampLevel(g)));
}

export function toggleMute(state: MixerState, id: string): void {
  edit(state, id, (c) => (c.muted = !c.muted));
}

/** Solo er eksklusiv: slås den på for én kanal, slås den av på alle andre. */
export function toggleSolo(state: MixerState, id: string): void {
  edit(state, id, (c) => {
    const on = !c.solo;
    for (const other of state.channels) other.solo = false;
    c.solo = on;
  });
}

/** Fase i grader, normaliseres til 0–359 (heltall). Ikke-endelig verdi ignoreres. */
export function setPhase(state: MixerState, id: string, deg: number): void {
  if (!Number.isFinite(deg)) return;
  edit(state, id, (c) => (c.phase = normalizePhase(deg)));
}

export function toggleInvert(state: MixerState, id: string): void {
  edit(state, id, (c) => (c.inverted = !c.inverted));
}

/** Bølgeformer som har en naiv (ikke båndbegrenset) variant. */
export const NAIVE_WAVEFORMS: readonly Waveform[] = ['square', 'sawtooth', 'triangle'];

/** Naiv/båndbegrenset av/på. Kan settes for alle bølgeformer, men virker bare for firkant/sagtann/trekant. */
export function toggleNaive(state: MixerState, id: string): void {
  edit(state, id, (c) => (c.naive = !c.naive));
}

/**
 * «Synk fase»: endrer ikke tilstanden (fasene er allerede relative til felles referanse) –
 * selve synkroniseringen skjer i motoren (`KlangEngine.syncPhases`). presetId beholdes.
 */
export function syncPhases(_state: MixerState): void {
  /* ingen tilstandsendring */
}

export function setMasterLevel(state: MixerState, g: number): void {
  state.master.level = clampLevel(g);
  state.presetId = null;
}

/** Høyttaler av/på. Av = bare til spor (spor får sum-signalet før master uansett). */
export function toggleSpeaker(state: MixerState): void {
  state.master.speaker = state.master.speaker === false;
}

export function toggleMasterMute(state: MixerState): void {
  state.master.muted = !state.master.muted;
  state.presetId = null;
}

/** Setter kanalene fra forhåndsvalget; master og running beholdes. Returnerer false for ukjent id. */
export function applyPreset(state: MixerState, presetId: string): boolean {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) return false;
  state.channels = channelsFromPreset(preset);
  state.presetId = preset.id;
  return true;
}

/** Tilbake til standardtilstand; running beholdes. */
export function reset(state: MixerState): void {
  const d = defaultState();
  state.channels = d.channels;
  state.master = d.master;
  state.presetId = d.presetId;
}

// ── akkorder og instrumenter (klangfarger) ──

/** Norske tonenavn, indeks 0–11 (B = B♭, H = engelsk B). */
export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B', 'H'] as const;
export const OCTAVES = [2, 3, 4, 5, 6] as const;
export const TUNINGS: readonly ChordTuning[] = ['likesvevende', 'ren'];

export const DEFAULT_VOICING: VoicingState = { note: 0, octave: 4, tuning: 'likesvevende', chord: null, instrument: null };

/** Likesvevende frekvens for tone `note` (0 = C … 11 = H) i `octave` (A4 = `a4`). */
export function noteFreq(note: number, octave: number, a4 = 440): number {
  return a4 * Math.pow(2, (note - 9) / 12 + (octave - 4));
}

/** «A4», «C♯3». */
export function noteLabel(note: number, octave: number): string {
  return `${NOTE_NAMES[((Math.round(note) % 12) + 12) % 12]}${octave}`;
}

export interface ChordType {
  id: string;
  label: string; // i menyen
  symbol: string; // etter tonenavnet: «C-dur», «Csus2», «C7»
  semitones: number[]; // likesvevende intervaller fra grunntonen
  ratios: number[]; // rene frekvensforhold
}

export const CHORD_TYPES: ChordType[] = [
  { id: 'dur', label: 'Dur', symbol: '-dur', semitones: [0, 4, 7], ratios: [1, 5 / 4, 3 / 2] },
  { id: 'moll', label: 'Moll', symbol: '-moll', semitones: [0, 3, 7], ratios: [1, 6 / 5, 3 / 2] },
  { id: 'forminsket', label: 'Forminsket', symbol: '-forminsket', semitones: [0, 3, 6], ratios: [1, 6 / 5, 64 / 45] },
  { id: 'forstorret', label: 'Forstørret', symbol: '-forstørret', semitones: [0, 4, 8], ratios: [1, 5 / 4, 25 / 16] },
  { id: 'sus2', label: 'Sus2', symbol: 'sus2', semitones: [0, 2, 7], ratios: [1, 9 / 8, 3 / 2] },
  { id: 'sus4', label: 'Sus4', symbol: 'sus4', semitones: [0, 5, 7], ratios: [1, 4 / 3, 3 / 2] },
  { id: 'dur7', label: 'Dur 7 (dominant)', symbol: '7', semitones: [0, 4, 7, 10], ratios: [1, 5 / 4, 3 / 2, 7 / 4] },
  { id: 'maj7', label: 'Dur maj7', symbol: 'maj7', semitones: [0, 4, 7, 11], ratios: [1, 5 / 4, 3 / 2, 15 / 8] },
  { id: 'moll7', label: 'Moll 7', symbol: 'm7', semitones: [0, 3, 7, 10], ratios: [1, 6 / 5, 3 / 2, 9 / 5] },
  { id: 'dur-oktav', label: 'Dur med oktav', symbol: '-dur med oktav', semitones: [0, 4, 7, 12], ratios: [1, 5 / 4, 3 / 2, 2] },
  { id: 'kvint', label: 'Kvint («power chord»)', symbol: '-kvint', semitones: [0, 7, 12], ratios: [1, 3 / 2, 2] },
  { id: 'oktav', label: 'Oktav', symbol: ' oktav', semitones: [0, 12], ratios: [1, 2] },
];

export interface InstrumentPartial {
  factor: number; // frekvens = factor · grunntone
  level: number; // før skalering
  waveform?: Waveform; // standard sinus
}

export interface Instrument {
  id: string;
  label: string;
  partials: InstrumentPartial[]; // ≤ 4, indeks = kanal
}

const cents = (c: number) => Math.pow(2, c / 1200);

/** Omtrentlige lærebokverdier for klangfarger (deltoner relativt til grunntonen). */
export const INSTRUMENTS: Instrument[] = [
  {
    id: 'floyte',
    label: 'Fløyte',
    partials: [{ factor: 1, level: 1 }, { factor: 2, level: 0.2 }, { factor: 3, level: 0.08 }, { factor: 1, level: 0.03, waveform: 'noise' }],
  },
  {
    id: 'klarinett',
    label: 'Klarinett',
    partials: [{ factor: 1, level: 1 }, { factor: 3, level: 0.6 }, { factor: 5, level: 0.35 }, { factor: 7, level: 0.2 }],
  },
  {
    id: 'orgel',
    label: 'Orgel',
    partials: [{ factor: 1, level: 0.8 }, { factor: 2, level: 0.6 }, { factor: 3, level: 0.5 }, { factor: 4, level: 0.4 }],
  },
  {
    id: 'fiolin',
    label: 'Fiolin / streng',
    partials: [{ factor: 1, level: 1 }, { factor: 2, level: 0.5 }, { factor: 3, level: 0.33 }, { factor: 4, level: 0.25 }],
  },
  {
    id: 'trompet',
    label: 'Trompet',
    partials: [{ factor: 1, level: 0.7 }, { factor: 2, level: 0.8 }, { factor: 3, level: 0.7 }, { factor: 4, level: 0.5 }],
  },
  {
    id: 'klokke',
    label: 'Klokke',
    partials: [{ factor: 1, level: 1 }, { factor: 2.76, level: 0.6 }, { factor: 5.4, level: 0.4 }, { factor: 8.93, level: 0.25 }],
  },
  {
    id: 'kor',
    label: 'Kor',
    partials: [
      { factor: 1, level: 0.4, waveform: 'sawtooth' },
      { factor: cents(7), level: 0.4, waveform: 'sawtooth' },
      { factor: cents(-9), level: 0.4, waveform: 'sawtooth' },
      { factor: 0.5, level: 0.3 },
    ],
  },
  {
    id: 'manglende-grunntone',
    label: 'Manglende grunntone',
    partials: [{ factor: 2, level: 0.5 }, { factor: 3, level: 0.5 }, { factor: 4, level: 0.5 }, { factor: 5, level: 0.5 }],
  },
];

/** Øvre grense for Σ nivå i instrumentvalg (limiteren tar resten). */
export const INSTRUMENT_LEVEL_SUM = 1.6;
export const CHORD_LEVEL = 0.5;

export interface VoicingRoot {
  note: number;
  octave: number;
}

const isNote = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 11;
const isOctave = (o: unknown): o is number => typeof o === 'number' && (OCTAVES as readonly number[]).includes(o);

/** Fire kanaler: brukte får verdiene, ubrukte nivå 0 (sinus på grunntonen). Fase 0, ikke invertert. */
function voicingChannels(f0: number, parts: Array<{ frequency: number; level: number; waveform?: Waveform }>): ChannelState[] {
  return CHANNEL_DEFS.map((def, i) => {
    const p = parts[i];
    return {
      ...def,
      waveform: p?.waveform ?? 'sine',
      frequency: clampFrequency(p ? p.frequency : f0),
      level: p ? clampLevel(p.level) : 0,
      muted: false,
      solo: false,
      phase: 0,
      inverted: false,
      naive: false,
    };
  });
}

/** Kanaler for akkorden `type` på `root`. Ukjent type → null. */
export function chordPreset(root: VoicingRoot, type: string, tuning: ChordTuning): ChannelState[] | null {
  const t = CHORD_TYPES.find((c) => c.id === type);
  if (!t) return null;
  const f0 = noteFreq(root.note, root.octave);
  const freqs = tuning === 'ren' ? t.ratios.map((r) => f0 * r) : t.semitones.map((st) => f0 * Math.pow(2, st / 12));
  return voicingChannels(
    f0,
    freqs.map((frequency) => ({ frequency, level: CHORD_LEVEL })),
  );
}

/** Kanaler for instrumentet `id` med grunntone `root`. Nivåene skaleres så Σ ≤ 1,6. Ukjent id → null. */
export function instrumentPreset(root: VoicingRoot, id: string): ChannelState[] | null {
  const inst = INSTRUMENTS.find((x) => x.id === id);
  if (!inst) return null;
  const f0 = noteFreq(root.note, root.octave);
  const sum = inst.partials.reduce((s, p) => s + p.level, 0);
  const k = sum > INSTRUMENT_LEVEL_SUM ? INSTRUMENT_LEVEL_SUM / sum : 1;
  return voicingChannels(
    f0,
    inst.partials.map((p) => ({ frequency: f0 * p.factor, level: p.level * k, waveform: p.waveform })),
  );
}

export type VoicingKind = 'akkord' | 'instrument';

export interface VoicingRequest {
  kind: VoicingKind;
  id: string;
  root?: Partial<VoicingRoot>;
  tuning?: ChordTuning;
}

/** Aktivt akkord-/instrumentvalg ut fra presetId, ellers null. */
export function activeVoicing(state: MixerState): { kind: VoicingKind; id: string } | null {
  const m = /^(akkord|instrument):(.+)$/.exec(state.presetId ?? '');
  return m ? { kind: m[1] as VoicingKind, id: m[2] } : null;
}

/** Gjeldende (husket) valg, med standardverdier. */
export function currentVoicing(state: MixerState): VoicingState {
  return { ...DEFAULT_VOICING, ...state.voicing };
}

/**
 * Bruker en akkord eller et instrument: setter kanalene, nullstiller mute/solo/fase/invertering,
 * husker valget og setter presetId = 'akkord:<id>' / 'instrument:<id>'. Ukjent id → false.
 */
export function applyVoicing(state: MixerState, req: VoicingRequest): boolean {
  const v = currentVoicing(state);
  if (req.root && isNote(req.root.note)) v.note = req.root.note;
  if (req.root && isOctave(req.root.octave)) v.octave = req.root.octave;
  if (req.tuning && TUNINGS.includes(req.tuning)) v.tuning = req.tuning;
  const channels =
    req.kind === 'akkord' ? chordPreset(v, req.id, v.tuning) : req.kind === 'instrument' ? instrumentPreset(v, req.id) : null;
  if (!channels) return false;
  if (req.kind === 'akkord') v.chord = req.id;
  else v.instrument = req.id;
  state.channels = channels;
  state.voicing = v;
  state.presetId = `${req.kind}:${req.id}`;
  return true;
}

/**
 * Endrer husket grunntone/oktav/stemming. Er et akkord-/instrumentvalg aktivt, brukes det på nytt
 * (stemming påvirker bare akkorder). Returnerer true hvis kanalene ble satt på nytt.
 */
export function setVoicingRoot(state: MixerState, change: Partial<VoicingRoot> & { tuning?: ChordTuning }): boolean {
  const v = currentVoicing(state);
  if (isNote(change.note)) v.note = change.note;
  if (isOctave(change.octave)) v.octave = change.octave;
  if (change.tuning && TUNINGS.includes(change.tuning)) v.tuning = change.tuning;
  const prev = currentVoicing(state);
  state.voicing = v;
  const active = activeVoicing(state);
  if (!active) return false;
  const rootChanged = v.note !== prev.note || v.octave !== prev.octave;
  const tuningChanged = v.tuning !== prev.tuning;
  if (!rootChanged && !(active.kind === 'akkord' && tuningChanged)) return false;
  return applyVoicing(state, active);
}

/** Visningsnavn for aktivt valg: «C-dur · likesvevende», «Trompet · A3»; ellers null. */
export function voicingTitle(state: MixerState): string | null {
  const a = activeVoicing(state);
  if (!a) return null;
  const v = currentVoicing(state);
  if (a.kind === 'akkord') {
    const t = CHORD_TYPES.find((c) => c.id === a.id);
    return t ? `${NOTE_NAMES[v.note]}${t.symbol} · ${noteLabel(v.note, v.octave)} · ${v.tuning}` : null;
  }
  const inst = INSTRUMENTS.find((x) => x.id === a.id);
  return inst ? `${inst.label} · ${noteLabel(v.note, v.octave)}` : null;
}

function isValidPresetId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  if (PRESETS.some((p) => p.id === id)) return true;
  const m = /^(akkord|instrument):(.+)$/.exec(id);
  if (!m) return false;
  return m[1] === 'akkord' ? CHORD_TYPES.some((c) => c.id === m[2]) : INSTRUMENTS.some((x) => x.id === m[2]);
}

/** Validerer lagret voicing; ugyldig → undefined (resten av tilstanden lastes likevel). */
function parseVoicing(v: unknown): VoicingState | undefined {
  if (!isObj(v)) return undefined;
  if (!isNote(v.note) || !isOctave(v.octave) || !TUNINGS.includes(v.tuning as ChordTuning)) return undefined;
  const chord = typeof v.chord === 'string' && CHORD_TYPES.some((c) => c.id === v.chord) ? v.chord : null;
  const instrument = typeof v.instrument === 'string' && INSTRUMENTS.some((x) => x.id === v.instrument) ? v.instrument : null;
  return { note: v.note, octave: v.octave, tuning: v.tuning as ChordTuning, chord, instrument };
}

// ── persistens ──

type PersistedState = Omit<MixerState, 'running'>;

export function serialize(state: MixerState): string {
  const data: PersistedState = {
    channels: state.channels.map((c) => ({ ...c })),
    master: { ...state.master },
    presetId: state.presetId,
  };
  if (state.voicing) data.voicing = { ...state.voicing };
  return JSON.stringify(data);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validerer innlest JSON. Ugyldig → standardtilstand. `running` er alltid false ved oppstart. */
export function deserialize(raw: string | null | undefined): MixerState {
  const fallback = defaultState();
  if (!raw) return fallback;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return fallback;
  }
  if (!isObj(data) || !Array.isArray(data.channels) || !isObj(data.master)) return fallback;
  if (data.channels.length !== CHANNEL_DEFS.length) return fallback;

  const channels: ChannelState[] = [];
  for (let i = 0; i < CHANNEL_DEFS.length; i++) {
    const c: unknown = data.channels[i];
    const def = CHANNEL_DEFS[i];
    if (!isObj(c) || c.id !== def.id) return fallback;
    if (!WAVEFORMS.includes(c.waveform as Waveform)) return fallback;
    if (!isNum(c.frequency) || !isNum(c.level)) return fallback;
    if (typeof c.muted !== 'boolean' || typeof c.solo !== 'boolean') return fallback;
    channels.push({
      ...def,
      waveform: c.waveform as Waveform,
      frequency: clampFrequency(c.frequency),
      level: clampLevel(c.level),
      muted: c.muted,
      solo: c.solo,
      // nye felt (v1-data uten dem lastes fortsatt)
      phase: isNum(c.phase) ? normalizePhase(c.phase) : 0,
      inverted: typeof c.inverted === 'boolean' ? c.inverted : false,
      naive: typeof c.naive === 'boolean' ? c.naive : false,
    });
  }

  const m = data.master;
  if (!isNum(m.level) || typeof m.muted !== 'boolean') return fallback;
  const presetId = isValidPresetId(data.presetId) ? data.presetId : null;

  const state: MixerState = { channels, master: { level: clampLevel(m.level), muted: m.muted, speaker: m.speaker !== false }, running: false, presetId };
  const voicing = parseVoicing(data.voicing);
  if (voicing) state.voicing = voicing;
  return state;
}

/** Minimal Storage-type, slik at tester kan sende inn egen implementasjon. */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function loadState(storage: KeyValueStorage | null): MixerState {
  if (!storage) return defaultState();
  try {
    return deserialize(storage.getItem(STORAGE_KEY));
  } catch {
    return defaultState();
  }
}

export function saveState(storage: KeyValueStorage | null, state: MixerState): void {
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
