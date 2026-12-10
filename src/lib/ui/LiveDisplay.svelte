<script lang="ts" module>
  export interface LegendItem {
    color: string;
    text: string;
    active: boolean;
    /** Sporet er skjult i hovedskjermen (klikk på forklaringen for å vise/skjule). */
    hidden?: boolean;
  }
</script>

<script lang="ts">
  // klangs hovedskjerm: visningsvalg i en rad over skjermen (samme stil som spor), og
  // oscilloskopskjerm med felles ramme, rutenett og hjørnetekster.
  import ScopeCanvas, { type ScopeFrame, type ScopeTrace } from './ScopeCanvas.svelte';
  import PmButton from './PmButton.svelte';
  import Segmented from './Segmented.svelte';
  import { formatZoom, stepWindow, WINDOW_STEPS_MS, Y_ZOOMS } from './view';

  interface Props {
    legend: LegendItem[];
    beatText: string;
    /** Valgfritt navn på aktivt akkord-/instrumentvalg, vises foran svevningsteksten. */
    selectionText?: string | null;
    live: boolean;
    traces: ScopeTrace[];
    source: () => ScopeFrame;
    window?: number;
    trigger?: number | readonly number[];
    windowMs: number;
    peakText: string;
    phosphor?: string;
    /** Valgt tidsvindu (trinn) og amplitudezoom. */
    viewMs: number;
    yZoom: number;
    onviewms: (ms: number) => void;
    onyzoom: (z: number) => void;
    onauto: () => void;
    onsync: () => void;
    /** Vis/skjul kanalspor nr. `i` i hovedskjermen (klikk på forklaringen). */
    ontoggletrace?: (i: number) => void;
    /** Hvilket spor skjermen låser på (trigger). */
    trigValue?: string;
    trigOptions?: { value: string; label: string }[];
    ontrig?: (v: string) => void;
    /** Frys bildet (bare live). */
    hold?: boolean;
    /** Øk for å ta et nytt fryst bilde mens HOLD er på (auto-hold). */
    refresh?: number;
    onhold?: () => void;
    /** Visningsmodus: beregnet (ideell, alle starter ved t = 0) eller målt (fra lydmotoren). */
    mode?: 'beregnet' | 'maalt';
    onmode?: (m: 'beregnet' | 'maalt') => void;
    /** Tekst nede til venstre, f.eks. «BEREGNET». */
    modeLabel?: string;
  }

  let {
    legend,
    beatText,
    selectionText = null,
    live,
    traces,
    source,
    window: win,
    trigger = 0,
    windowMs,
    peakText,
    phosphor = 'var(--phosphor)',
    viewMs,
    yZoom,
    onviewms,
    onyzoom,
    onauto,
    onsync,
    ontoggletrace,
    trigValue = 'auto',
    trigOptions = [],
    ontrig,
    hold = false,
    refresh = 0,
    onhold,
    mode = 'beregnet',
    onmode,
    modeLabel,
  }: Props = $props();

  const minMs = WINDOW_STEPS_MS[0];
  const maxMs = WINDOW_STEPS_MS[WINDOW_STEPS_MS.length - 1];
  const zoomValue = $derived(String(yZoom));
</script>

<section class="live" aria-label="Summert signal" style:--ph={phosphor}>
  <div class="app-bar">
    <div class="group">
      <div class="win" role="group" aria-label="Tidsvindu">
        <PmButton dir={-1} label="Kortere tidsvindu" disabled={viewMs <= minMs} onclick={() => onviewms(stepWindow(viewMs, -1))} />
        <span class="win-val" aria-live="polite"><span class="cap">VINDU</span>≈ {windowMs} ms</span>
        <PmButton dir={1} label="Lengre tidsvindu" disabled={viewMs >= maxMs} onclick={() => onviewms(stepWindow(viewMs, 1))} />
      </div>
      <div class="yz">
        <span class="cap" aria-hidden="true">Y</span>
        <Segmented
          label="Amplitudezoom"
          size="lg"
          value={zoomValue}
          options={Y_ZOOMS.map((z) => ({ value: String(z), label: formatZoom(z), aria: `Amplitudezoom ${formatZoom(z)}` }))}
          onchange={(v) => onyzoom(Number(v))}
        />
      </div>
    </div>
    <div class="group">
      {#if onmode}
        <Segmented
          label="Visning"
          size="lg"
          value={mode}
          options={[
            { value: 'beregnet', label: 'Beregnet', aria: 'Beregnet visning: alle kanaler starter ved t = 0 og står stille' },
            { value: 'maalt', label: 'Målt', aria: 'Målt visning: signalet fra lydmotoren' },
          ]}
          onchange={(v) => onmode(v as 'beregnet' | 'maalt')}
        />
      {/if}
      {#if ontrig}
        <label class="trig" title="Sporet skjermen låser på. Auto = laveste tone, slik at den står i ro.">
          <span class="cap">TRIGG</span>
          <select class="tool sel" value={trigValue} onchange={(e) => ontrig(e.currentTarget.value)}>
            {#each trigOptions as o (o.value)}
              <option value={o.value}>{o.label}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if onhold}
        <button type="button" class="tool" class:on={hold} aria-pressed={hold} disabled={!live} onclick={onhold}
          title="Vis et rent, fryst bilde. Endrer du noe, tas et nytt bilde automatisk.">HOLD</button
        >
      {/if}
      <button type="button" class="tool" onclick={onauto} title="Vis ca. 3–10 perioder av laveste tone, Y ×1">Auto</button>
      <button type="button" class="tool" onclick={onsync} title="Start alle oscillatorer på nytt samtidig (nullstiller faseforholdet)"
        >Synk fase</button
      >
    </div>
  </div>

  <div class="scr">
    <ScopeCanvas {traces} {source} {live} {hold} {refresh} grid="screen" window={win} {trigger} height="100%" radius={0} />
    <div class="scr-ov top legend-row">
      <span class="legend">
        {#each legend as l, i (i)}
          {#if ontoggletrace}
            <button
              type="button"
              class="item toggle"
              class:off={!l.active}
              class:hidden={l.hidden}
              aria-pressed={!l.hidden}
              aria-label="{l.hidden ? 'Vis' : 'Skjul'} spor {l.text}"
              title="{l.hidden ? 'Vis' : 'Skjul'} sporet i skjermen"
              onclick={() => ontoggletrace(i)}><span class="sw" style:background={l.color}></span>{l.text}</button
            >
          {:else}
            <span class="item" class:off={!l.active}><span class="sw" style:background={l.color}></span>{l.text}</span>
          {/if}
        {/each}
        <span class="item sum"><span class="sw"></span>SUM</span>
      </span>
      <span class="beat-box">
        {#if selectionText}<span class="selection">{selectionText}</span>{/if}
        <span class="beat" aria-live="polite">{beatText}</span>
      </span>
    </div>
    <div class="scr-ov bottom foot-row">
      <span
        >{modeLabel ?? (live ? 'LIVE' : 'FORHÅNDSVISNING')} · {live ? 'vindu' : 'vinduslengde'} {windowMs} ms</span
      >
      <span>{peakText}</span>
    </div>
  </div>
</section>

<style>
  .live {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 16px;
  }
  .win {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .win-val {
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
    min-width: 13ch;
    justify-content: center;
    font-family: var(--font-mono);
    font-size: 16px;
    font-weight: 600;
  }
  .cap {
    font-family: var(--font-sans);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 1px;
    color: var(--muted);
  }
  .yz {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .yz :global(button) {
    font-family: var(--font-mono);
    padding: 0 12px;
  }
  .tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 16px;
    white-space: nowrap;
    font-size: 14px;
    font-weight: 500;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
  }
  .tool:hover {
    border-color: var(--line-thumb);
  }
  .tool.on {
    background: var(--text);
    border-color: var(--text);
    color: #fff;
    font-weight: 600;
  }
  .tool:disabled {
    opacity: 0.5;
  }
  .trig {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .sel {
    appearance: none;
    -webkit-appearance: none;
    font: inherit;
    font-size: 14px;
    color: var(--text);
    padding-right: 32px;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%233F4642' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 11px center;
    cursor: pointer;
  }

  .scr {
    height: var(--screen-h);
  }
  /* ≥ 700 px: skjermen fyller høyden som er igjen i vinduet (se tokens.css). */
  @media (min-width: 700px) {
    .live {
      flex: 1 1 auto;
      min-height: 0;
    }
    .scr {
      flex: 1 1 0;
      height: auto;
      min-height: var(--screen-min);
    }
  }
  .scr :global(canvas) {
    position: absolute;
    inset: 0;
    width: 100%;
  }
  .legend-row .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    min-width: 0;
    white-space: normal;
  }
  .item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    color: var(--screen-text-2);
  }
  .item.off {
    opacity: 0.4;
  }
  /* Forklaringen er også en av/på-bryter for kanalsporet (summen vises alltid). */
  .toggle {
    position: relative;
    pointer-events: auto;
    padding: 0 4px;
    margin: 0 -4px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font: inherit;
    line-height: inherit;
    cursor: pointer;
  }
  .toggle::after {
    content: '';
    position: absolute;
    inset: -6px -3px;
  }
  .toggle:hover {
    background: rgba(231, 240, 235, 0.1);
  }
  .toggle:focus-visible {
    outline: 2px solid #7dd3fc;
    outline-offset: 2px;
  }
  .toggle.hidden {
    text-decoration: line-through;
    text-decoration-color: rgba(201, 214, 207, 0.7);
    opacity: 0.5;
  }
  .toggle.hidden .sw {
    background: transparent !important;
    box-shadow: inset 0 0 0 1px currentColor;
  }
  .sw {
    width: 14px;
    height: 3px;
    border-radius: 2px;
  }
  .sum {
    font-weight: 600;
    color: var(--screen-text-strong);
  }
  .sum .sw {
    height: 4px;
    background: var(--ph);
  }
  .beat-box {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    flex: none;
    text-align: right;
  }
  .selection {
    font-weight: 600;
    color: var(--screen-text-strong);
  }
  .beat {
    font-weight: 600;
    color: var(--ph);
  }
  @media (max-width: 560px) {
    .tool {
      padding: 0 12px;
    }
    .foot-row {
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
    }
  }
</style>
