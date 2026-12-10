<script lang="ts">
  // Tidsvisning for spor: 10 × 8 ruter, etterlys, trigger-markør og målemarkører.
  // Tegning skjer i en egen rAF-løkke som leser rammer via `getFrame` – ingen Svelte-reaktivitet per bilde.
  import { DIVS_X, DIVS_Y, type Cursors, type SourceId, type TraceFrame, type TraceView } from './types';
  import { formatTime, freqParts, num, sig } from './format';
  import { drawScreenGrid, drawOverlayText, TRIGGER_COLOR } from '../draw';

  interface Props {
    traces: TraceView[];
    getFrame: (id: SourceId) => TraceFrame | null;
    timePerDiv: number;
    yPerDiv: number;
    trigger: { source: SourceId; level: number; edge: 'rising' | 'falling' };
    /** Gain på trigger-sporet (markøren står der signalet krysser nivået på skjermen). */
    triggerGain: number;
    triggerColor?: string;
    /** Triggerpunktets plass i ruter fra venstre kant (vises som liten markør øverst). */
    triggerDiv?: number;
    hold: boolean;
    cursors: Cursors;
    overlay: { tl: string; tc: string; tr: string; bl: string; br: string };
    oncursors: (c: Partial<Cursors>) => void;
    ontriggerlevel: (level: number) => void;
    /** Bytter triggerflanke (klikk på «TRIG ↑/↓» i skjermteksten). */
    onedge?: () => void;
    /** Linjer over bunnteksten (f.eks. aktive filtre per spor), i sporfargen. Tas med i lagret bilde. */
    notes?: { text: string; color: string }[];
    /** Fosfor-etterlys: andel av forrige bilde som visker ut per bilde (0–1). */
    fade?: number;
  }

  let {
    traces,
    getFrame,
    timePerDiv,
    yPerDiv,
    trigger,
    triggerGain,
    triggerColor = TRIGGER_COLOR,
    triggerDiv = 0,
    hold,
    cursors,
    overlay,
    oncursors,
    ontriggerlevel,
    onedge,
    notes = [],
    fade = 0.42,
  }: Props = $props();

  let box: HTMLDivElement | undefined = $state();
  let gridCanvas: HTMLCanvasElement | undefined = $state();
  let traceCanvas: HTMLCanvasElement | undefined = $state();
  let size = $state({ w: 0, h: 0, dpr: 1 });

  $effect(() => {
    const el = box;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      if (w === size.w && h === size.h && dpr === size.dpr) return;
      size = { w, h, dpr };
    });
    ro.observe(el);
    return () => ro.disconnect();
  });

  // Rutenett: tegnes kun ved størrelsesendring.
  $effect(() => {
    const { w, h, dpr } = size;
    const c = gridCanvas;
    if (!c || w === 0) return;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScreenGrid(ctx, w, h);
  });

  // Spor-lerretet skaleres ved størrelsesendring (tømmes da).
  $effect(() => {
    const { w, h, dpr } = size;
    const c = traceCanvas;
    if (!c || w === 0) return;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  });

  function drawTrace(ctx: CanvasRenderingContext2D, f: TraceFrame, t: TraceView, w: number, h: number) {
    const { data, start, count } = f;
    if (!(count > 0) || !Number.isFinite(start) || data.length < 2) return;
    const xs = w / count; // px per sampel
    const k = (t.gain / yPerDiv) * (h / DIVS_Y);
    const mid = h / 2;
    const i0 = Math.max(0, Math.floor(start));
    const i1 = Math.min(data.length - 1, Math.ceil(start + count));
    if (i1 - i0 < 1) return;
    ctx.beginPath();
    if (xs < 0.5) {
      // mange sampler per piksel: min/maks per kolonne
      let pen = false;
      for (let x = 0; x < w; x++) {
        const a = Math.max(i0, Math.floor(start + x / xs));
        const b = Math.min(i1 + 1, Math.floor(start + (x + 1) / xs));
        let lo = Infinity;
        let hi = -Infinity;
        for (let i = a; i < b; i++) {
          const v = data[i];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        if (lo === Infinity || Number.isNaN(lo) || Number.isNaN(hi)) {
          pen = false;
          continue;
        }
        if (!pen) ctx.moveTo(x, mid - hi * k);
        else ctx.lineTo(x, mid - hi * k);
        ctx.lineTo(x + 0.5, mid - lo * k);
        pen = true;
      }
    } else {
      let pen = false;
      for (let i = i0; i <= i1; i++) {
        const v = data[i];
        if (Number.isNaN(v)) {
          pen = false;
          continue;
        }
        const x = (i - start) * xs;
        const y = mid - v * k;
        if (!pen) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        pen = true;
      }
    }
    // glød + skarp linje
    ctx.strokeStyle = t.color;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  /** `clean`: visk ut alt (ingen etterlys) – brukes for det frosne bildet i HOLD. */
  function render(clean = false) {
    const c = traceCanvas;
    const { w, h, dpr } = size;
    if (!c || w === 0 || c.width !== Math.round(w * dpr)) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // etterlys: visk ut en andel av forrige bilde mot gjennomsiktig (rutenettet ligger under)
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0,0,0,${clean ? 1 : fade})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const t of traces) {
      const f = getFrame(t.id);
      if (f) drawTrace(ctx, f, t, w, h);
    }
  }

  $effect(() => {
    if (!traceCanvas) return;
    if (hold) {
      // HOLD: ett siste bilde uten etterlys (også ved ny størrelse/skala mens bildet er fryst).
      render(true);
      return;
    }
    let id = 0;
    const loop = () => {
      render();
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  });

  // ---------- trigger-markør (høyre kant) ----------
  const trigDiv = $derived((trigger.level * triggerGain) / yPerDiv); // ruter fra midten
  const trigPct = $derived(50 - (Math.max(-DIVS_Y / 2, Math.min(DIVS_Y / 2, trigDiv)) / DIVS_Y) * 100);
  const trigOff = $derived(Math.abs(trigDiv) > DIVS_Y / 2);

  function levelFromDiv(div: number) {
    const d = Math.max(-DIVS_Y / 2, Math.min(DIVS_Y / 2, div));
    const lvl = (d * yPerDiv) / Math.max(1e-9, triggerGain);
    ontriggerlevel(Math.round(lvl * 1000) / 1000);
  }

  // ---------- generell drahjelper for markører ----------
  type DragKind = 'trig' | 't1' | 't2' | 'v1' | 'v2';
  let dragging = $state<DragKind | null>(null);

  function posToDiv(e: PointerEvent, axis: 'x' | 'y'): number {
    const r = box!.getBoundingClientRect();
    if (axis === 'x') return Math.max(0, Math.min(DIVS_X, ((e.clientX - r.left) / r.width) * DIVS_X));
    return Math.max(-DIVS_Y / 2, Math.min(DIVS_Y / 2, (0.5 - (e.clientY - r.top) / r.height) * DIVS_Y));
  }

  function apply(kind: DragKind, e: PointerEvent) {
    if (kind === 'trig') levelFromDiv(posToDiv(e, 'y'));
    else if (kind === 't1' || kind === 't2') oncursors({ [kind]: round2(posToDiv(e, 'x')) });
    else oncursors({ [kind]: round2(posToDiv(e, 'y')) });
  }
  const round2 = (v: number) => Math.round(v * 100) / 100;

  function down(kind: DragKind) {
    return (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const el = e.currentTarget as HTMLElement;
      el.setPointerCapture(e.pointerId);
      el.focus();
      dragging = kind;
      apply(kind, e);
    };
  }
  function move(kind: DragKind) {
    return (e: PointerEvent) => {
      if (dragging === kind) apply(kind, e);
    };
  }
  function up(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    dragging = null;
  }

  function key(kind: DragKind) {
    return (e: KeyboardEvent) => {
      const big = e.shiftKey ? 1 : 0.1;
      let d = 0;
      const horiz = kind === 't1' || kind === 't2';
      if (e.key === (horiz ? 'ArrowRight' : 'ArrowUp')) d = big;
      else if (e.key === (horiz ? 'ArrowLeft' : 'ArrowDown')) d = -big;
      else if (e.key === 'PageUp') d = 1;
      else if (e.key === 'PageDown') d = -1;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') d = big;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') d = -big;
      else return;
      e.preventDefault();
      if (kind === 'trig') levelFromDiv(trigDiv + d);
      else if (horiz) oncursors({ [kind]: round2(Math.max(0, Math.min(DIVS_X, cursors[kind] + d))) });
      else oncursors({ [kind]: round2(Math.max(-DIVS_Y / 2, Math.min(DIVS_Y / 2, cursors[kind] + d))) });
    };
  }

  // ---------- avlesning ----------
  const dt = $derived(Math.abs(cursors.t2 - cursors.t1) * timePerDiv);
  const refGain = $derived(triggerGain || 1);
  const dv = $derived((Math.abs(cursors.v2 - cursors.v1) * yPerDiv) / refGain);
  const invDt = $derived(dt > 0 ? freqParts(1 / dt) : null);
  const tText = (t: number) => formatTime(t * timePerDiv);
  const vText = (v: number) => num((v * yPerDiv) / refGain, 3);

  const edgeArrow = $derived(trigger.edge === 'rising' ? '↑' : '↓');

  // ---------- eksport ----------
  /** Setter sammen skjermen (rutenett, spor, markører, hjørnetekster) i full oppløsning. */
  export function capture(): HTMLCanvasElement | null {
    const { w, h, dpr } = size;
    if (!gridCanvas || !traceCanvas || w === 0) return null;
    const out = document.createElement('canvas');
    out.width = Math.round(w * dpr);
    out.height = Math.round(h * dpr);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(gridCanvas, 0, 0);
    ctx.drawImage(traceCanvas, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // trigger-markør
    const ty = (trigPct / 100) * h;
    ctx.fillStyle = triggerColor;
    ctx.beginPath();
    ctx.moveTo(w, ty);
    ctx.lineTo(w - 16, ty - 9);
    ctx.lineTo(w - 16, ty + 9);
    ctx.closePath();
    ctx.fill();
    if (cursors.enabled) {
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(231,240,235,0.85)';
      for (const t of [cursors.t1, cursors.t2]) {
        const x = Math.round((t / DIVS_X) * w) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(253,224,171,0.85)';
      for (const v of [cursors.v1, cursors.v2]) {
        const y = Math.round((0.5 - v / DIVS_Y) * h) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.restore();
      drawOverlayText(ctx, w, h, {
        tl: `Δt ${formatTime(dt)}  1/Δt ${invDt ? `${invDt.value} ${invDt.unit}` : '—'}  ΔV ${num(dv, 3)}`,
        tlOffset: 26,
      });
    }
    drawOverlayText(ctx, w, h, { ...overlay, trColor: triggerColor });
    if (notes.length) {
      const fs = w < 520 ? 11 : 14;
      ctx.save();
      ctx.font = `${fs}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      const lh = fs + 4;
      notes.forEach((n, i) => {
        ctx.fillStyle = n.color;
        ctx.fillText(n.text, 18, h - 12 - fs - (notes.length - i) * lh);
      });
      ctx.restore();
    }
    return out;
  }
</script>

<div class="screen scr" bind:this={box} style:--trig={triggerColor}>
  <canvas class="layer" bind:this={gridCanvas} aria-hidden="true"></canvas>
  <canvas class="layer" bind:this={traceCanvas} aria-hidden="true"></canvas>

  {#if triggerDiv > 0}
    <svg class="tpos" style:left="{(triggerDiv / DIVS_X) * 100}%" viewBox="0 0 14 9" width="14" height="9" aria-hidden="true"
      ><path d="M0 0 H14 L7 9 Z" /></svg
    >
  {/if}
  <div class="scr-ov top">
    <span aria-hidden="true">{overlay.tl}</span>
    <span aria-hidden="true">{overlay.tc}</span>
    {#if onedge}
      <button
        type="button"
        class="trig-text edge"
        aria-label="Triggerflanke: {edgeArrow === '↑' ? 'stigende' : 'fallende'}. Trykk for å bytte til {edgeArrow === '↑' ? 'fallende' : 'stigende'}."
        title="Bytt flanke (stigende/fallende)"
        onclick={onedge}>{overlay.tr}</button
      >
    {:else}
      <span class="trig-text" aria-hidden="true">{overlay.tr}</span>
    {/if}
  </div>
  {#if notes.length}
    <div class="scr-ov notes" aria-hidden="true">
      {#each notes as n (n.text)}<span style:color={n.color}>{n.text}</span>{/each}
    </div>
  {/if}
  <div class="scr-ov bottom" aria-hidden="true">
    <span>{overlay.bl}</span>
    <span>{overlay.br}</span>
  </div>

  {#if hold}
    <span class="hold-badge" aria-hidden="true">HOLD</span>
  {/if}

  {#if cursors.enabled}
    {#each ['t1', 't2'] as const as k (k)}
      <div
        class="cur vert"
        class:active={dragging === k}
        style:left="{(cursors[k] / DIVS_X) * 100}%"
        role="slider"
        tabindex="0"
        aria-label="Tidsmarkør {k}"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={DIVS_X}
        aria-valuenow={cursors[k]}
        aria-valuetext={tText(cursors[k])}
        onpointerdown={down(k)}
        onpointermove={move(k)}
        onpointerup={up}
        onpointercancel={up}
        onkeydown={key(k)}
      >
        <span class="line"></span>
        <span class="tag">{k}</span>
      </div>
    {/each}
    {#each ['v1', 'v2'] as const as k (k)}
      <div
        class="cur horiz"
        class:active={dragging === k}
        style:top="{(0.5 - cursors[k] / DIVS_Y) * 100}%"
        role="slider"
        tabindex="0"
        aria-label="Spenningsmarkør {k}"
        aria-orientation="vertical"
        aria-valuemin={-DIVS_Y / 2}
        aria-valuemax={DIVS_Y / 2}
        aria-valuenow={cursors[k]}
        aria-valuetext={vText(cursors[k])}
        onpointerdown={down(k)}
        onpointermove={move(k)}
        onpointerup={up}
        onpointercancel={up}
        onkeydown={key(k)}
      >
        <span class="line"></span>
        <span class="tag">{k}</span>
      </div>
    {/each}
    <div class="readout" role="status" aria-label="Avlesning fra målemarkører">
      <span><b>Δt</b> {formatTime(dt)}</span>
      <span><b>1/Δt</b> {invDt ? `${invDt.value} ${invDt.unit}` : '—'}</span>
      <span><b>ΔV</b> {sig(dv, 3)}</span>
    </div>
  {/if}

  <div
    class="trig"
    class:active={dragging === 'trig'}
    class:off={trigOff}
    style:top="{trigPct}%"
    role="slider"
    tabindex="0"
    aria-label="Triggernivå ({edgeArrow === '↑' ? 'stigende' : 'fallende'} flanke)"
    aria-orientation="vertical"
    aria-valuemin={-(DIVS_Y / 2) * yPerDiv / Math.max(1e-9, triggerGain)}
    aria-valuemax={(DIVS_Y / 2) * yPerDiv / Math.max(1e-9, triggerGain)}
    aria-valuenow={trigger.level}
    aria-valuetext={num(trigger.level, 2)}
    onpointerdown={down('trig')}
    onpointermove={move('trig')}
    onpointerup={up}
    onpointercancel={up}
    onkeydown={key('trig')}
  >
    <span class="trig-line"></span>
    <svg viewBox="0 0 18 20" width="18" height="20" aria-hidden="true"><path d="M18 10 L0 0 L0 20 Z" /></svg>
  </div>
</div>

<style>
  .screen {
    width: 100%;
    aspect-ratio: 10 / 8;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .tpos {
    position: absolute;
    top: 0;
    margin-left: -7px;
    fill: var(--trig);
    pointer-events: none;
  }
  .trig-text {
    color: var(--trig);
  }
  /* Filterlinjer: rett over bunnteksten, venstrejustert. */
  .notes {
    bottom: 34px;
    flex-direction: column;
    justify-content: flex-end;
    align-items: flex-start;
    gap: 4px;
  }
  @media (max-width: 560px) {
    .notes {
      bottom: 24px;
      gap: 2px;
    }
  }
  /* Flanke-bytte: ser ut som skjermteksten, men er en knapp med 44 px trykkflate. */
  .edge {
    position: relative;
    pointer-events: auto;
    padding: 0 4px;
    margin: 0 -4px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font: inherit;
    line-height: inherit;
    color: var(--trig);
    text-decoration: underline dotted rgba(255, 181, 71, 0.6);
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .edge::after {
    content: '';
    position: absolute;
    inset: -13px -6px;
  }
  .edge:hover {
    background: rgba(255, 181, 71, 0.14);
  }
  .edge:focus-visible {
    outline: 2px solid #7dd3fc;
    outline-offset: 2px;
  }
  .hold-badge {
    position: absolute;
    top: 40px;
    right: 34px;
    font-family: var(--font-mono);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 2px;
    color: var(--screen);
    background: var(--screen-text-strong);
    padding: 3px 8px;
    border-radius: 4px;
    pointer-events: none;
  }

  /* trigger-markør: håndtak på høyre kant, stiplet linje over skjermen */
  .trig {
    position: absolute;
    right: 0;
    width: 44px;
    height: 44px;
    margin-top: -22px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    cursor: ns-resize;
    touch-action: none;
    border-radius: 6px;
  }
  .trig svg {
    fill: var(--trig);
    filter: drop-shadow(0 0 3px rgba(0, 0, 0, 0.6));
  }
  .trig.off svg {
    opacity: 0.5;
  }
  .trig-line {
    position: absolute;
    right: 0;
    top: 50%;
    width: 2000px;
    border-top: 1px dashed var(--trig);
    opacity: 0.32;
    pointer-events: none;
  }
  .trig:hover .trig-line,
  .trig.active .trig-line,
  .trig:focus-visible .trig-line {
    opacity: 0.8;
  }
  .trig:focus-visible {
    outline-color: #7dd3fc;
    outline-offset: -3px;
  }

  /* målemarkører */
  .cur {
    position: absolute;
    touch-action: none;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .cur.vert {
    top: 0;
    bottom: 0;
    width: 44px;
    margin-left: -22px;
    cursor: ew-resize;
  }
  .cur.horiz {
    left: 0;
    right: 44px;
    height: 44px;
    margin-top: -22px;
    cursor: ns-resize;
  }
  .cur .line {
    position: absolute;
    pointer-events: none;
  }
  .cur.vert .line {
    top: 0;
    bottom: 0;
    left: 50%;
    border-left: 1.5px dashed rgba(231, 240, 235, 0.75);
  }
  .cur.horiz .line {
    left: 0;
    right: 0;
    top: 50%;
    border-top: 1.5px dashed rgba(253, 224, 171, 0.75);
  }
  .cur .tag {
    position: absolute;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 4px;
    background: #e7f0eb;
    color: var(--screen);
    pointer-events: none;
  }
  .cur.vert .tag {
    bottom: 40px;
  }
  .cur.horiz .tag {
    left: 10px;
    background: #fde0ab;
  }
  .cur:hover .line,
  .cur.active .line,
  .cur:focus-visible .line {
    border-color: #ffffff;
  }
  .cur:focus-visible {
    outline-color: #7dd3fc;
    outline-offset: -3px;
  }
  .readout {
    position: absolute;
    left: 18px;
    top: 40px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border-radius: 8px;
    background: rgba(13, 21, 18, 0.85);
    border: 1px solid var(--screen-axis);
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--screen-text-strong);
    pointer-events: none;
  }
  .readout b {
    display: inline-block;
    min-width: 4ch;
    font-weight: 600;
    color: var(--screen-text);
  }

  @media (max-width: 560px) {
    .readout {
      left: 10px;
      top: 30px;
      font-size: 11px;
      padding: 6px 8px;
    }
    .hold-badge {
      top: 30px;
      right: 26px;
      font-size: 11px;
    }
  }
</style>
