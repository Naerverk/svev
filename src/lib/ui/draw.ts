// Felles tegnehjelpere for oscilloskopskjermene i klang og spor (canvas). Fargene følger
// CSS-tokenene i tokens.css (--screen, --grid, --grid-axis, --trigger …).

export const SCREEN_BG = '#0D1512';
/** SCREEN_BG som rgb-tripel (for etterlys med alfa). */
export const SCREEN_BG_RGB = '13,21,18';
export const GRID = '#1C2B24';
export const AXIS = '#2F4439';
export const SCREEN_TEXT = '#9FB5A9';
export const SCREEN_TEXT_STRONG = '#E7F0EB';
export const TRIGGER_COLOR = '#FFB547';
export const PHOSPHOR = '#4BE39B';
export const MIC = '#7DD3FC';

const px = (v: number) => Math.round(v) + 0.5;

/** Standard rutenett (spor): 10 × 8 ruter. */
export const DIVS_X = 10;
export const DIVS_Y = 8;

/** Antall ruter i bredden som gir (nesten) kvadratiske ruter med `divsY` ruter i høyden. Alltid partall. */
export function squareDivsX(w: number, h: number, divsY = DIVS_Y): number {
  if (!(w > 0) || !(h > 0)) return DIVS_X;
  return Math.max(2, Math.round((w / (h / divsY)) / 2) * 2);
}

/** Bakgrunn, ruter (standard 10 × 8), midtakser med små ticks (5 per rute). */
export function drawScreenGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  divsX: number = DIVS_X,
  divsY: number = DIVS_Y,
  fill = true,
): void {
  if (fill) {
    ctx.fillStyle = SCREEN_BG;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = GRID;
  ctx.beginPath();
  for (let i = 1; i < divsX; i++) {
    const x = px((i * w) / divsX);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let i = 1; i < divsY; i++) {
    const y = px((i * h) / divsY);
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  const cx = px(w / 2);
  const cy = px(h / 2);
  const tick = Math.max(4, Math.min(7, w / 140));
  ctx.strokeStyle = AXIS;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  for (let i = 1; i < divsX * 5; i++) {
    const x = px((i * w) / (divsX * 5));
    ctx.moveTo(x, cy - tick);
    ctx.lineTo(x, cy + tick);
  }
  for (let i = 1; i < divsY * 5; i++) {
    const y = px((i * h) / (divsY * 5));
    ctx.moveTo(cx - tick, y);
    ctx.lineTo(cx + tick, y);
  }
  ctx.stroke();
}

export interface OverlayText {
  tl?: string;
  tc?: string;
  tr?: string;
  bl?: string;
  br?: string;
  trColor?: string;
  tlOffset?: number;
}

/** Hjørnetekster som i DOM-overlegget (brukes ved lagring av bilde). */
export function drawOverlayText(ctx: CanvasRenderingContext2D, w: number, h: number, t: OverlayText): void {
  const fs = w < 520 ? 11 : 14;
  ctx.save();
  ctx.font = `${fs}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
  ctx.textBaseline = 'top';
  const top = 12 + (t.tlOffset ?? 0);
  const bottom = h - 12 - fs;
  const L = 18;
  const R = w - 34;
  ctx.fillStyle = SCREEN_TEXT;
  if (t.tl) {
    ctx.textAlign = 'left';
    ctx.fillText(t.tl, L, top);
  }
  if (t.tc) {
    ctx.textAlign = 'center';
    ctx.fillText(t.tc, (L + R) / 2, top);
  }
  if (t.tr) {
    ctx.textAlign = 'right';
    ctx.fillStyle = t.trColor ?? SCREEN_TEXT;
    ctx.fillText(t.tr, R, top);
    ctx.fillStyle = SCREEN_TEXT;
  }
  if (t.bl) {
    ctx.textAlign = 'left';
    ctx.fillText(t.bl, L, bottom);
  }
  if (t.br) {
    ctx.textAlign = 'right';
    ctx.fillText(t.br, R, bottom);
  }
  ctx.restore();
}
