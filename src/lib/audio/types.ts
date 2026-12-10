// Delt datamodell for svev. Endringer her må være bakoverkompatible (kun tillegg).

export type Waveform = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';

export interface ChannelState {
  id: string; // 'k1'..'k4'
  name: string; // 'K1'..'K4'
  color: string; // hex, kanalens faste farge
  waveform: Waveform;
  frequency: number; // Hz, 20–20000 (ignoreres for 'noise')
  level: number; // lineær gain 0–1
  muted: boolean;
  solo: boolean;
  phase: number; // grader 0–359, standard 0 (ignoreres for 'noise'); relativt felles fasereferanse
  inverted: boolean; // fortegn snudd (gain = −nivå), standard false
  /**
   * Naiv (ikke båndbegrenset) bølgeform: sampler beregnes direkte, så overtoner over Nyquist
   * speiles ned (aliasing). Gjelder firkant/sagtann/trekant; ignoreres for sinus/støy. Standard false.
   */
  naive: boolean;
}

export interface MasterState {
  level: number; // lineær gain 0–1 (standard ≈ 0.1 = −20 dB)
  muted: boolean;
  /** Lyd ut i høyttaleren. Av = «bare til spor»: signalet sendes fortsatt til spor. Standard true. */
  speaker?: boolean;
}

export interface MixerState {
  channels: ChannelState[];
  master: MasterState;
  running: boolean; // AudioContext startet og lyd ute
  presetId: string | null; // aktivt forhåndsvalg, null når brukeren har endret noe
  // (f.eks. 'svevning', 'akkord:dur', 'instrument:floyte')
  voicing?: VoicingState; // sist valgte grunntone/akkord/instrument (valgfritt, tillegg)
}

/** Stemming for akkorder: likesvevende (12-TET) eller ren (heltallsforhold). */
export type ChordTuning = 'likesvevende' | 'ren';

/** Husker valgene i akkord-/instrumentmenyene. */
export interface VoicingState {
  note: number; // 0–11 (C … H)
  octave: number; // 2–6 (vitenskapelig oktavnummer, A4 = 440 Hz)
  tuning: ChordTuning;
  chord: string | null; // sist valgte akkordtype-id
  instrument: string | null; // sist valgte instrument-id
}

export interface Preset {
  id: string;
  label: string; // vises på knappen, f.eks. 'Svevning · 440 + 443 Hz'
  channels: Array<Partial<Omit<ChannelState, 'id' | 'name' | 'color'>>>; // indeks = kanal
}

export const FREQ_MIN = 20;
export const FREQ_MAX = 20000;
