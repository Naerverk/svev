import { describe, expect, it } from 'vitest';
import { autoWindowMs, DEFAULT_VIEW, formatZoom, parseView, stepWindow } from './view';

describe('visningsvindu', () => {
  it('stepWindow følger 1–2–5-trinn og stopper i endene', () => {
    expect(stepWindow(45, 1)).toBe(100);
    expect(stepWindow(45, -1)).toBe(20);
    expect(stepWindow(2, -1)).toBe(2);
    expect(stepWindow(200, 1)).toBe(200);
  });
  it('autoWindowMs gir 3–10 perioder av laveste tone', () => {
    expect(autoWindowMs([440, 443])).toBe(10);
    expect(autoWindowMs([220, 880])).toBe(20);
    expect(autoWindowMs([20])).toBe(200);
    expect(autoWindowMs([])).toBe(DEFAULT_VIEW.windowMs);
    for (const f of [30, 100, 261.63, 1000]) {
      const periods = (autoWindowMs([f]) / 1000) * f;
      expect(periods).toBeGreaterThanOrEqual(3);
      expect(periods).toBeLessThanOrEqual(10);
    }
  });
  it('parseView validerer', () => {
    expect(parseView(null)).toEqual(DEFAULT_VIEW);
    expect(parseView('tull')).toEqual(DEFAULT_VIEW);
    expect(parseView(JSON.stringify({ windowMs: 100, yZoom: 2 }))).toEqual({ windowMs: 100, yZoom: 2 });
    expect(parseView(JSON.stringify({ windowMs: 7, yZoom: 3 }))).toEqual(DEFAULT_VIEW);
  });
  it('formatZoom', () => {
    expect(formatZoom(0.5)).toBe('×½');
    expect(formatZoom(4)).toBe('×4');
  });
});
