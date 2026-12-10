// Felles typer for spor-UI. Holdes uavhengig av logikk-laget (src/lib/scope) slik at
// komponentene kun får ferdige rammer/tall og innstillinger.

export type SourceId = 'mic' | 'klang';

export const TRACE_COLORS: Record<SourceId, string> = {
  klang: '#4BE39B', // --phosphor
  mic: '#7DD3FC',
};

export const TRACE_LABELS: Record<SourceId, string> = {
  klang: 'klang',
  mic: 'Mikrofon',
};

/**
 * Triggerjustert ramme (samme form som `Frame` i src/lib/scope/types.ts): sample i tegnes ved
 * x = (i − start) / count · bredde. `start` kan være brøk; NaN = ingen data (linjen brytes).
 */
export interface TraceFrame {
  data: Float32Array;
  start: number;
  count: number;
  sampleRate: number;
  triggered?: boolean;
}

export interface TraceView {
  id: SourceId;
  color: string;
  gain: number;
  label: string;
}

export interface Cursors {
  enabled: boolean;
  t1: number; // ruter fra venstre (0–10)
  t2: number;
  v1: number; // ruter fra midten (−4 … 4), opp = positiv
  v2: number;
}

export interface SpectrumFrame {
  /** Magnitude i dBFS per bin (0 … N/2). */
  db: Float32Array;
  sampleRate: number;
  /** FFT-lengde N. */
  size: number;
}

export interface MeasureView {
  frequency: number | null;
  period: number | null;
  vpp: number | null;
  rmsDbfs: number | null;
  peakDbfs?: number | null;
  clarity?: number | null;
}

export const DIVS_X = 10;
export const DIVS_Y = 8;
