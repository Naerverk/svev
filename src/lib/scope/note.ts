// Tuner: frekvens → nærmeste tone (likesvevende stemming) og avvik i cent.

/** Samme tonenavn som klang (norsk: B = B♭, H = B). */
export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B', 'H'] as const;

/** Valgbare referanser for A4 (Hz). */
export const A4_OPTIONS: readonly number[] = [415, 432, 440, 442, 443];
export const DEFAULT_A4 = 440;

/** Under denne klarheten (0–1) er tonen for uklar til å vise (støy, akkord, konsonanter). */
export const TUNER_MIN_CLARITY = 0.8;

export interface NoteReading {
  /** MIDI-tonenummer (A4 = 69). */
  midi: number;
  /** «A», «C♯» … */
  name: string;
  octave: number;
  /** Avvik fra tonen i cent (−50 … 50, litt mer ved hysterese). */
  cents: number;
  /** Frekvensen tonen skulle hatt (Hz). */
  target: number;
}

/** Brøkdel-tonenummer: 69 = A4. */
export const midiFromFreq = (f: number, a4 = DEFAULT_A4): number => 69 + 12 * Math.log2(f / a4);

export const freqFromMidi = (midi: number, a4 = DEFAULT_A4): number => a4 * 2 ** ((midi - 69) / 12);

export function noteName(midi: number): { name: string; octave: number } {
  return { name: NOTE_NAMES[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1 };
}

/**
 * Nærmeste tone. Med `prev` (forrige viste tone) holdes den til avviket er over 60 cent, slik at
 * en tone midt mellom to ikke blinker fram og tilbake.
 */
export function noteFromFreq(f: number, a4 = DEFAULT_A4, prev: number | null = null): NoteReading | null {
  if (!(f > 0) || !(a4 > 0)) return null;
  const exact = midiFromFreq(f, a4);
  const midi = prev != null && Math.abs(exact - prev) < 0.6 ? prev : Math.round(exact);
  return { midi, ...noteName(midi), cents: (exact - midi) * 100, target: freqFromMidi(midi, a4) };
}
