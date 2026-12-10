import { describe, expect, it } from 'vitest';
import { createKlangSource, createMicSource, KLANG_ACTIVE_MS, listInputDevices, MicError, toMicError } from './sources';

describe('createKlangSource', () => {
  it('fyller ringbuffer, sampleRate fra meldingene, aktiv mens data kommer', () => {
    let t = 0;
    const s = createKlangSource({ seconds: 2, now: () => t });
    expect(s.id).toBe('klang');
    expect(s.sampleRate).toBe(0);
    expect(s.active).toBe(false);
    expect(s.readLatest(new Float32Array(4))).toBe(0);
    expect(Number.isNaN(s.latestTime)).toBe(true);
    s.push(Float32Array.from([1, 2, 3, 4]), 48000);
    expect(s.sampleRate).toBe(48000);
    expect(s.totalWritten).toBe(4);
    expect(s.active).toBe(true);
    const out = new Float32Array(2);
    expect(s.readLatest(out)).toBe(2);
    expect([...out]).toEqual([3, 4]);
    t = KLANG_ACTIVE_MS + 1;
    expect(s.active).toBe(false);
    expect(Number.isFinite(s.latestTime)).toBe(true);
  });
  it('ny samplerate gir ny buffer, ugyldig samplerate ignoreres, clear', () => {
    const s = createKlangSource();
    s.push(new Float32Array(10), 48000);
    s.push(new Float32Array(5), 44100);
    expect(s.sampleRate).toBe(44100);
    expect(s.totalWritten).toBe(5);
    s.push(new Float32Array(5), 0);
    s.push(new Float32Array(5), NaN);
    expect(s.totalWritten).toBe(5);
    s.clear();
    expect(s.totalWritten).toBe(0);
    expect(s.active).toBe(false);
  });
  it('kapasitet ≥ 2 s', () => {
    const s = createKlangSource();
    s.push(new Float32Array(48000 * 3), 48000);
    const out = new Float32Array(48000 * 3);
    expect(s.readLatest(out)).toBe(48000 * 3);
  });
});

describe('mikrofon', () => {
  it('lager ingenting før start, og feiler tydelig uten nettleser', async () => {
    const m = createMicSource();
    expect(m.running).toBe(false);
    expect(m.active).toBe(false);
    expect(m.sampleRate).toBe(0);
    expect(m.totalWritten).toBe(0);
    await expect(m.start()).rejects.toBeInstanceOf(MicError);
    await expect(m.stop()).resolves.toBeUndefined();
    expect(await listInputDevices()).toEqual([]);
  });
  it('setDevice uten å gå lagrer bare id', async () => {
    const m = createMicSource({ deviceId: 'a' });
    await m.setDevice('b');
    expect(m.deviceId).toBe('b');
  });
  it('oversetter feil til norske meldinger', () => {
    expect(toMicError({ name: 'NotAllowedError' }).code).toBe('denied');
    expect(toMicError({ name: 'NotFoundError' }).code).toBe('notfound');
    expect(toMicError({ name: 'NotReadableError' }).code).toBe('busy');
    expect(toMicError(new Error('x')).code).toBe('unknown');
    expect(toMicError(null).message).toMatch(/mikrofonen/i);
    const e = new MicError('insecure', 'x');
    expect(toMicError(e)).toBe(e);
  });
});

describe('filter på inngangen', () => {
  it('klang: samplene filtreres før ringbufferen, endring tømmer bufferen', () => {
    const s = createKlangSource();
    const off = { lp: { on: false, freq: 2000 }, hp: { on: false, freq: 100 }, slope: 12 as const };
    expect(s.setFilter(off)).toBe(false);
    s.push(new Float32Array(4800).fill(0.5), 48000);
    const out = new Float32Array(1);
    s.readLatest(out);
    expect(out[0]).toBe(0.5); // av: uendret
    expect(s.filterMagnitudeDb(1000)).toBe(0);
    // HP på: bufferen tømmes, DC fjernes
    expect(s.setFilter({ ...off, hp: { on: true, freq: 50 } })).toBe(true);
    expect(s.totalWritten).toBe(0);
    expect(s.filterMagnitudeDb(50)).toBeCloseTo(-3.01, 1);
    for (let i = 0; i < 20; i++) s.push(new Float32Array(4800).fill(0.5), 48000);
    s.readLatest(out);
    expect(Math.abs(out[0])).toBeLessThan(1e-3);
    expect(s.active).toBe(true);
  });
});
