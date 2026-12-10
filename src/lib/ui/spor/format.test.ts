import { describe, expect, it } from 'vitest';
import { FILTER_STEPS, filterEditText, formatFilterFreq, parseNumber, stepFrom } from './format';

describe('filterformat', () => {
  it('trinn 10 Hz – 20 kHz i 1–2–5', () => {
    expect(FILTER_STEPS).toEqual([10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]);
  });
  it('formatFilterFreq', () => {
    expect(formatFilterFreq(100)).toBe('100 Hz');
    expect(formatFilterFreq(35.4)).toBe('35 Hz');
    expect(formatFilterFreq(2000)).toBe('2,0 kHz');
    expect(formatFilterFreq(1250)).toBe('1,25 kHz');
    expect(formatFilterFreq(12000)).toBe('12 kHz');
  });
  it('redigering: «1,2k» tolkes, tekst tilbake', () => {
    expect(parseNumber('1,2k')).toBe(1200);
    expect(parseNumber('500 Hz')).toBe(500);
    expect(filterEditText(1200)).toBe('1,2k');
    expect(filterEditText(2000)).toBe('2k');
    expect(filterEditText(150)).toBe('150');
  });
  it('stepFrom: fra verdi mellom trinn', () => {
    expect(stepFrom(FILTER_STEPS, 1200, 1)).toBe(2000);
    expect(stepFrom(FILTER_STEPS, 1200, -1)).toBe(1000);
    expect(stepFrom(FILTER_STEPS, 1000, 1)).toBe(2000);
    expect(stepFrom(FILTER_STEPS, 20000, 1)).toBe(20000);
    expect(stepFrom(FILTER_STEPS, 10, -1)).toBe(10);
  });
});

describe('filterSummary', () => {
  it('bare aktive filtre', async () => {
    const { filterSummary } = await import('./format');
    const off = { lp: { on: false, freq: 2000 }, hp: { on: false, freq: 100 }, slope: 12 as const };
    expect(filterSummary(off)).toBeNull();
    expect(filterSummary({ ...off, lp: { on: true, freq: 2000 } })).toBe('LP 2,0 kHz · 12 dB/okt');
    expect(filterSummary({ ...off, lp: { on: true, freq: 500 }, hp: { on: true, freq: 100 }, slope: 24 })).toBe(
      'HP 100 Hz · LP 500 Hz · 24 dB/okt',
    );
  });
});
