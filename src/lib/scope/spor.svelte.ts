// Reaktiv spor-store (Svelte 5 runes). Logikken ligger i spor-core.ts, dsp.ts og frame.ts.
// Ingen AudioContext/getUserMedia før startMic() – trygt å importere i Node.
//
// Tegning: les `spor.frame(id, out)` i requestAnimationFrame – ikke via Svelte-reaktivitet.
// Måleverdier: kall `spor.measurements(id)` f.eks. 4 ganger i sekundet.
import type { LinkEnv } from '../link/endpoint';
import { createSporLink, type SporLink } from '../link/spor-link';
import { autoset, cursorReadout, fft, FFT_SPECTRUM_SIZE, fftBinHz, measure } from './dsp';
import { magnitudeDb, type FilterBand, type FilterSlope } from './filter';
import { alignedFrame, triggeredFrame, type FrameAnchor } from './frame';
import type { HarmonicRef } from './harmonics';
import * as core from './spor-core';
import { createKlangSource, createMicSource, MicError, RING_SECONDS, type InputDevice } from './sources';
import type { AutosetResult, CursorReadout, Frame, Measurement, ScopeSource, SourceId, SourceMode, View } from './types';

const SAVE_DELAY_MS = 200;
/** Måleverdier bruker minst så mange sampler (≈ 85 ms ved 48 kHz) selv ved kort tid/rute. */
const MEASURE_MIN = 4096;
/** Autoset analyserer opptil så mange sekunder (≥ 2 perioder ned mot ≈ 15 Hz). */
const AUTO_SECONDS = 0.3;

export type MicStatus = 'av' | 'starter' | 'på' | 'feil';

/** Frosset kopi av en kilde (HOLD). */
function snapshot(src: ScopeSource): ScopeSource | null {
  const sr = src.sampleRate;
  if (!(sr > 0) || src.totalWritten === 0) return null;
  const buf = new Float32Array(Math.min(src.totalWritten, Math.ceil(sr * RING_SECONDS)));
  const n = src.readLatest(buf);
  const data = buf.subarray(0, n);
  const latestTime = src.latestTime;
  return {
    id: src.id,
    sampleRate: sr,
    active: false,
    totalWritten: n,
    latestTime,
    readLatest(out: Float32Array, k = out.length): number {
      const c = Math.min(k, n, out.length);
      out.set(data.subarray(n - c), 0);
      return c;
    },
  };
}

/** LinkEnv uten nettleser (Node/tester): kobler aldri. */
function inertEnv(): LinkEnv {
  return {
    origin: 'http://localhost',
    opener: null,
    open: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    now: () => Date.now(),
  };
}

function createSpor() {
  const storage = core.browserStorage();
  const state = $state<core.SporState>(core.loadState(storage));
  const status = $state<{ mic: MicStatus; micError: string | null }>({ mic: 'av', micError: null });

  const mic = createMicSource({ deviceId: state.sources.mic.deviceId });
  const klang = createKlangSource();
  const link: SporLink = createSporLink(
    (data, sampleRate) => klang.push(data, sampleRate),
    typeof window === 'undefined' ? { env: inertEnv() } : {},
  );
  const sources = { mic, klang } as const;

  // Filtrene ligger i kildene (på inngangen). Ved endring tømmes kildens buffer (se sources.ts);
  // `filterGen` holder trigger-ankerbufferen fra å gjenbruke et anker fra før tømmingen.
  let filterGen = 0;
  function syncFilters(): void {
    for (const id of ['mic', 'klang'] as const) {
      if (sources[id].setFilter($state.snapshot(state.filters[id]))) filterGen++;
    }
  }
  syncFilters();

  mic.onEnded = (err) => {
    status.mic = 'feil';
    status.micError = err.message;
  };

  let held: Record<SourceId, ScopeSource | null> | null = null;
  let holdGen = 0;
  const empty = (id: SourceId): ScopeSource => ({
    id,
    sampleRate: 0,
    active: false,
    totalWritten: 0,
    latestTime: NaN,
    readLatest: () => 0,
  });
  /** Kilden slik den skal vises: frosset kopi under HOLD (tom hvis den ikke hadde data). */
  const view = (id: SourceId): ScopeSource => (held ? (held[id] ?? empty(id)) : sources[id]);
  const hasData = (s: ScopeSource) => s.sampleRate > 0 && s.totalWritten > 0;

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleSave(): void {
    if (!storage) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      core.saveState(storage, state);
    }, SAVE_DELAY_MS);
  }

  function commit(fn: (s: core.SporState) => void): void {
    fn(state);
    scheduleSave();
  }

  // ── mikrofon ──

  async function startMic(): Promise<void> {
    if (!state.sources.mic.enabled) commit((s) => (s.sources.mic.enabled = true));
    if (mic.running) {
      status.mic = 'på';
      return;
    }
    status.mic = 'starter';
    status.micError = null;
    try {
      await mic.start();
      status.mic = 'på';
      // enheten kan ha falt tilbake til systemstandard
      if (mic.deviceId !== state.sources.mic.deviceId) commit((s) => core.setDevice(s, mic.deviceId));
    } catch (err) {
      status.mic = 'feil';
      status.micError = err instanceof MicError ? err.message : 'Kunne ikke starte mikrofonen.';
    }
  }

  async function stopMic(): Promise<void> {
    await mic.stop();
    status.mic = 'av';
  }

  /** Starter/stopper mikrofonen etter kildevalget (kalles fra klikk). */
  function syncMic(): Promise<void> {
    if (state.sources.mic.enabled) return mic.running ? Promise.resolve() : startMic();
    return mic.running || status.mic !== 'av' ? stopMic() : Promise.resolve();
  }

  // ── trigger/ramme ──

  const anchorScratch = { buf: undefined as Float32Array | undefined };
  let anchorCache: { key: string; anchor: FrameAnchor | null } | null = null;

  function triggerSettings() {
    return { level: state.trigger.level, edge: state.trigger.edge };
  }

  /** Tidsanker fra triggerkilden (bufret per nye data/innstillinger). */
  function anchorFor(trig: SourceId): FrameAnchor | null {
    const src = view(trig);
    const key = `${trig}|${src.totalWritten}|${state.timePerDiv}|${state.trigger.level}|${state.trigger.edge}|${holdGen}|${filterGen}`;
    if (anchorCache?.key === key) return anchorCache.anchor;
    const r = triggeredFrame(src, state.timePerDiv, triggerSettings(), anchorScratch.buf);
    if (r) anchorScratch.buf = r.frame.data;
    anchorCache = { key, anchor: r?.anchor ?? null };
    return anchorCache.anchor;
  }

  function frame(id: SourceId, out?: Float32Array): Frame | null {
    if (!state.sources[id].enabled) return null;
    const src = view(id);
    if (!hasData(src)) return null;
    const trig = core.effectiveTriggerSource(state);
    if (trig !== id && state.sources[trig].enabled && hasData(view(trig))) {
      const anchor = anchorFor(trig);
      if (anchor) return alignedFrame(src, state.timePerDiv, anchor, out);
    }
    const r = triggeredFrame(src, state.timePerDiv, triggerSettings(), out);
    if (r && trig === id) {
      anchorCache = {
        key: `${id}|${src.totalWritten}|${state.timePerDiv}|${state.trigger.level}|${state.trigger.edge}|${holdGen}|${filterGen}`,
        anchor: r.anchor,
      };
    }
    return r?.frame ?? null;
  }

  // ── målinger ──

  const measureBufs: Partial<Record<SourceId, Float32Array>> = {};

  function latest(id: SourceId, n: number): { buf: Float32Array; sampleRate: number } | null {
    const src = view(id);
    if (!hasData(src)) return null;
    let b = measureBufs[id];
    if (!b || b.length < n) b = measureBufs[id] = new Float32Array(n);
    const got = src.readLatest(b, n);
    return got > 0 ? { buf: b.subarray(0, got), sampleRate: src.sampleRate } : null;
  }

  function measurements(id: SourceId): Measurement | null {
    if (!state.sources[id].enabled) return null;
    const sr = view(id).sampleRate;
    if (!(sr > 0)) return null;
    const n = Math.min(Math.ceil(sr * 2), Math.max(MEASURE_MIN, Math.ceil(10 * state.timePerDiv * sr * 1.1)));
    const r = latest(id, n);
    return r ? measure(r.buf, r.sampleRate) : null;
  }

  function spectrum(
    id: SourceId,
    size = FFT_SPECTRUM_SIZE,
    out?: Float32Array,
  ): { db: Float32Array; binHz: number; sampleRate: number; size: number } | null {
    if (!state.sources[id].enabled) return null;
    const r = latest(id, size);
    if (!r) return null;
    return { db: fft(r.buf, size, out), binHz: fftBinHz(size, r.sampleRate), sampleRate: r.sampleRate, size };
  }

  function auto(): AutosetResult | null {
    const order = [core.effectiveTriggerSource(state)];
    const other = core.otherSource(order[0]);
    if (state.sources[other].enabled) order.push(other);
    const withData = order.filter((id) => state.sources[id].enabled && hasData(view(id)));
    if (withData.length === 0) return null;
    let result: AutosetResult | null = null;
    withData.forEach((id, i) => {
      const sr = view(id).sampleRate;
      const r = latest(id, Math.min(16384, Math.ceil(sr * AUTO_SECONDS)));
      if (!r) return;
      const a = autoset(r.buf, r.sampleRate, { yPerDiv: state.yPerDiv });
      commit((s) => core.applyAutoset(s, id, a, i === 0));
      if (i === 0) {
        result = a;
        if (id !== state.trigger.source) commit((s) => core.setTrigger(s, { source: id }));
      }
    });
    return result;
  }

  return {
    state,
    sources,
    link,
    /** Mikrofonstatus og feilmelding (norsk) – reaktivt. */
    get micStatus(): MicStatus {
      return status.mic;
    },
    get micError(): string | null {
      return status.micError;
    },
    get sourceMode(): SourceMode {
      return core.sourceMode(state);
    },
    /** Triggerkilden som faktisk brukes (den andre hvis valgt kilde er av). */
    get triggerSource(): SourceId {
      return core.effectiveTriggerSource(state);
    },

    setTimePerDiv: (x: number, asValue = false) => commit((s) => core.setTimePerDiv(s, x, asValue)),
    setYPerDiv: (x: number, asValue = false) => commit((s) => core.setYPerDiv(s, x, asValue)),
    setGain: (id: SourceId, g: number) => commit((s) => core.setGain(s, id, g)),
    setTraceVisible: (id: SourceId, v: boolean) => commit((s) => core.setTraceVisible(s, id, v)),
    setTrigger: (partial: Partial<core.TriggerState>) => commit((s) => core.setTrigger(s, partial)),
    toggleHold: () => {
      commit((s) => core.toggleHold(s));
      holdGen++;
      held = state.hold ? { mic: snapshot(mic), klang: snapshot(klang) } : null;
    },
    auto,
    setView: (v: View) => commit((s) => core.setView(s, v)),
    /** Referansekurve for overtoner i spekteret. */
    setSpectrumRef: (ref: HarmonicRef) => commit((s) => core.setSpectrumRef(s, ref)),
    setTunerA4: (a4: number) => commit((s) => core.setTunerA4(s, a4)),
    /** Gjennomsnitt over flere målinger i spekteret. */
    toggleSpectrumAvg: () => commit((s) => core.toggleSpectrumAvg(s)),
    /** Vis/skjul Nyquist-grensen i spekteret. */
    toggleSpectrumNyquist: () => commit((s) => core.toggleSpectrumNyquist(s)),
    setCursors: (partial: Partial<core.CursorState>) => commit((s) => core.setCursors(s, partial)),
    /** Slår en kilde av/på (siste kilde kan ikke slås av). Starter/stopper mikrofonen – kall fra klikk. */
    toggleSource: (id: SourceId): Promise<void> => {
      commit((s) => core.toggleSource(s, id));
      return syncMic();
    },
    /** «Mikrofon» / «klang» / «Begge». Starter/stopper mikrofonen – kall fra klikk. */
    setSourceMode: (mode: SourceMode): Promise<void> => {
      commit((s) => core.setSourceMode(s, mode));
      return syncMic();
    },
    /** Bytter inngangsenhet (null = systemstandard); starter mikrofonen på nytt hvis den går. */
    setDevice: async (id: string | null): Promise<void> => {
      commit((s) => core.setDevice(s, id));
      if (!mic.running) {
        await mic.setDevice(state.sources.mic.deviceId);
        return;
      }
      status.mic = 'starter';
      try {
        await mic.setDevice(state.sources.mic.deviceId);
        status.mic = 'på';
      } catch (err) {
        status.mic = 'feil';
        status.micError = err instanceof MicError ? err.message : 'Kunne ikke bytte inngang.';
      }
    },
    listInputDevices: (): Promise<InputDevice[]> => mic.listInputDevices(),
    /** Må kalles fra klikk. Kaster ikke – feil havner i `micStatus`/`micError`. */
    startMic,
    stopMic,
    reset: () => {
      commit((s) => core.reset(s));
      syncFilters();
    },
    /** LP/HP for én kilde: av/på og/eller knekkfrekvens (Hz). */
    setFilter: (id: SourceId, kind: 'lp' | 'hp', partial: Partial<FilterBand>) => {
      commit((s) => core.setFilter(s, id, kind, partial));
      syncFilters();
    },
    setFilterSlope: (id: SourceId, slope: FilterSlope) => {
      commit((s) => core.setFilterSlope(s, id, slope));
      syncFilters();
    },
    /** Filterets respons (dB, 0 i passbåndet) for kilden ved f – for å tegne filterkurven. */
    filterMagnitudeDb: (id: SourceId, f: number, sampleRate?: number): number =>
      sampleRate ? magnitudeDb(state.filters[id], f, sampleRate) : sources[id].filterMagnitudeDb(f),

    frame,
    measurements,
    spectrum,
    /** Markøravlesning; ΔV i signalenheter for sporet `id` (y-skala delt på sporets gain). */
    cursorReadout: (id?: SourceId): CursorReadout =>
      cursorReadout(state.cursors, state.timePerDiv, state.yPerDiv / (id ? state.traces[id].gain : 1)),

    dispose: () => {
      link.dispose();
      void mic.stop();
      if (saveTimer) clearTimeout(saveTimer);
    },
  };
}

export type Spor = ReturnType<typeof createSpor>;

export const spor: Spor = createSpor();
