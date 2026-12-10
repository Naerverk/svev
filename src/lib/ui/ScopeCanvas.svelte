<script lang="ts" module>
  export interface ScopeTrace {
    color: string;
    width: number; // linjebredde i CSS-piksler
    alpha?: number;
    scale?: number; // 1 = ±1 fyller høyden
    hidden?: boolean; // ikke tegn (triggeren kan fortsatt bruke sporet)
  }

  /** Ett bilde: én buffer per spor (null = ikke tegn). */
  export type ScopeFrame = ReadonlyArray<Float32Array | null>;

  /**
   * Finn en stigende nullgjennomgang så nær slutten (nyeste data) som mulig, slik at `win` sampler
   * får plass etterpå. Hysterese relativt til signalnivået, og brøkdel-posisjon (lineær interpolasjon)
   * så kurven ikke hopper ett sample fram og tilbake. Returnerer -1 hvis ingen finnes.
   */
  export function findTrigger(d: Float32Array, win: number): number {
    const last = d.length - win;
    if (last < 2) return -1;
    // Søk bare i de nyeste dataene (lav forsinkelse), men nok til flere perioder av lave toner.
    const from = Math.max(1, last - Math.max(win, 4096));
    let peak = 0;
    for (let i = from; i <= last; i++) {
      const v = Math.abs(d[i]);
      if (v > peak) peak = v;
    }
    if (peak < 1e-5) return -1;
    const hyst = peak * 0.05;
    // Baklengs: første kryssing (fra slutten) som har vært tydelig negativ like før.
    for (let i = last; i > from; i--) {
      if (d[i - 1] <= 0 && d[i] > 0) {
        let armed = false;
        for (let k = i - 1; k >= from && k >= i - 4096; k--) {
          if (d[k] < -hyst) {
            armed = true;
            break;
          }
          if (d[k] > hyst) break;
        }
        if (armed) {
          const a = d[i - 1];
          const b = d[i];
          return i - 1 + a / (a - b);
        }
      }
    }
    return -1;
  }
</script>

<script lang="ts">
  import { drawScreenGrid, squareDivsX, SCREEN_BG_RGB } from './draw';

  interface Props {
    traces: ScopeTrace[];
    /** Kalles hvert bilde når `live`, ellers én gang per endring. Skal ikke trigge Svelte-reaktivitet. */
    source: () => ScopeFrame;
    live: boolean;
    /** 'screen' = felles oscilloskoprutenett (kvadratiske ruter, ticks) med etterlys når live. */
    grid?: 'full' | 'axis' | 'screen';
    /** Etterlys (kun 'screen'): andel av forrige bilde som viskes ut per bilde. */
    fade?: number;
    /**
     * Indeks til sporet det trigges på (live), eller en prioritert liste: første spor som gir en
     * trigger brukes. Samme startindeks brukes for alle spor, så faseforholdet bevares. -1 = ingen.
     */
    trigger?: number | readonly number[];
    /** Antall sampler som vises (live). Uten verdi vises hele bufferen. */
    window?: number;
    /** Høyde i px, eller CSS-lengde (f.eks. '100%'). */
    height?: number | string;
    dim?: boolean;
    radius?: number;
    /** Frys bildet (live). */
    hold?: boolean;
    /** Endres for å tegne ett nytt rent bilde mens `hold` er på. */
    refresh?: number;
  }

  let {
    traces,
    source,
    live,
    grid = 'full',
    fade = 0.42,
    trigger = 0,
    window: win,
    height = 240,
    dim = false,
    radius = 8,
    hold = false,
    refresh = 0,
  }: Props = $props();

  const BG = '#0D1512';
  const GRID = '#1A2821';
  const AXIS_FULL = '#2B3D34';
  const AXIS_MINI = '#1F2E27';

  let canvas: HTMLCanvasElement | undefined = $state();
  let size = $state({ w: 0, h: 0, dpr: 1 });

  $effect(() => {
    const c = canvas;
    if (!c) return;
    const ro = new ResizeObserver(() => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      if (w === size.w && h === size.h && dpr === size.dpr) return;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      size = { w, h, dpr };
    });
    ro.observe(c);
    return () => ro.disconnect();
  });

  function draw(
    frame: ScopeFrame,
    tr: ScopeTrace[],
    useTrigger: boolean,
    w: number,
    h: number,
    dpr: number,
    afterglow = useTrigger,
  ) {
    const ctx = canvas?.getContext('2d');
    if (!ctx || w === 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    if (grid === 'screen') {
      // Etterlys: forrige bilde blekner mot bakgrunnen, rutenettet tegnes skarpt over.
      ctx.fillStyle = afterglow ? `rgba(${SCREEN_BG_RGB},${fade})` : BG;
      ctx.fillRect(0, 0, w, h);
      drawScreenGrid(ctx, w, h, squareDivsX(w, h), 8, false);
    } else {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, w, h);
    }

    // rutenett
    ctx.lineWidth = 1;
    if (grid === 'full') {
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      for (let i = 1; i < 10; i++) {
        const x = Math.round((i * w) / 10) + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let i = 1; i < 4; i++) {
        if (i === 2) continue;
        const y = Math.round((i * h) / 4) + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
    }
    if (grid !== 'screen') {
      ctx.strokeStyle = grid === 'full' ? AXIS_FULL : AXIS_MINI;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(h / 2) + 0.5);
      ctx.lineTo(w, Math.round(h / 2) + 0.5);
      ctx.stroke();
    }

    // utsnitt
    let offset = 0;
    let count = -1;
    if (useTrigger && win && win > 1) {
      count = win;
      const cands = typeof trigger === 'number' ? [trigger] : trigger;
      let fallback = -1;
      for (const k of cands) {
        const t = k >= 0 ? frame[k] : null;
        if (!t || t.length <= win) continue;
        if (fallback < 0) fallback = t.length - win;
        const i = findTrigger(t, win);
        if (i >= 0) {
          offset = i;
          fallback = -1;
          break;
        }
      }
      if (fallback >= 0) offset = fallback;
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let k = 0; k < tr.length; k++) {
      const d = frame[k];
      const s = tr[k];
      if (!d || !s || s.hidden || d.length < 2) continue;
      const start = Math.min(Math.floor(offset), Math.max(0, d.length - 2));
      const frac = offset - Math.floor(offset); // brøkdel av sample: kryssingen havner på x = 0
      // ett ekstra sample i enden fyller gapet etter brøkdel-forskyvningen
      const n = count > 0 ? Math.min(count + 1, d.length - start) : d.length;
      if (n < 2) continue;
      const amp = (s.scale ?? 1) * (h / 2);
      const mid = h / 2;
      const dx = w / Math.max(1, (count > 0 ? count : n) - 1);
      ctx.globalAlpha = s.alpha ?? 1;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      // ved mange sampler per piksel: min/maks per kolonne holder kurven tett og rask
      if (n > w * 3) {
        const per = n / w;
        for (let x = 0; x < w; x++) {
          const a = start + Math.floor(x * per);
          const b = Math.min(start + n, start + Math.floor((x + 1) * per));
          let lo = Infinity;
          let hi = -Infinity;
          for (let i = a; i < b; i++) {
            const v = d[i];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          if (lo === Infinity) continue;
          if (x === 0) ctx.moveTo(x, mid - hi * amp);
          else ctx.lineTo(x, mid - hi * amp);
          ctx.lineTo(x, mid - lo * amp);
        }
      } else {
        for (let i = 0; i < n; i++) {
          const y = mid - d[start + i] * amp;
          if (i === 0) ctx.moveTo(-frac * dx, y);
          else ctx.lineTo((i - frac) * dx, y);
        }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // statisk tegning: reagerer på endringer i source/traces/størrelse
  $effect(() => {
    if (live) return;
    const { w, h, dpr } = size;
    const tr = traces.map((t) => ({ ...t }));
    const frame = source();
    draw(frame, tr, false, w, h, dpr);
  });

  // live-tegning: egen rAF-løkke, leser props utenfor sporing
  $effect(() => {
    if (!live || !canvas) return;
    let id = 0;
    let held = false;
    let drawnRefresh = -1;
    const loop = () => {
      if (!hold) draw(source(), traces, true, size.w, size.h, size.dpr);
      // Ved HOLD: ett rent bilde uten etterlys når HOLD slås på, og igjen ved hver `refresh`.
      else if (!held || refresh !== drawnRefresh) {
        draw(source(), traces, true, size.w, size.h, size.dpr, false);
        drawnRefresh = refresh;
      }
      held = hold;
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  });
</script>

<canvas
  bind:this={canvas}
  class:dim
  style:height={typeof height === 'number' ? `${height}px` : height}
  style:border-radius="{radius}px"
  aria-hidden="true"
></canvas>

<style>
  canvas {
    display: block;
    width: 100%;
    background: #0d1512;
    transition: opacity 0.2s;
  }
  canvas.dim {
    opacity: 0.45;
  }
</style>
