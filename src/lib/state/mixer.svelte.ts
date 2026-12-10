// Reaktiv mikser-store (Svelte 5 runes). Logikken ligger i mixer-core.ts.
import { KlangEngine } from '../audio/engine';
import type { ChordTuning, MixerState, Preset, Waveform } from '../audio/types';
import * as core from './mixer-core';

const SAVE_DELAY_MS = 200;

function createMixer() {
  const storage = core.browserStorage();
  const engine = new KlangEngine(); // lager ingen AudioContext før start()
  const state = $state<MixerState>(core.loadState(storage));

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleSave(): void {
    if (!storage) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      core.saveState(storage, state);
    }, SAVE_DELAY_MS);
  }

  /** Kjør en handling, send ny tilstand til motoren og lagre. */
  function commit(fn: (s: MixerState) => void): void {
    fn(state);
    engine.apply(state);
    scheduleSave();
  }

  engine.apply(state); // husk tilstanden til start()
  engine.onStateChange = (running) => {
    state.running = running;
  };

  return {
    state,
    presets: core.PRESETS as Preset[],
    noteNames: core.NOTE_NAMES,
    octaves: core.OCTAVES,
    chordTypes: core.CHORD_TYPES,
    instruments: core.INSTRUMENTS,
    engine,

    async start(): Promise<void> {
      try {
        await engine.start();
      } finally {
        state.running = engine.running;
      }
    },
    async stop(): Promise<void> {
      try {
        await engine.stop();
      } finally {
        state.running = engine.running;
      }
    },

    setWaveform: (id: string, w: Waveform) => commit((s) => core.setWaveform(s, id, w)),
    setFrequency: (id: string, hz: number) => commit((s) => core.setFrequency(s, id, hz)),
    nudge: (id: string, deltaHz: number) => commit((s) => core.nudge(s, id, deltaHz)),
    octave: (id: string, dir: 1 | -1) => commit((s) => core.octave(s, id, dir)),
    setLevel: (id: string, g: number) => commit((s) => core.setLevel(s, id, g)),
    toggleMute: (id: string) => commit((s) => core.toggleMute(s, id)),
    toggleSolo: (id: string) => commit((s) => core.toggleSolo(s, id)),
    setPhase: (id: string, deg: number) => commit((s) => core.setPhase(s, id, deg)),
    toggleInvert: (id: string) => commit((s) => core.toggleInvert(s, id)),
    /** Naiv (ikke båndbegrenset) bølgeform av/på – viser aliasing. */
    toggleNaive: (id: string) => commit((s) => core.toggleNaive(s, id)),
    /** Restarter alle oscillatorer synkront (ny felles fasereferanse). Endrer ikke tilstanden. */
    syncPhases: () => {
      core.syncPhases(state);
      engine.syncPhases();
    },
    setMasterLevel: (g: number) => commit((s) => core.setMasterLevel(s, g)),
    toggleMasterMute: () => commit((s) => core.toggleMasterMute(s)),
    toggleSpeaker: () => commit((s) => core.toggleSpeaker(s)),
    applyPreset: (presetId: string) => {
      commit((s) => core.applyPreset(s, presetId));
      engine.syncPhases(); // forhåndsvalg starter med definert faseforhold
    },
    /** Akkord eller instrument (klangfarge) på husket/gitt grunntone. presetId = 'akkord:<id>' / 'instrument:<id>'. */
    applyVoicing: (req: core.VoicingRequest) => {
      let ok = false;
      commit((s) => (ok = core.applyVoicing(s, req)));
      if (ok) engine.syncPhases();
    },
    /** Ny grunntone/oktav/stemming; et aktivt akkord-/instrumentvalg brukes på nytt. */
    setVoicingRoot: (change: { note?: number; octave?: number; tuning?: ChordTuning }) => {
      let reapplied = false;
      commit((s) => (reapplied = core.setVoicingRoot(s, change)));
      if (reapplied) engine.syncPhases();
    },
    reset: () => {
      commit((s) => core.reset(s));
      engine.syncPhases();
    },
  };
}

export type Mixer = ReturnType<typeof createMixer>;

export const mixer: Mixer = createMixer();
