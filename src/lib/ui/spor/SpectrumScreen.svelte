<script lang="ts">
  // Spekter: log-frekvens 20 Hz–20 kHz, dBFS-akse, ett spor per kilde, toppfrekvens markert.
  // Egen rAF-løkke; spekteret hentes via `getSpectrum` (beregnes høyst ~30 ganger i sekundet).
  import type { SourceId, SpectrumFrame, TraceView } from './types';
  import { formatFreq } from './format';
  import { AXIS, GRID, SCREEN_BG, SCREEN_TEXT } from '../draw';
  import {
    expectedLevels,
    harmonicFreqs,
    HARMONIC_REFS,
    peakNear,
    refineFundamental,
    type HarmonicRef,
  } from '../../scope/harmonics';
  import { averageSpectrum } from '../../scope/dsp';

  interface Props {
    traces: TraceView[];
    getSpectrum: (id: SourceId) => SpectrumFrame | null;
    hold: boolean;
    overlay: { tl: string; tr: string };
    /**
     * Filterkurver (respons i dB, 0 dB = passbånd øverst) per spor med aktivt filter, tegnet som
     * svak linje i sporfargen over spekteret, med forklaring øverst til høyre.
     */
    filters?: { id: SourceId; color: string; text: string; db: (f: number) => number }[];
    /** Topp-frekvenser (oppdateres sjeldent) for skjermleser. */
    onpeaks?: (p: Partial<Record<SourceId, number | null>>) => void;
    /**
     * Målt grunntone per spor (Hz, fra måleverdiene). Gir overtonemarkører ved n·f (opp til 20 kHz,
     * aldri over Nyquist) i sporfargen.
     */
    fundamentals?: Partial<Record<SourceId, number | null>>;
    /** Referansekurve: forventet nivå per overtone relativt til målt grunntone-topp. */
    reference?: HarmonicRef;
    /** Gjennomsnitt av effekten over flere målinger (≈ 0,2 s) i stedet for lett utjevning. */
    average?: boolean;
    /** Vis Nyquist-grensen (aksen går litt forbi den). Av: aksen slutter på 20 kHz uten markering. */
    nyquist?: boolean;
  }

  let {
    traces,
    getSpectrum,
    hold,
    overlay,
    filters = [],
    onpeaks,
    fundamentals = {},
    reference = 'ingen',
    average = false,
    nyquist = true,
  }: Props = $props();

  const F_MIN = 20;
  const F_MAX = 20000;
  /** Aksen går litt forbi Nyquist (når samplerate er kjent), så grensen synes som egen linje. */
  const NYQ_MARGIN = 1.1;
  const DB_MIN = -100;
  const DB_MAX = 0;
  const PAD_L = 44; // plass til dB-tall
  const PAD_B = 26; // plass til Hz-tall
  const PAD_T = 36;
  const PAD_R = 16;

  let box: HTMLDivElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();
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

  $effect(() => {
    const { w, h, dpr } = size;
    if (!canvas || w === 0) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    draw(); // tegn umiddelbart (også i HOLD)
  });

  // glattede spektre (dB), én per kilde
  const smooth = new Map<SourceId, Float32Array>();
  // effekt-gjennomsnitt (lineær effekt) når `average` er på
  const power = new Map<SourceId, Float32Array>();
  /** Vekt for ny måling i gjennomsnittet: ≈ 0,2 s tidskonstant ved ~30 spektre i sekundet. */
  const AVG_ALPHA = 0.15;
  const last = new Map<SourceId, { sr: number; size: number }>();
  const peaks: Partial<Record<SourceId, number | null>> = {};

  const LOG_MIN = Math.log10(F_MIN);
  // Øvre akse: 20 kHz uten kjent samplerate, ellers Nyquist · 1,1 (settes i drawFrame).
  let fTop = F_MAX;
  let LOG_SPAN = Math.log10(F_MAX) - LOG_MIN;

  function xOf(f: number, pw: number) {
    return PAD_L + ((Math.log10(f) - LOG_MIN) / LOG_SPAN) * pw;
  }
  function yOf(db: number, ph: number) {
    const d = Math.max(DB_MIN, Math.min(DB_MAX, db));
    return PAD_T + ((DB_MAX - d) / (DB_MAX - DB_MIN)) * ph;
  }

  function update() {
    for (const t of traces) {
      const s = getSpectrum(t.id);
      if (!s) {
        smooth.delete(t.id);
        power.delete(t.id);
        peaks[t.id] = null;
        continue;
      }
      let sm = smooth.get(t.id);
      const fresh = !sm || sm.length !== s.db.length;
      if (fresh) {
        sm = Float32Array.from(s.db);
        smooth.set(t.id, sm);
      }
      if (average) {
        let pw = power.get(t.id);
        if (fresh || !pw || pw.length !== s.db.length) {
          pw = Float32Array.from(s.db, (d) => 10 ** (d / 10));
          power.set(t.id, pw);
        }
        averageSpectrum(pw, s.db, AVG_ALPHA, sm!);
      } else {
        power.delete(t.id);
        if (!fresh) for (let i = 0; i < sm!.length; i++) sm![i] = sm![i] * 0.55 + s.db[i] * 0.45;
      }
      last.set(t.id, { sr: s.sampleRate, size: s.size });
    }
  }

  function findPeak(db: Float32Array, sr: number, n: number): number | null {
    const binHz = sr / n;
    const a = Math.max(1, Math.ceil(F_MIN / binHz));
    const b = Math.min(db.length - 2, Math.floor(F_MAX / binHz));
    let bi = -1;
    let bv = -Infinity;
    for (let i = a; i <= b; i++) {
      if (db[i] > bv) {
        bv = db[i];
        bi = i;
      }
    }
    if (bi < 0 || bv < -75) return null;
    // parabelinterpolasjon
    const l = db[bi - 1];
    const r = db[bi + 1];
    const den = l - 2 * bv + r;
    const off = den !== 0 ? (0.5 * (l - r)) / den : 0;
    return (bi + Math.max(-0.5, Math.min(0.5, off))) * binHz;
  }

  function drawFrame(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const pw = w - PAD_L - PAD_R;
    const ph = h - PAD_T - PAD_B;
    ctx.fillStyle = SCREEN_BG;
    ctx.fillRect(0, 0, w, h);

    // Nyquist (høyeste blant sporene som vises) bestemmer øvre akse
    let nyq = 0;
    if (nyquist) {
      for (const t of traces) {
        const m = last.get(t.id);
        if (m && smooth.has(t.id)) nyq = Math.max(nyq, m.sr / 2);
      }
    }
    fTop = nyq > 0 ? Math.max(F_MAX, nyq * NYQ_MARGIN) : F_MAX;
    LOG_SPAN = Math.log10(fTop) - LOG_MIN;

    const small = w < 520;
    ctx.font = `${small ? 10 : 12}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
    ctx.lineWidth = 1;

    // dB-linjer
    ctx.strokeStyle = GRID;
    ctx.fillStyle = SCREEN_TEXT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.beginPath();
    for (let db = DB_MAX; db >= DB_MIN; db -= 20) {
      const y = Math.round(yOf(db, ph)) + 0.5;
      ctx.moveTo(PAD_L, y);
      ctx.lineTo(w - PAD_R, y);
      ctx.fillText(db === 0 ? '0' : `−${-db}`, PAD_L - 6, y);
    }
    ctx.stroke();

    // frekvenslinjer: tiere sterke, 2 og 5 svake
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let dec = 10; dec <= 10000; dec *= 10) {
      for (let m = 1; m < 10; m++) {
        const f = dec * m;
        if (f < F_MIN || f > fTop) continue;
        const x = Math.round(xOf(f, pw)) + 0.5;
        const major = m === 1;
        ctx.strokeStyle = major ? AXIS : GRID;
        ctx.globalAlpha = major || m === 2 || m === 5 ? 1 : 0.5;
        ctx.beginPath();
        ctx.moveTo(x, PAD_T);
        ctx.lineTo(x, PAD_T + ph);
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (major || m === 2 || m === 5) {
          if (small && !major && m !== 5) continue;
          ctx.textAlign = x > w - PAD_R - 16 ? 'right' : 'center';
          ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x, PAD_T + ph + 6);
        }
      }
    }
    for (const f of [F_MIN, F_MAX, fTop]) {
      const x = Math.round(xOf(f, pw)) + 0.5;
      ctx.strokeStyle = AXIS;
      ctx.beginPath();
      ctx.moveTo(x, PAD_T);
      ctx.lineTo(x, PAD_T + ph);
      ctx.stroke();
    }

    // Over Nyquist finnes ingen frekvenser: svakt skravert felt + stiplet linje «Nyquist»
    if (nyq > 0) {
      const xn = Math.round(xOf(nyq, pw)) + 0.5;
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(xn, PAD_T, PAD_L + pw - xn, ph);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = SCREEN_TEXT;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(xn, PAD_T);
      ctx.lineTo(xn, PAD_T + ph);
      ctx.stroke();
      ctx.restore();
    }
    // Overtonemarkører (rad per spor øverst i plottet) – etiketter/forklaring flyttes under dem.
    const markerFs = small ? 9 : 11;
    const markerRows = traces.filter((t) => fundamentals[t.id] && smooth.has(t.id)).length;
    const topInset = markerRows * (markerFs + 12);

    // spektre
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_L, PAD_T, pw, ph);
    ctx.clip();
    ctx.lineJoin = 'round';
    let labelRow = 0;
    for (const t of traces) {
      const sm = smooth.get(t.id);
      const meta = last.get(t.id);
      if (!sm || !meta) continue;
      const binHz = meta.sr / meta.size;
      ctx.beginPath();
      let prevX = -1;
      let colMax = -Infinity;
      let started = false;
      const i0 = Math.max(1, Math.floor(F_MIN / binHz));
      const i1 = Math.min(sm.length - 1, Math.ceil(fTop / binHz));
      for (let i = i0; i <= i1; i++) {
        const x = Math.round(xOf(i * binHz, pw));
        const v = sm[i];
        if (x === prevX) {
          if (v > colMax) colMax = v;
          continue;
        }
        if (prevX >= 0) {
          const y = yOf(colMax, ph);
          if (!started) {
            ctx.moveTo(prevX, y);
            started = true;
          } else ctx.lineTo(prevX, y);
        }
        prevX = x;
        colMax = v;
      }
      if (prevX >= 0) ctx.lineTo(prevX, yOf(colMax, ph));
      // fyll svakt under kurven
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.lineTo(prevX, PAD_T + ph);
      ctx.lineTo(xOf(i0 * binHz, pw), PAD_T + ph);
      ctx.closePath();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = t.color;
      ctx.fill();
      ctx.globalAlpha = 1;

      // topp
      const pf = findPeak(sm, meta.sr, meta.size);
      peaks[t.id] = pf;
      if (pf) {
        const x = Math.round(xOf(pf, pw)) + 0.5;
        const pdb = sm[Math.round(pf / binHz)];
        const y = yOf(pdb, ph);
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = t.color;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, PAD_T + ph);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        ctx.fillStyle = t.color;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        const label = formatFreq(pf, 4);
        ctx.font = `600 ${small ? 11 : 13}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
        const tw = ctx.measureText(label).width;
        let lx = x + 8;
        if (lx + tw > PAD_L + pw - 4) lx = x - 8 - tw;
        const ly = Math.max(PAD_T + 4 + topInset, y - 22 - labelRow * 18);
        ctx.fillStyle = 'rgba(13,21,18,0.8)';
        ctx.fillRect(lx - 4, ly - 2, tw + 8, 18);
        ctx.fillStyle = t.color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(label, lx, ly);
        ctx.font = `${small ? 10 : 12}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
        labelRow++;
      }
    }
    // overtonemarkører n·f og referansekurve (forventet nivå per overtone)
    const refInfo = HARMONIC_REFS.find((r) => r.value === reference);
    const refLegend: { color: string; text: string }[] = [];
    traces.forEach((t, ti) => {
      const fm = fundamentals[t.id];
      const sm = smooth.get(t.id);
      const meta = last.get(t.id);
      if (!fm || !sm || !meta) return;
      const f0 = refineFundamental(sm, meta.sr / meta.size, fm, meta.sr);
      const hs = harmonicFreqs(f0, meta.sr);
      if (!hs.length) return;
      const fs = markerFs;
      ctx.font = `600 ${fs}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const yTop = PAD_T + 1 + ti * (fs + 12);
      let lastLabelX = -Infinity;
      for (const hm of hs) {
        const x = Math.round(xOf(hm.freq, pw)) + 0.5;
        // tynn strek over hele plottet
        ctx.strokeStyle = t.color;
        ctx.globalAlpha = 0.22;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, PAD_T);
        ctx.lineTo(x, PAD_T + ph);
        ctx.stroke();
        // liten trekant øverst
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = t.color;
        ctx.beginPath();
        ctx.moveTo(x - 4, yTop);
        ctx.lineTo(x + 4, yTop);
        ctx.lineTo(x, yTop + 6);
        ctx.closePath();
        ctx.fill();
        // tall for de første (når det er plass)
        if (hm.n <= 20 && x - lastLabelX >= (small ? 14 : 18)) {
          ctx.fillText(String(hm.n), x, yTop + 7);
          lastLabelX = x;
        }
      }
      ctx.globalAlpha = 1;

      if (reference !== 'ingen') {
        const binHz = meta.sr / meta.size;
        const l1 = peakNear(sm, binHz, f0);
        if (l1 === null) return;
        const lv = expectedLevels(reference, hs, l1);
        ctx.strokeStyle = t.color;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 4]);
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        lv.forEach((p, i) => {
          const x = xOf(p.freq, pw);
          const y = yOf(p.db, ph);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1.8;
        for (const p of lv) {
          if (p.db < DB_MIN) continue;
          ctx.fillStyle = SCREEN_BG;
          ctx.beginPath();
          ctx.arc(xOf(p.freq, pw), yOf(p.db, ph), 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (refInfo) refLegend.push({ color: t.color, text: `○ Ref. ${refInfo.short}` });
      }
    });

    // «Nyquist»-etikett (loddrett, med bakgrunn) langs den stiplede linjen, over spekteret
    if (nyq > 0) {
      const xn = Math.round(xOf(nyq, pw)) + 0.5;
      const label = `Nyquist ${formatFreq(nyq, 3)}`;
      ctx.font = `600 ${small ? 10 : 12}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
      const tw = ctx.measureText(label).width;
      const fh = small ? 10 : 12;
      const ly = PAD_T + ph - fh - 10;
      ctx.fillStyle = 'rgba(13,21,18,0.85)';
      ctx.fillRect(xn - 6 - tw - 4, ly - 3, tw + 8, fh + 6);
      ctx.fillStyle = SCREEN_TEXT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(label, xn - 6, ly);
    }

    // filterkurver (over spekteret): stiplet, svak linje i sporfargen
    if (filters.length) {
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.globalAlpha = 0.75;
      for (const fc of filters) {
        ctx.strokeStyle = fc.color;
        ctx.beginPath();
        for (let x = 0; x <= pw; x += 2) {
          const f = Math.pow(10, LOG_MIN + (x / pw) * LOG_SPAN);
          const y = yOf(fc.db(f), ph);
          if (x === 0) ctx.moveTo(PAD_L + x, y);
          else ctx.lineTo(PAD_L + x, y);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // forklaring (filter og overtonereferanse) øverst til høyre i plottet
    // overtonereferanse øverst til venstre (under markørradene), der spekteret sjelden når opp
    if (refLegend.length) {
      const fs = small ? 10 : 12;
      ctx.font = `600 ${fs}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      refLegend.forEach((r, i) => {
        const tw = ctx.measureText(r.text).width;
        const x = PAD_L + 8;
        const y = PAD_T + 6 + topInset + i * (fs + 8);
        ctx.fillStyle = 'rgba(13,21,18,0.8)';
        ctx.fillRect(x - 5, y - 3, tw + 10, fs + 6);
        ctx.fillStyle = r.color;
        ctx.fillText(r.text, x, y);
      });
    }
    const notes = filters.map((fc) => ({ color: fc.color, text: `– – ${fc.text}` }));
    if (notes.length) {
      const fs = small ? 10 : 12;
      ctx.font = `600 ${fs}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      notes.forEach((fc, i) => {
        const label = fc.text;
        const tw = ctx.measureText(label).width;
        const x = w - PAD_R - 6;
        const y = PAD_T + 6 + topInset + i * (fs + 8);
        ctx.fillStyle = 'rgba(13,21,18,0.8)';
        ctx.fillRect(x - tw - 5, y - 3, tw + 10, fs + 6);
        ctx.fillStyle = fc.color;
        ctx.fillText(label, x, y);
      });
    }

    // hjørnetekster
    ctx.font = `${small ? 11 : 14}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
    ctx.fillStyle = SCREEN_TEXT;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(overlay.tl, PAD_L + 6, 12);
    ctx.textAlign = 'right';
    ctx.fillText(overlay.tr, w - (small ? 10 : 18), 12);
  }

  function draw() {
    const { w, h, dpr } = size;
    const ctx = canvas?.getContext('2d');
    if (!ctx || w === 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawFrame(ctx, w, h);
  }

  $effect(() => {
    if (hold || !canvas) return;
    let id = 0;
    let n = 0;
    let lastReport = 0;
    const loop = (ts: number) => {
      if (n++ % 2 === 0) {
        update();
        draw();
        if (onpeaks && ts - lastReport > 500) {
          lastReport = ts;
          onpeaks({ ...peaks });
        }
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  });

  // ved endring av overlegg/spor i HOLD: tegn på nytt med lagrede data
  $effect(() => {
    void overlay.tl;
    void overlay.tr;
    void traces.length;
    void filters.map((f) => f.text).join();
    void reference;
    void nyquist;
    void fundamentals.klang;
    void fundamentals.mic;
    if (hold) draw();
  });

  export function capture(): HTMLCanvasElement | null {
    if (!canvas || size.w === 0) return null;
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    out.getContext('2d')!.drawImage(canvas, 0, 0);
    return out;
  }
</script>

<div class="screen scr" bind:this={box}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
  {#if hold}
    <span class="hold-badge" aria-hidden="true">Hold</span>
  {/if}
</div>

<style>
  .screen {
    width: 100%;
    aspect-ratio: 10 / 8;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .hold-badge {
    position: absolute;
    top: 40px;
    right: 18px;
    font-family: var(--font-mono);
    font-size: 13px;
    font-weight: 600;
    color: var(--screen);
    background: var(--screen-text-strong);
    padding: 3px 8px;
    border-radius: 4px;
  }
</style>
