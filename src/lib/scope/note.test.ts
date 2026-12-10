import { describe, expect, it } from 'vitest';
import { freqFromMidi, noteFromFreq } from './note';

describe('noteFromFreq', () => {
  it('A4 = 440 Hz er A4 ±0 cent', () => {
    const n = noteFromFreq(440)!;
    expect([n.name, n.octave, n.midi]).toEqual(['A', 4, 69]);
    expect(n.cents).toBeCloseTo(0, 6);
  });

  it('norske navn: B = B♭, H = B, og oktav skifter ved C', () => {
    expect(noteFromFreq(freqFromMidi(70))!.name).toBe('B');
    expect(noteFromFreq(freqFromMidi(71))!.name).toBe('H');
    expect(noteFromFreq(261.63)).toMatchObject({ name: 'C', octave: 4 });
    expect(noteFromFreq(246.94)).toMatchObject({ name: 'H', octave: 3 });
  });

  it('ren stor ters ligger ca. −14 cent fra likesvevende', () => {
    const n = noteFromFreq(freqFromMidi(60) * 1.25)!;
    expect(n.name).toBe('E');
    expect(n.cents).toBeCloseTo(-13.7, 1);
  });

  it('annen referanse (A4 = 442)', () => {
    expect(noteFromFreq(440, 442)!.cents).toBeCloseTo(-7.85, 1);
  });

  it('hysterese: holder forrige tone opp til 60 cent', () => {
    const f = freqFromMidi(69.55);
    expect(noteFromFreq(f)!.midi).toBe(70);
    expect(noteFromFreq(f, 440, 69)!.midi).toBe(69);
    expect(noteFromFreq(freqFromMidi(69.65), 440, 69)!.midi).toBe(70);
  });

  it('ugyldig frekvens gir null', () => {
    expect(noteFromFreq(0)).toBeNull();
    expect(noteFromFreq(NaN)).toBeNull();
  });
});
