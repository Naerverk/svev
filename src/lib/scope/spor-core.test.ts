import { describe, expect, it } from 'vitest';
import * as core from './spor-core';

const fresh = () => core.defaultState();

describe('standardverdier', () => {
  it('klang på, mikrofon av, 1 ms/rute, 0,2/rute, trigger klang ↑ 0', () => {
    const s = fresh();
    expect(s.sources).toEqual({ mic: { enabled: false, deviceId: null }, klang: { enabled: true } });
    expect(s.timePerDiv).toBe(1e-3);
    expect(s.yPerDiv).toBe(0.2);
    expect(s.trigger).toEqual({ source: 'klang', level: 0, edge: 'rising' });
    expect(s.hold).toBe(false);
    expect(s.view).toBe('tid');
    expect(core.sourceMode(s)).toBe('klang');
  });
});

describe('handlinger', () => {
  it('tid/rute: ±1 er trinn, ellers snappes verdien', () => {
    const s = fresh();
    core.setTimePerDiv(s, 1);
    expect(s.timePerDiv).toBe(2e-3);
    core.setTimePerDiv(s, -1);
    core.setTimePerDiv(s, -1);
    expect(s.timePerDiv).toBe(5e-4);
    core.setTimePerDiv(s, 0.0042);
    expect(s.timePerDiv).toBe(5e-3);
    core.setTimePerDiv(s, 10);
    expect(s.timePerDiv).toBe(0.1);
    core.setTimePerDiv(s, NaN);
    expect(s.timePerDiv).toBe(0.1);
  });
  it('y-skala: trinn og verdi (asValue for 1)', () => {
    const s = fresh();
    core.setYPerDiv(s, 1);
    expect(s.yPerDiv).toBe(0.5);
    core.setYPerDiv(s, 0.03);
    expect(s.yPerDiv).toBe(0.02);
    core.setYPerDiv(s, 1, true);
    expect(s.yPerDiv).toBe(1);
    core.setYPerDiv(s, 1);
    expect(s.yPerDiv).toBe(1);
  });
  it('gain klemmes', () => {
    const s = fresh();
    core.setGain(s, 'mic', 1000);
    expect(s.traces.mic.gain).toBe(100);
    core.setGain(s, 'klang', 0);
    expect(s.traces.klang.gain).toBe(0.1);
    core.setGain(s, 'klang', NaN);
    expect(s.traces.klang.gain).toBe(0.1);
  });
  it('trigger: delvis oppdatering og validering', () => {
    const s = fresh();
    core.setTrigger(s, { level: 2, edge: 'falling' });
    expect(s.trigger).toEqual({ source: 'klang', level: 1, edge: 'falling' });
    core.setTrigger(s, { edge: 'x' as never, source: 'y' as never, level: NaN });
    expect(s.trigger).toEqual({ source: 'klang', level: 1, edge: 'falling' });
    core.setTrigger(s, { source: 'mic' });
    expect(s.trigger.source).toBe('mic');
  });
  it('kildevalg: siste kilde kan ikke slås av, trigger følger aktiv kilde', () => {
    const s = fresh();
    core.toggleSource(s, 'klang');
    expect(s.sources.klang.enabled).toBe(true);
    core.toggleSource(s, 'mic');
    expect(core.sourceMode(s)).toBe('begge');
    core.toggleSource(s, 'klang');
    expect(core.sourceMode(s)).toBe('mic');
    expect(s.trigger.source).toBe('mic');
    core.setSourceMode(s, 'begge');
    expect(core.enabledSources(s)).toEqual(['klang', 'mic']);
    expect(s.trigger.source).toBe('mic');
    core.setSourceMode(s, 'klang');
    expect(s.trigger.source).toBe('klang');
    expect(core.effectiveTriggerSource(s)).toBe('klang');
  });
  it('markører klemmes til skjermen', () => {
    const s = fresh();
    core.setCursors(s, { enabled: true, t1: -2, t2: 12, v1: 9, v2: -9 });
    expect(s.cursors).toEqual({ enabled: true, t1: 0, t2: 10, v1: 4, v2: -4 });
  });
  it('view, hold, enhet', () => {
    const s = fresh();
    core.setView(s, 'spekter');
    core.setView(s, 'x' as never);
    expect(s.view).toBe('spekter');
    core.toggleHold(s);
    expect(s.hold).toBe(true);
    core.setDevice(s, 'abc');
    expect(s.sources.mic.deviceId).toBe('abc');
    core.setDevice(s, '');
    expect(s.sources.mic.deviceId).toBeNull();
  });
  it('applyAutoset', () => {
    const s = fresh();
    core.applyAutoset(s, 'klang', { period: 0.002, timePerDiv: 5e-4, gain: 3, triggerLevel: 0.1, yPerDiv: 0.1 });
    expect(s).toMatchObject({ timePerDiv: 5e-4, yPerDiv: 0.1, trigger: { level: 0.1 } });
    expect(s.traces.klang.gain).toBe(3);
    core.applyAutoset(s, 'mic', { period: null, timePerDiv: 1e-3, gain: 5, triggerLevel: 0.5, yPerDiv: 1 }, false);
    expect(s.traces.mic.gain).toBe(5);
    expect(s.timePerDiv).toBe(5e-4);
    expect(s.trigger.level).toBe(0.1);
  });
  it('reset beholder kildevalg', () => {
    const s = fresh();
    core.setSourceMode(s, 'mic');
    core.setGain(s, 'mic', 4);
    core.reset(s);
    expect(s.traces.mic.gain).toBe(1);
    expect(core.sourceMode(s)).toBe('mic');
    expect(s.trigger.source).toBe('mic');
  });
});

describe('persistens', () => {
  it('rundtur, hold lagres ikke', () => {
    const s = fresh();
    core.setSourceMode(s, 'begge');
    core.setDevice(s, 'dev1');
    core.setGain(s, 'mic', 7);
    core.setTimePerDiv(s, 2e-4);
    core.setTrigger(s, { level: -0.3, edge: 'falling', source: 'mic' });
    core.setCursors(s, { enabled: true, t1: 1.5 });
    core.setView(s, 'spekter');
    core.toggleHold(s);
    const raw = core.serialize(s);
    expect(JSON.parse(raw).hold).toBeUndefined();
    const back = core.deserialize(raw);
    expect(back).toEqual({ ...s, hold: false });
  });
  it('ugyldig/ødelagt data gir standard, felt for felt', () => {
    expect(core.deserialize(null)).toEqual(fresh());
    expect(core.deserialize('{oops')).toEqual(fresh());
    expect(core.deserialize('[]')).toEqual(fresh());
    const s = core.deserialize(
      JSON.stringify({
        timePerDiv: 0.0013,
        yPerDiv: 'x',
        traces: { mic: { gain: 1e9, visible: 'nei' } },
        trigger: { level: 5, edge: 'opp' },
        sources: { mic: { enabled: false }, klang: { enabled: false } },
        view: 'annet',
        cursors: { t1: 50 },
      }),
    );
    expect(s.timePerDiv).toBe(1e-3);
    expect(s.yPerDiv).toBe(0.2);
    expect(s.traces.mic).toEqual({ gain: 100, visible: true });
    expect(s.trigger).toEqual({ source: 'klang', level: 1, edge: 'rising' });
    expect(s.sources.klang.enabled).toBe(true); // minst én kilde
    expect(s.view).toBe('tid');
    expect(s.cursors.t1).toBe(10);
  });
  it('load/save via Storage, tåler kastende storage', () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const s = fresh();
    core.setGain(s, 'klang', 2);
    core.saveState(st, s);
    expect(mem.has(core.STORAGE_KEY)).toBe(true);
    expect(core.loadState(st).traces.klang.gain).toBe(2);
    const bad = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
    };
    expect(core.loadState(bad)).toEqual(fresh());
    expect(() => core.saveState(bad, s)).not.toThrow();
    expect(core.loadState(null)).toEqual(fresh());
  });
});

describe('filtre per kilde', () => {
  it('standard: alt av, LP 2000 Hz, HP 100 Hz, 12 dB/okt for begge kilder', () => {
    const s = fresh();
    for (const id of ['mic', 'klang'] as const) {
      expect(s.filters[id]).toEqual({ lp: { on: false, freq: 2000 }, hp: { on: false, freq: 100 }, slope: 12 });
    }
  });
  it('setFilter/setFilterSlope: per kilde, klemt og validert', () => {
    const s = fresh();
    core.setFilter(s, 'klang', 'lp', { on: true, freq: 500 });
    expect(s.filters.klang.lp).toEqual({ on: true, freq: 500 });
    expect(s.filters.mic.lp.on).toBe(false);
    core.setFilter(s, 'mic', 'hp', { freq: 2 });
    expect(s.filters.mic.hp).toEqual({ on: false, freq: 10 });
    core.setFilter(s, 'mic', 'hp', { freq: 1e6 });
    expect(s.filters.mic.hp.freq).toBe(core.FILTER_FREQ_MAX);
    core.setFilter(s, 'mic', 'hp', { freq: NaN });
    expect(s.filters.mic.hp.freq).toBe(core.FILTER_FREQ_MAX);
    core.setFilter(s, 'mic', 'bp' as 'lp', { on: true });
    core.setFilter(s, 'x' as 'mic', 'lp', { on: true });
    expect(s.filters.mic.lp.on).toBe(false);
    core.setFilterSlope(s, 'mic', 24);
    expect(s.filters.mic.slope).toBe(24);
    core.setFilterSlope(s, 'mic', 18 as 24);
    expect(s.filters.mic.slope).toBe(24);
    expect(s.filters.klang.slope).toBe(12);
    core.reset(s);
    expect(s.filters).toEqual(fresh().filters);
  });
  it('lagres og lastes; gamle data uten filtre og ugyldige felt gir standard', () => {
    const s = fresh();
    core.setFilter(s, 'mic', 'hp', { on: true, freq: 250 });
    core.setFilterSlope(s, 'klang', 24);
    const back = core.deserialize(core.serialize(s));
    expect(back.filters).toEqual(s.filters);
    const old = core.deserialize(JSON.stringify({ timePerDiv: 0.002 }));
    expect(old.filters).toEqual(fresh().filters);
    expect(old.timePerDiv).toBe(0.002);
    const bad = core.deserialize(
      JSON.stringify({ filters: { mic: { lp: { on: 'ja', freq: -5 }, slope: 6 }, klang: 'x' } }),
    );
    expect(bad.filters).toEqual(fresh().filters);
  });
});

describe('spekterreferanse (overtoner)', () => {
  it('standard «ingen», settes, valideres, lagres og lastes', () => {
    const s = core.defaultState();
    expect(s.spectrumRef).toBe('ingen');
    core.setSpectrumRef(s, 'firkant');
    expect(s.spectrumRef).toBe('firkant');
    core.setSpectrumRef(s, 'sinus' as never);
    expect(s.spectrumRef).toBe('firkant');
    expect(core.deserialize(core.serialize(s)).spectrumRef).toBe('firkant');
    const d = JSON.parse(core.serialize(s));
    d.spectrumRef = 'tull';
    expect(core.deserialize(JSON.stringify(d)).spectrumRef).toBe('ingen');
    delete d.spectrumRef;
    expect(core.deserialize(JSON.stringify(d)).spectrumRef).toBe('ingen');
    core.reset(s);
    expect(s.spectrumRef).toBe('ingen');
  });
});

describe('tuner-referanse', () => {
  it('standard 440, bare gyldige verdier, lagres og lastes', () => {
    const s = core.defaultState();
    expect(s.tunerA4).toBe(440);
    core.setTunerA4(s, 442);
    expect(s.tunerA4).toBe(442);
    core.setTunerA4(s, 500);
    expect(s.tunerA4).toBe(442);
    expect(core.deserialize(core.serialize(s)).tunerA4).toBe(442);
  });
});

describe('spektervalg', () => {
  it('snitt og Nyquist er på som standard, kan slås av og lagres', () => {
    const s = core.defaultState();
    expect([s.spectrumAvg, s.spectrumNyquist]).toEqual([true, true]);
    core.toggleSpectrumAvg(s);
    core.toggleSpectrumNyquist(s);
    const t = core.deserialize(core.serialize(s));
    expect([t.spectrumAvg, t.spectrumNyquist]).toEqual([false, false]);
  });
});
