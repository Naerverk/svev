import { describe, expect, it } from 'vitest';
import * as core from './mixer-core';
import { beatInfo } from '../audio/math';

const k = (s: ReturnType<typeof core.defaultState>, id: string) => s.channels.find((c) => c.id === id)!;

describe('standardtilstand', () => {
  it('er «Svevning»', () => {
    const s = core.defaultState();
    expect(s.presetId).toBe('svevning');
    expect(s.master).toEqual({ level: 0.1, muted: false, speaker: true });
    expect(s.running).toBe(false);
    expect(s.channels.map((c) => [c.id, c.color, c.waveform, c.frequency, c.level])).toEqual([
      ['k1', '#3B82F6', 'sine', 440, 0.7],
      ['k2', '#F59E0B', 'sine', 443, 0.7],
      ['k3', '#A78BFA', 'square', 880, 0],
      ['k4', '#94A3B8', 'triangle', 220, 0],
    ]);
    expect(beatInfo(s.channels).text).toBe('Svevning 3 Hz');
  });
});

describe('forhåndsvalg', () => {
  it('alle har fire kanaler og unike id-er', () => {
    expect(new Set(core.PRESETS.map((p) => p.id)).size).toBe(core.PRESETS.length);
    for (const p of core.PRESETS) expect(p.channels).toHaveLength(4);
  });
  it('oktav', () => {
    const s = core.defaultState();
    core.setLevel(s, 'k1', 0.2);
    expect(core.applyPreset(s, 'oktav')).toBe(true);
    expect(s.presetId).toBe('oktav');
    expect(k(s, 'k1').frequency).toBe(440);
    expect(k(s, 'k1').level).toBe(0.7);
    expect(k(s, 'k2').frequency).toBe(880);
  });
  it('firkant = sum av sinuser', () => {
    const s = core.defaultState();
    core.applyPreset(s, 'firkant');
    expect(s.channels.every((c) => c.waveform === 'sine')).toBe(true);
    expect(s.channels.map((c) => c.frequency)).toEqual([220, 660, 1100, 1540]);
    [1, 1 / 3, 1 / 5, 1 / 7].forEach((a, i) => expect(s.channels[i].level).toBeCloseTo(a * 0.7));
  });
  it('hørselstest', () => {
    const s = core.defaultState();
    core.applyPreset(s, 'horselstest');
    expect(k(s, 'k1')).toMatchObject({ waveform: 'sine', frequency: 1000 });
    expect(s.channels.slice(1).every((c) => c.level === 0)).toBe(true);
  });
  it('nullstiller mute/solo, beholder master', () => {
    const s = core.defaultState();
    core.toggleMute(s, 'k1');
    core.toggleSolo(s, 'k2');
    core.setMasterLevel(s, 0.5);
    core.applyPreset(s, 'svevning');
    expect(s.channels.some((c) => c.muted || c.solo)).toBe(false);
    expect(s.master.level).toBe(0.5);
  });
  it('ukjent id gjør ingenting', () => {
    const s = core.defaultState();
    expect(core.applyPreset(s, 'finnes-ikke')).toBe(false);
    expect(s).toEqual(core.defaultState());
  });
});

describe('handlinger', () => {
  it('nuller presetId', () => {
    const actions: Array<(s: ReturnType<typeof core.defaultState>) => void> = [
      (s) => core.setWaveform(s, 'k1', 'square'),
      (s) => core.setFrequency(s, 'k1', 300),
      (s) => core.nudge(s, 'k1', 1),
      (s) => core.octave(s, 'k1', 1),
      (s) => core.setLevel(s, 'k1', 0.3),
      (s) => core.toggleMute(s, 'k1'),
      (s) => core.toggleSolo(s, 'k1'),
      (s) => core.setMasterLevel(s, 0.2),
      (s) => core.toggleMasterMute(s),
      (s) => core.setPhase(s, 'k1', 90),
      (s) => core.toggleInvert(s, 'k1'),
    ];
    for (const a of actions) {
      const s = core.defaultState();
      a(s);
      expect(s.presetId).toBeNull();
    }
  });
  it('klemmer frekvens og nivå', () => {
    const s = core.defaultState();
    core.setFrequency(s, 'k1', 5);
    expect(k(s, 'k1').frequency).toBe(20);
    core.setFrequency(s, 'k1', 99999);
    expect(k(s, 'k1').frequency).toBe(20000);
    core.setFrequency(s, 'k1', NaN);
    expect(k(s, 'k1').frequency).toBe(20);
    core.setLevel(s, 'k1', 2);
    expect(k(s, 'k1').level).toBe(1);
    core.setLevel(s, 'k1', -1);
    expect(k(s, 'k1').level).toBe(0);
    core.setMasterLevel(s, 3);
    expect(s.master.level).toBe(1);
  });
  it('oktav og nudge', () => {
    const s = core.defaultState();
    core.octave(s, 'k1', 1);
    expect(k(s, 'k1').frequency).toBe(880);
    core.octave(s, 'k1', -1);
    core.octave(s, 'k1', -1);
    expect(k(s, 'k1').frequency).toBe(220);
    core.setFrequency(s, 'k1', 15000);
    core.octave(s, 'k1', 1);
    expect(k(s, 'k1').frequency).toBe(20000);
    core.setFrequency(s, 'k1', 30);
    core.octave(s, 'k1', -1);
    expect(k(s, 'k1').frequency).toBe(20);
    core.setFrequency(s, 'k2', 443);
    core.nudge(s, 'k2', -1);
    core.nudge(s, 'k2', 0.1);
    expect(k(s, 'k2').frequency).toBe(442.1);
    core.nudge(s, 'k2', -1e6);
    expect(k(s, 'k2').frequency).toBe(20);
  });
  it('høyttaler av/på (bare til spor), lagres', () => {
    const s = core.defaultState();
    core.toggleSpeaker(s);
    expect(s.master.speaker).toBe(false);
    core.toggleSpeaker(s);
    expect(s.master.speaker).toBe(true);
  });
  it('solo er eksklusiv', () => {
    const s = core.defaultState();
    core.toggleSolo(s, 'k1');
    core.toggleSolo(s, 'k2');
    expect(s.channels.filter((c) => c.solo).map((c) => c.id)).toEqual(['k2']);
    core.toggleSolo(s, 'k2');
    expect(s.channels.some((c) => c.solo)).toBe(false);
  });
  it('mute/solo veksler', () => {
    const s = core.defaultState();
    core.toggleSolo(s, 'k1');
    expect(k(s, 'k1').solo).toBe(true);
    expect(beatInfo(s.channels).kind).toBe('single');
    core.toggleSolo(s, 'k1');
    core.toggleMute(s, 'k2');
    expect(k(s, 'k2').muted).toBe(true);
    expect(beatInfo(s.channels).text).toBe('440 Hz');
    core.toggleMasterMute(s);
    expect(s.master.muted).toBe(true);
  });
  it('ukjent kanal-id ignoreres', () => {
    const s = core.defaultState();
    core.setLevel(s, 'k9', 0.1);
    expect(s.presetId).toBe('svevning');
  });
  it('reset beholder running', () => {
    const s = core.defaultState();
    s.running = true;
    core.setFrequency(s, 'k1', 300);
    core.toggleMasterMute(s);
    core.reset(s);
    expect(s).toEqual({ ...core.defaultState(), running: true });
  });
});

describe('persistens', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (key: string) => m.get(key) ?? null, setItem: (key: string, v: string) => void m.set(key, v), m };
  };
  it('rundtur', () => {
    const st = mem();
    const s = core.defaultState();
    core.setFrequency(s, 'k3', 1234);
    core.toggleSolo(s, 'k3');
    s.running = true;
    core.saveState(st, s);
    expect(st.m.has('svev.klang.v1')).toBe(true);
    const loaded = core.loadState(st);
    expect(loaded).toEqual({ ...s, running: false });
  });
  it('ugyldig data → standard', () => {
    const bad = [
      'ikke json',
      '{}',
      'null',
      JSON.stringify({ channels: [], master: { level: 0.1, muted: false } }),
      (() => {
        const d = JSON.parse(core.serialize(core.defaultState()));
        d.channels[0].waveform = 'kazoo';
        return JSON.stringify(d);
      })(),
      (() => {
        const d = JSON.parse(core.serialize(core.defaultState()));
        d.master.level = 'høyt';
        return JSON.stringify(d);
      })(),
    ];
    for (const raw of bad) expect(core.deserialize(raw)).toEqual(core.defaultState());
    expect(core.loadState(null)).toEqual(core.defaultState());
  });
  it('klemmer innleste verdier og ukjent presetId blir null', () => {
    const d = JSON.parse(core.serialize(core.defaultState()));
    d.channels[0].frequency = 1e9;
    d.master.level = 7;
    d.presetId = 'borte';
    const s = core.deserialize(JSON.stringify(d));
    expect(s.channels[0].frequency).toBe(20000);
    expect(s.master.level).toBe(1);
    expect(s.presetId).toBeNull();
  });
  it('tåler storage som kaster', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blokkert');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(core.loadState(throwing)).toEqual(core.defaultState());
    expect(() => core.saveState(throwing, core.defaultState())).not.toThrow();
  });
});

describe('fase og invertering', () => {
  it('standard er fase 0 og ikke invertert', () => {
    const s = core.defaultState();
    expect(s.channels.every((c) => c.phase === 0 && c.inverted === false)).toBe(true);
  });
  it('setPhase normaliserer til 0–359', () => {
    const s = core.defaultState();
    core.setPhase(s, 'k2', 90);
    expect(k(s, 'k2').phase).toBe(90);
    core.setPhase(s, 'k2', 360);
    expect(k(s, 'k2').phase).toBe(0);
    core.setPhase(s, 'k2', -15);
    expect(k(s, 'k2').phase).toBe(345);
    core.setPhase(s, 'k2', 400.4);
    expect(k(s, 'k2').phase).toBe(40);
    core.setPhase(s, 'k2', NaN);
    expect(k(s, 'k2').phase).toBe(40);
  });
  it('toggleInvert', () => {
    const s = core.defaultState();
    core.toggleInvert(s, 'k3');
    expect(k(s, 'k3').inverted).toBe(true);
    core.toggleInvert(s, 'k3');
    expect(k(s, 'k3').inverted).toBe(false);
  });
  it('syncPhases endrer ikke tilstanden', () => {
    const s = core.defaultState();
    core.syncPhases(s);
    expect(s).toEqual(core.defaultState());
  });
  it('forhåndsvalg og reset nullstiller fase/invertering', () => {
    const s = core.defaultState();
    core.setPhase(s, 'k1', 180);
    core.toggleInvert(s, 'k2');
    core.applyPreset(s, 'oktav');
    expect(s.channels.every((c) => c.phase === 0 && !c.inverted)).toBe(true);
    core.setPhase(s, 'k1', 180);
    core.reset(s);
    expect(k(s, 'k1').phase).toBe(0);
  });
  it('lagres og lastes', () => {
    const s = core.defaultState();
    core.setPhase(s, 'k2', 270);
    core.toggleInvert(s, 'k4');
    const l = core.deserialize(core.serialize(s));
    expect(k(l, 'k2').phase).toBe(270);
    expect(k(l, 'k4').inverted).toBe(true);
  });
  it('gamle lagrede data uten feltene lastes med standardverdier', () => {
    const d = JSON.parse(core.serialize(core.defaultState()));
    for (const c of d.channels) {
      delete c.phase;
      delete c.inverted;
    }
    d.channels[1].frequency = 500;
    const l = core.deserialize(JSON.stringify(d));
    expect(k(l, 'k2').frequency).toBe(500);
    expect(l.channels.every((c) => c.phase === 0 && c.inverted === false)).toBe(true);
  });
  it('ugyldige fase-/invertverdier faller tilbake til standard', () => {
    const d = JSON.parse(core.serialize(core.defaultState()));
    d.channels[0].phase = 'nitti';
    d.channels[0].inverted = 'ja';
    d.channels[1].phase = -90;
    const l = core.deserialize(JSON.stringify(d));
    expect(k(l, 'k1').phase).toBe(0);
    expect(k(l, 'k1').inverted).toBe(false);
    expect(k(l, 'k2').phase).toBe(270);
  });
});

describe('noteFreq', () => {
  it('A4 = 440, C4 ≈ 261,63, oktaver dobler', () => {
    expect(core.noteFreq(9, 4)).toBe(440);
    expect(core.noteFreq(0, 4)).toBeCloseTo(261.63, 2);
    expect(core.noteFreq(9, 3)).toBeCloseTo(220, 10);
    expect(core.noteFreq(9, 5)).toBeCloseTo(880, 10);
    expect(core.noteFreq(11, 4)).toBeCloseTo(493.88, 2); // H4
    expect(core.noteFreq(10, 4)).toBeCloseTo(466.16, 2); // B4 (= B♭)
    expect(core.noteFreq(9, 4, 442)).toBe(442);
  });
  it('norske tonenavn', () => {
    expect(core.NOTE_NAMES).toHaveLength(12);
    expect(core.NOTE_NAMES[10]).toBe('B');
    expect(core.NOTE_NAMES[11]).toBe('H');
    expect(core.noteLabel(9, 3)).toBe('A3');
  });
});

describe('akkorder', () => {
  const C4 = { note: 0, octave: 4 };
  it('alle typer har like mange intervaller og forhold, ≤ 4 toner', () => {
    expect(core.CHORD_TYPES).toHaveLength(12);
    for (const t of core.CHORD_TYPES) {
      expect(t.ratios).toHaveLength(t.semitones.length);
      expect(t.semitones.length).toBeLessThanOrEqual(4);
      // rene forhold ligger nær de likesvevende intervallene (< 35 cent)
      t.ratios.forEach((r, i) => expect(Math.abs(1200 * Math.log2(r) - 100 * t.semitones[i])).toBeLessThan(35));
    }
  });
  it('C-dur likesvevende', () => {
    const ch = core.chordPreset(C4, 'dur', 'likesvevende')!;
    expect(ch.slice(0, 3).map((c) => c.frequency)).toEqual([261.63, 329.63, 392]);
    expect(ch.slice(0, 3).every((c) => c.waveform === 'sine' && c.level === 0.5 && c.phase === 0 && !c.inverted)).toBe(true);
    expect(ch[3].level).toBe(0);
    expect(beatInfo(ch).kind).toBe('diff');
  });
  it('C-dur ren: 1 : 5/4 : 3/2', () => {
    const ch = core.chordPreset(C4, 'dur', 'ren')!;
    const f0 = core.noteFreq(0, 4);
    expect(ch[0].frequency).toBeCloseTo(f0, 2);
    expect(ch[1].frequency).toBeCloseTo((f0 * 5) / 4, 2);
    expect(ch[2].frequency).toBeCloseTo((f0 * 3) / 2, 2);
    // likesvevende ters er høyere enn ren ters (ca. +14 cent)
    expect(core.chordPreset(C4, 'dur', 'likesvevende')![1].frequency).toBeGreaterThan(ch[1].frequency + 2);
  });
  it('intervaller for alle typer (likesvevende)', () => {
    for (const t of core.CHORD_TYPES) {
      const ch = core.chordPreset({ note: 9, octave: 3 }, t.id, 'likesvevende')!;
      t.semitones.forEach((st, i) => expect(ch[i].frequency).toBeCloseTo(220 * 2 ** (st / 12), 1));
      ch.slice(t.semitones.length).forEach((c) => expect(c.level).toBe(0));
    }
  });
  it('dominant-7 ren har naturseptim 7/4, ukjent type → null', () => {
    const ch = core.chordPreset({ note: 9, octave: 3 }, 'dur7', 'ren')!;
    expect(ch[3].frequency).toBe(385);
    expect(core.chordPreset(C4, 'finnes-ikke', 'ren')).toBeNull();
  });
});

describe('instrumenter', () => {
  const A3 = { note: 9, octave: 3 }; // 220 Hz
  it('alle har ≤ 4 deltoner og Σ nivå ≤ 1,6', () => {
    expect(core.INSTRUMENTS).toHaveLength(8);
    for (const inst of core.INSTRUMENTS) {
      expect(inst.partials.length).toBeLessThanOrEqual(4);
      const ch = core.instrumentPreset(A3, inst.id)!;
      const sum = ch.reduce((s, c) => s + c.level, 0);
      expect(sum).toBeLessThanOrEqual(1.6 + 1e-9);
      expect(ch.every((c) => c.phase === 0 && !c.inverted && !c.muted && !c.solo)).toBe(true);
    }
  });
  const cases: Record<string, Array<[number, number, string?]>> = {
    floyte: [[220, 1], [440, 0.2], [660, 0.08], [220, 0.03, 'noise']],
    klarinett: [[220, 1], [660, 0.6], [1100, 0.35], [1540, 0.2]],
    orgel: [[220, 0.8], [440, 0.6], [660, 0.5], [880, 0.4]],
    fiolin: [[220, 1], [440, 0.5], [660, 0.33], [880, 0.25]],
    trompet: [[220, 0.7], [440, 0.8], [660, 0.7], [880, 0.5]],
    klokke: [[220, 1], [607.2, 0.6], [1188, 0.4], [1964.6, 0.25]],
    kor: [[220, 0.4, 'sawtooth'], [220 * 2 ** (7 / 1200), 0.4, 'sawtooth'], [220 * 2 ** (-9 / 1200), 0.4, 'sawtooth'], [110, 0.3]],
    'manglende-grunntone': [[440, 0.5], [660, 0.5], [880, 0.5], [1100, 0.5]],
  };
  for (const [id, parts] of Object.entries(cases)) {
    it(`${id}: frekvenser, bølgeform og innbyrdes nivå`, () => {
      const ch = core.instrumentPreset(A3, id)!;
      const sum = parts.reduce((s, p) => s + p[1], 0);
      const k = sum > 1.6 ? 1.6 / sum : 1;
      parts.forEach(([f, lvl, w], i) => {
        expect(ch[i].frequency).toBeCloseTo(f, 1);
        expect(ch[i].level).toBeCloseTo(lvl * k, 6);
        expect(ch[i].waveform).toBe(w ?? 'sine');
      });
    });
  }
  it('klemmer frekvenser til 20–20000', () => {
    const hi = core.instrumentPreset({ note: 11, octave: 6 }, 'klokke')!; // H6 ≈ 1976 Hz · 8,93 > 17 k
    expect(hi.every((c) => c.frequency <= 20000)).toBe(true);
    const lo = core.instrumentPreset({ note: 0, octave: 2 }, 'kor')!; // C2/2 ≈ 32,7 Hz
    expect(lo[3].frequency).toBeCloseTo(32.7, 1);
    const veryLow = core.instrumentPreset({ note: 0, octave: 0 }, 'kor')!; // C0/2 ≈ 8 Hz → 20
    expect(veryLow[3].frequency).toBe(20);
    expect(core.instrumentPreset(A3, 'tuba')).toBeNull();
  });
});

describe('applyVoicing', () => {
  it('setter kanaler, presetId og husker valget', () => {
    const s = core.defaultState();
    core.toggleMute(s, 'k1');
    core.toggleSolo(s, 'k2');
    core.setPhase(s, 'k3', 90);
    expect(core.applyVoicing(s, { kind: 'akkord', id: 'moll', root: { note: 9, octave: 3 }, tuning: 'ren' })).toBe(true);
    expect(s.presetId).toBe('akkord:moll');
    expect(s.channels.some((c) => c.muted || c.solo || c.phase)).toBe(false);
    expect(s.channels[1].frequency).toBe(264); // 220 · 6/5
    expect(s.voicing).toEqual({ note: 9, octave: 3, tuning: 'ren', chord: 'moll', instrument: null });
    expect(core.voicingTitle(s)).toBe('A-moll · A3 · ren');

    expect(core.applyVoicing(s, { kind: 'instrument', id: 'trompet' })).toBe(true);
    expect(s.presetId).toBe('instrument:trompet');
    expect(s.channels[0].frequency).toBe(220);
    expect(s.voicing).toMatchObject({ chord: 'moll', instrument: 'trompet' });
    expect(core.voicingTitle(s)).toBe('Trompet · A3');
    expect(core.activeVoicing(s)).toEqual({ kind: 'instrument', id: 'trompet' });
  });
  it('ukjent id gjør ingenting', () => {
    const s = core.defaultState();
    expect(core.applyVoicing(s, { kind: 'akkord', id: 'x' })).toBe(false);
    expect(s).toEqual(core.defaultState());
  });
  it('ny grunntone/oktav/stemming brukes på aktivt valg', () => {
    const s = core.defaultState();
    core.applyVoicing(s, { kind: 'akkord', id: 'dur' });
    expect(s.channels[0].frequency).toBe(261.63);
    expect(core.setVoicingRoot(s, { note: 9 })).toBe(true);
    expect(s.channels[0].frequency).toBe(440);
    expect(core.setVoicingRoot(s, { octave: 3 })).toBe(true);
    expect(s.channels[0].frequency).toBe(220);
    expect(core.setVoicingRoot(s, { tuning: 'ren' })).toBe(true);
    expect(s.channels[1].frequency).toBe(275);
    expect(s.presetId).toBe('akkord:dur');
    // instrument: stemming endrer ingenting
    core.applyVoicing(s, { kind: 'instrument', id: 'orgel' });
    expect(core.setVoicingRoot(s, { tuning: 'likesvevende' })).toBe(false);
    expect(core.setVoicingRoot(s, { note: 0, octave: 4 })).toBe(true);
    expect(s.channels[1].frequency).toBeCloseTo(523.25, 2);
  });
  it('uten aktivt valg huskes bare grunntonen; manuell endring nuller presetId', () => {
    const s = core.defaultState();
    expect(core.setVoicingRoot(s, { note: 2, octave: 5 })).toBe(false);
    expect(s.channels).toEqual(core.defaultState().channels);
    expect(s.voicing).toMatchObject({ note: 2, octave: 5 });
    core.applyVoicing(s, { kind: 'instrument', id: 'fiolin' });
    core.setLevel(s, 'k1', 0.2);
    expect(s.presetId).toBeNull();
    expect(core.voicingTitle(s)).toBeNull();
    expect(core.setVoicingRoot(s, { note: 3 })).toBe(false);
    expect(s.channels[0].level).toBe(0.2);
  });
  it('ugyldige grunntoner ignoreres', () => {
    const s = core.defaultState();
    core.setVoicingRoot(s, { note: 12, octave: 9 });
    expect(core.currentVoicing(s)).toMatchObject({ note: 0, octave: 4 });
  });
  it('lagres og lastes; gamle/ugyldige data tåles', () => {
    const s = core.defaultState();
    core.applyVoicing(s, { kind: 'akkord', id: 'sus4', root: { note: 7, octave: 3 }, tuning: 'ren' });
    const back = core.deserialize(core.serialize(s));
    expect(back.presetId).toBe('akkord:sus4');
    expect(back.voicing).toEqual(s.voicing);
    expect(back.channels).toEqual(s.channels);

    const old = JSON.parse(core.serialize(core.defaultState()));
    expect(old.voicing).toBeUndefined();
    expect(core.deserialize(JSON.stringify(old)).voicing).toBeUndefined();

    const bad = JSON.parse(core.serialize(s));
    bad.voicing = { note: 99, octave: 4, tuning: 'ren' };
    bad.presetId = 'akkord:tull';
    const r = core.deserialize(JSON.stringify(bad));
    expect(r.voicing).toBeUndefined();
    expect(r.presetId).toBeNull();
    expect(r.channels).toEqual(s.channels);

    const partly = JSON.parse(core.serialize(s));
    partly.voicing.chord = 'tull';
    partly.presetId = 'durakkord'; // fjernet forhåndsvalg
    const p = core.deserialize(JSON.stringify(partly));
    expect(p.voicing).toEqual({ note: 7, octave: 3, tuning: 'ren', chord: null, instrument: null });
    expect(p.presetId).toBeNull();
  });
});

describe('naiv bølgeform', () => {
  it('standard av, toggleNaive slår av/på og nuller presetId', () => {
    const s = core.defaultState();
    expect(s.channels.every((c) => c.naive === false)).toBe(true);
    core.toggleNaive(s, 'k3');
    expect(k(s, 'k3').naive).toBe(true);
    expect(s.presetId).toBeNull();
    core.toggleNaive(s, 'k3');
    expect(k(s, 'k3').naive).toBe(false);
    core.toggleNaive(s, 'finnes-ikke');
  });
  it('forhåndsvalg, akkord/instrument og reset nullstiller', () => {
    const s = core.defaultState();
    core.toggleNaive(s, 'k1');
    core.applyPreset(s, 'oktav');
    expect(s.channels.every((c) => !c.naive)).toBe(true);
    core.toggleNaive(s, 'k1');
    core.applyVoicing(s, { kind: 'instrument', id: 'kor' });
    expect(s.channels.every((c) => !c.naive)).toBe(true);
    core.toggleNaive(s, 'k1');
    core.applyVoicing(s, { kind: 'akkord', id: 'dur' });
    expect(s.channels.every((c) => !c.naive)).toBe(true);
    core.toggleNaive(s, 'k1');
    core.reset(s);
    expect(s.channels.every((c) => !c.naive)).toBe(true);
  });
  it('«Aliasing»-forhåndsvalget: K1 naiv firkant 3 520 Hz, resten stille', () => {
    const s = core.defaultState();
    expect(core.applyPreset(s, 'aliasing')).toBe(true);
    expect(k(s, 'k1')).toMatchObject({ waveform: 'square', frequency: 3520, naive: true });
    expect(k(s, 'k1').level).toBeGreaterThan(0);
    expect(s.channels.slice(1).every((c) => c.level === 0 && !c.naive)).toBe(true);
    expect(core.NAIVE_WAVEFORMS).toEqual(['square', 'sawtooth', 'triangle']);
  });
  it('lagres og lastes; gamle data uten feltet og ugyldige verdier gir false', () => {
    const s = core.defaultState();
    core.toggleNaive(s, 'k3');
    expect(k(core.deserialize(core.serialize(s)), 'k3').naive).toBe(true);
    const d = JSON.parse(core.serialize(s));
    delete d.channels[2].naive;
    d.channels[3].naive = 'ja';
    const l = core.deserialize(JSON.stringify(d));
    expect(l.channels.every((c) => c.naive === false)).toBe(true);
    expect(l.channels.length).toBe(4);
  });
});
