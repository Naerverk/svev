// «Lagre bilde»: skjermbildet + innstillinger og måleverdier som tekst under, lastes ned som PNG.
import { freqParts, num, sig, snapshotFilename, timeParts } from './format';
import type { MeasureView } from './types';

interface Row {
  label: string;
  color: string;
  m: MeasureView | null;
}

export interface SnapshotInfo {
  title: string;
  settings: string[];
  rows: Row[];
  date?: Date;
}

function measureText(m: MeasureView | null): string {
  if (!m) return 'ingen data';
  const f = m.frequency ? freqParts(m.frequency, 4) : null;
  const p = m.period ? timeParts(m.period, 3) : null;
  return [
    `Frekvens ${f ? `${f.value} ${f.unit}` : '—'}`,
    `Periode ${p ? `${p.value} ${p.unit}` : '—'}`,
    `Topp–topp ${m.vpp != null && m.vpp > 0 ? sig(m.vpp, 2) : '—'}`,
    `Nivå ${m.rmsDbfs == null ? '—' : m.rmsDbfs === -Infinity ? '\u2212∞' : num(m.rmsDbfs, 0)} dBFS`,
  ].join('   ');
}

/** Lager PNG-en (returnerer lerretet) uten å laste ned. */
export function composeSnapshot(screen: HTMLCanvasElement, info: SnapshotInfo): HTMLCanvasElement {
  const W = screen.width;
  const scale = Math.max(1, W / 900);
  const pad = Math.round(20 * scale);
  const line = Math.round(22 * scale);
  const settingsLines = Math.ceil(info.settings.length / 2);
  const bandH = pad * 2 + line * (1 + settingsLines + info.rows.length) + Math.round(8 * scale);
  const out = document.createElement('canvas');
  out.width = W;
  out.height = screen.height + bandH;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#0D1512';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(screen, 0, 0);

  const mono = (px: number, w = 400) => `${w} ${Math.round(px * scale)}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
  let y = screen.height + pad;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#E7F0EB';
  ctx.font = `700 ${Math.round(16 * scale)}px 'Space Grotesk', Inter, system-ui, sans-serif`;
  ctx.fillText(info.title, pad, y);
  const d = info.date ?? new Date();
  ctx.textAlign = 'right';
  ctx.font = mono(13);
  ctx.fillStyle = '#9FB5A9';
  ctx.fillText(d.toLocaleString('nb-NO'), W - pad, y);
  ctx.textAlign = 'left';
  y += line + Math.round(4 * scale);

  ctx.font = mono(13);
  const colW = (W - pad * 2) / 2;
  info.settings.forEach((s, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    ctx.fillText(s, pad + col * colW, y + row * line);
  });
  y += settingsLines * line + Math.round(4 * scale);

  for (const r of info.rows) {
    ctx.fillStyle = r.color;
    ctx.fillRect(pad, y + Math.round(6 * scale), Math.round(14 * scale), Math.round(4 * scale));
    ctx.font = mono(13, 600);
    ctx.fillText(r.label, pad + Math.round(22 * scale), y);
    ctx.font = mono(13);
    ctx.fillStyle = '#E7F0EB';
    ctx.fillText(measureText(r.m), pad + Math.round(120 * scale), y);
    y += line;
  }
  return out;
}

export function saveSnapshot(screen: HTMLCanvasElement, info: SnapshotInfo): void {
  const date = info.date ?? new Date();
  const out = composeSnapshot(screen, { ...info, date });
  out.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = snapshotFilename(date);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, 'image/png');
}
