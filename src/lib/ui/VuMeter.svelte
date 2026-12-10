<script lang="ts">
  // Stereo topp-meter. Oppdateres i egen rAF-løkke direkte på DOM (ingen per-frame-reaktivitet).
  interface Props {
    read: () => { left: number; right: number };
    live: boolean;
    floorDb?: number;
    /** Valgfri: kalles ca. 4 ganger i sekundet med høyeste topp (0–1). */
    onpeak?: (peak: number) => void;
  }

  let { read, live, floorDb = -60, onpeak }: Props = $props();

  let barL: HTMLDivElement | undefined = $state();
  let barR: HTMLDivElement | undefined = $state();

  function toPos(peak: number): number {
    if (!(peak > 0)) return 0;
    const db = 20 * Math.log10(peak);
    return Math.max(0, Math.min(1, (db - floorDb) / -floorDb));
  }

  function set(el: HTMLDivElement | undefined, v: number) {
    if (el) el.style.clipPath = `inset(${((1 - v) * 100).toFixed(2)}% 0 0 0)`;
  }

  $effect(() => {
    if (!live) {
      set(barL, 0);
      set(barR, 0);
      return;
    }
    let id = 0;
    let l = 0;
    let r = 0;
    let last = performance.now();
    let lastReport = 0;
    let maxPeak = 0;
    const loop = (t: number) => {
      const dt = Math.max(0, (t - last) / 1000);
      last = t;
      const p = read();
      const decay = dt * 0.9; // ca. 54 dB/s fall
      l = Math.max(toPos(p.left), l - decay);
      r = Math.max(toPos(p.right), r - decay);
      set(barL, l);
      set(barR, r);
      maxPeak = Math.max(maxPeak, p.left, p.right);
      if (onpeak && t - lastReport > 250) {
        onpeak(maxPeak);
        maxPeak = 0;
        lastReport = t;
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  });
</script>

<div class="vu" role="img" aria-label="Nivåmeter venstre og høyre">
  <div class="ch"><div class="bar" bind:this={barL}></div></div>
  <div class="ch"><div class="bar" bind:this={barR}></div></div>
</div>

<style>
  .vu {
    display: flex;
    gap: 6px;
    flex: 1;
    min-height: 0;
  }
  .ch {
    position: relative;
    width: 14px;
    background: var(--master-sunken);
    border-radius: 4px;
    overflow: hidden;
  }
  .bar {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      to top,
      var(--vu-green) 0,
      var(--vu-green) 70%,
      var(--vu-yellow) 70%,
      var(--vu-yellow) 88%,
      var(--vu-red) 88%
    );
    clip-path: inset(100% 0 0 0);
  }
</style>
