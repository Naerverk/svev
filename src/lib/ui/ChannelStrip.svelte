<script lang="ts">
  import type { ChannelState, Waveform } from '../audio/types';
  import { dbToGain, formatDb, formatHz, freqToKnob, gainToDb, knobToFreq } from '../audio/math';
  import Knob from './Knob.svelte';
  import Fader from './Fader.svelte';
  import WaveSelect, { WAVE_NAMES } from './WaveSelect.svelte';
  import ScopeCanvas, { type ScopeFrame } from './ScopeCanvas.svelte';
  import EditableValue from './EditableValue.svelte';
  import { FADER_MARKS, faderToGain, gainToFader, parseDb, parseHz } from './scale';

  interface Props {
    channel: ChannelState;
    /** Kanalen høres (ikke dempet/utenfor solo, nivå > 0). */
    audible: boolean;
    /** Minisopet tegner live (ellers statisk forhåndsvisning). */
    live: boolean;
    miniSource: () => ScopeFrame;
    miniWindow?: number;
    miniScale?: number;
    onwaveform: (w: Waveform) => void;
    onfrequency: (hz: number) => void;
    onnudge: (deltaHz: number) => void;
    onoctave: (dir: 1 | -1) => void;
    onlevel: (g: number) => void;
    ontogglemute: () => void;
    ontogglesolo: () => void;
    onphase: (deg: number) => void;
    ontoggleinvert: () => void;
    /** Naiv (ikke båndbegrenset) bølgeform av/på – kun firkant/sagtann/trekant. */
    ontogglenaive?: () => void;
  }

  let {
    channel: c,
    audible,
    live,
    miniSource,
    miniWindow,
    miniScale = 0.7,
    onwaveform,
    onfrequency,
    onnudge,
    onoctave,
    onlevel,
    ontogglemute,
    ontogglesolo,
    onphase,
    ontoggleinvert,
    ontogglenaive,
  }: Props = $props();

  const isNoise = $derived(c.waveform === 'noise');
  const canNaive = $derived(c.waveform === 'square' || c.waveform === 'sawtooth' || c.waveform === 'triangle');
  const hzText = $derived(formatHz(c.frequency));
  const levelText = $derived(formatDb(c.level));
  const miniTraces = $derived([{ color: c.color, width: 2, scale: miniScale }]);

  function commitHz(text: string) {
    const hz = parseHz(text);
    if (hz === null || hz <= 0) return false;
    onfrequency(hz);
  }

  const phase = $derived(c.phase ?? 0);

  function commitPhase(text: string) {
    const s = text.trim().replace('−', '-').replace(',', '.').replace(/°$/, '').trim();
    if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return false;
    onphase(parseFloat(s));
  }

  function commitDb(text: string) {
    const db = parseDb(text);
    if (db === null) return false;
    onlevel(Math.min(1, dbToGain(Math.min(0, db))));
  }
</script>

<div class="strip" style:--ch={c.color}>
  <div class="head">
    <div class="name">
      <span class="dot" aria-hidden="true"></span>
      <h2>{c.name}</h2>
      <span class="wavename">{WAVE_NAMES[c.waveform]}</span>
    </div>
    <div class="ms">
      <button
        type="button"
        class="mute"
        class:on={c.muted}
        aria-label="Demp {c.name}"
        aria-pressed={c.muted}
        onclick={ontogglemute}>M</button
      >
      <button
        type="button"
        class="solo"
        class:on={c.solo}
        aria-label="Solo {c.name}"
        aria-pressed={c.solo}
        onclick={ontogglesolo}>S</button
      >
    </div>
  </div>

  <WaveSelect value={c.waveform} label="Bølgeform {c.name}" onselect={onwaveform} />

  <div class="freq">
  <Knob
    value={freqToKnob(c.frequency)}
    label="Frekvens {c.name}"
    color={c.color}
    display={isNoise ? 'Støy' : hzText}
    unit={isNoise ? 'Hvit støy' : 'Hz · frekvens'}
    valueNow={c.frequency}
    valueMin={20}
    valueMax={20000}
    valueText={isNoise ? 'Hvit støy, frekvens brukes ikke' : hzText.endsWith(' k') ? `${hzText.slice(0, -2)} kilohertz` : `${hzText} hertz`}
    editText={String(c.frequency).replace('.', ',')}
    disabled={isNoise}
    onchange={(v) => onfrequency(knobToFreq(v))}
    onstep={(dir, kind) => (kind === 'page' ? onoctave(dir) : onnudge(dir * (kind === 'fine' ? 0.1 : 1)))}
    oncommit={commitHz}
  />
  </div>

  <div class="steps">
    <button type="button" aria-label="Oktav ned {c.name}" disabled={isNoise} onclick={() => onoctave(-1)}>×½</button>
    <button type="button" aria-label="Én hertz ned {c.name}" disabled={isNoise} onclick={() => onnudge(-1)}>−1</button>
    <button type="button" aria-label="Én hertz opp {c.name}" disabled={isNoise} onclick={() => onnudge(1)}>+1</button>
    <button type="button" aria-label="Oktav opp {c.name}" disabled={isNoise} onclick={() => onoctave(1)}>×2</button>
  </div>

  <div class="phase">
    <Knob
      value={phase / 360}
      label="Fase {c.name}"
      color={c.color}
      display={isNoise ? '—' : `${phase}°`}
      unit="Fase"
      valueNow={phase}
      valueMin={0}
      valueMax={359}
      valueText={isNoise ? 'Fase brukes ikke for støy' : `${phase}°`}
      editText={String(phase)}
      disabled={isNoise}
      size={56}
      compact
      onchange={(v) => onphase(Math.min(359, Math.round(v * 360)))}
      onstep={(dir, kind) => onphase(phase + dir * (kind === 'fine' ? 1 : kind === 'page' ? 90 : 15))}
      oncommit={commitPhase}
    />
    <div class="pbtns">
      {#if canNaive && ontogglenaive}
        <button
          type="button"
          class="inv naive"
          class:on={c.naive}
          aria-label="Naiv bølgeform {c.name}"
          aria-pressed={c.naive}
          title="Uten båndbegrensning – overtoner over Nyquist speiles ned (aliasing)"
          onclick={ontogglenaive}>Naiv</button
        >
      {/if}
      <button
        type="button"
        class="inv"
        class:on={c.inverted}
        aria-label="Inverter {c.name}"
        aria-pressed={c.inverted}
        title="Inverter (snu fortegn)"
        onclick={ontoggleinvert}>Ø</button
      >
    </div>
  </div>

  <div class="mini">
    <ScopeCanvas
      traces={miniTraces}
      source={miniSource}
      {live}
      grid="axis"
      trigger={0}
      window={miniWindow}
      height="var(--mini-h, 56px)"
      dim={!audible}
    />
  </div>

  <div class="level">
    <div class="marks" aria-hidden="true">
      {#each FADER_MARKS as m (m)}<span>{m}</span>{/each}
    </div>
    <Fader
      pos={gainToFader(c.level)}
      label="Nivå {c.name}"
      valueNow={Math.round(gainToFader(c.level) * 100)}
      valueMin={0}
      valueMax={100}
      valueText={levelText.replace('−∞', 'minus uendelig').replace('−', 'minus ')}
      fill={c.color}
      onchange={(p) => onlevel(faderToGain(p))}
    />
    <div class="readout">
      <EditableValue
        class="db"
        text={levelText}
        editText={Number.isFinite(gainToDb(c.level)) ? String(Math.round(gainToDb(c.level))) : '−∞'}
        label="Skriv inn nivå {c.name} i dB"
        inputmode="text"
        oncommit={commitDb}
      />
      <span class="cap">NIVÅ</span>
    </div>
  </div>

</div>

<style>
  .strip {
    flex: 1 1 220px;
    min-width: 0;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .name {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }
  .name .dot {
    align-self: center;
  }
  .dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--ch);
  }
  h2 {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
  }
  .wavename {
    font-size: 14px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .steps {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }
  .steps button {
    height: 44px;
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    font-family: var(--font-mono);
    font-size: 14px;
  }
  .steps button:hover:not(:disabled) {
    background: var(--bg);
  }
  .steps button:active:not(:disabled) {
    background: var(--surface-sunken);
  }
  .steps button:disabled {
    color: var(--line-strong);
  }
  .phase {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .inv {
    width: 52px;
    height: 44px;
    flex: none;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--bg);
    font-family: var(--font-mono);
    font-size: 20px;
    font-weight: 700;
  }
  .pbtns {
    display: flex;
    gap: 6px;
    flex: none;
  }
  .inv.naive {
    font-size: 13px;
    letter-spacing: 0;
    padding: 0;
  }
  .inv:hover:not(.on) {
    background: var(--surface-sunken);
  }
  .inv.on {
    background: var(--text);
    border-color: var(--text);
    color: #fff;
    box-shadow: inset 0 -3px 0 var(--ch);
  }
  .mini {
    border-radius: 8px;
    overflow: hidden;
    background: var(--screen);
  }
  .level {
    display: flex;
    align-items: stretch;
    justify-content: center;
    gap: 18px;
    height: 170px;
  }
  .marks {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 11px;
    line-height: 1;
    color: var(--muted);
    text-align: right;
    margin-right: -10px; /* faderens berøringsflate er bredere enn sporet */
  }
  .readout {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;
    gap: 2px;
    min-width: 72px;
  }
  .readout :global(.db) {
    font-family: var(--font-mono);
    font-size: 20px;
    font-weight: 600;
    padding: 0;
    text-align: left;
  }
  .cap {
    font-size: 12px;
    letter-spacing: 1px;
    color: var(--muted);
  }
  .freq {
    display: flex;
    justify-content: center;
  }
  /* Kompakt (delt skjerm ≈ 990 px): hele mikseren på én rad uten rulling. */
  @media (min-width: 700px) and (max-width: 1099px) {
    .strip {
      padding: 10px;
      gap: 8px;
    }
    h2 {
      font-size: 17px;
    }
    .name {
      gap: 6px;
    }
    .wavename {
      font-size: 12px;
    }
    .strip :global(.waves) {
      padding: 3px;
      gap: 2px;
    }
    .strip :global(.waves button) {
      height: 40px;
    }
    .freq {
      --knob-size: 88px;
    }
    .freq :global(.knob-value) {
      font-size: 22px;
      line-height: 26px;
    }
    .steps {
      gap: 4px;
    }
    .steps button {
      font-size: 13px;
    }
    .phase {
      --knob-size: 40px;
    }
    .phase :global(.knob-value) {
      font-size: 15px;
      line-height: 20px;
    }
    .inv {
      width: 44px;
    }
    .mini {
      --mini-h: 34px;
    }
    .level {
      flex: 1 1 auto;
      height: auto;
      min-height: 112px;
      gap: 12px;
    }
    .readout {
      min-width: 0;
    }
    .readout :global(.db) {
      font-size: 16px;
    }
    .marks {
      font-size: 10px;
    }
  }
  /* Lav (laptop/klasserom i fullskjerm, ≥ 1100 × ≤ 1240 px): bredt-men-lavt oppsett i to kolonner –
     frekvens, trinnknapper og fase til venstre, nivåfader til høyre – så hele mikseren og
     forhåndsvalgene får plass under skjermen uten rulling. */
  @media (min-width: 1100px) and (max-height: 1240px) {
    .strip {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: auto auto auto auto minmax(0, 1fr) auto;
      grid-template-areas:
        'head head'
        'waves waves'
        'freq level'
        'steps level'
        'phase level'
        'mini mini';
      gap: 6px 10px;
      padding: 10px 12px;
    }
    .head {
      grid-area: head;
    }
    h2 {
      font-size: 18px;
    }
    .name {
      gap: 8px;
    }
    .wavename {
      font-size: 13px;
    }
    .strip > :global(.waves) {
      grid-area: waves;
      padding: 3px;
      gap: 2px;
    }
    .strip :global(.waves button) {
      height: 34px;
    }
    /* Frekvensknappen i kompakt form: knapp til venstre, verdi og enhet til høyre. */
    .freq {
      grid-area: freq;
      justify-content: flex-start;
      --knob-size: 64px;
    }
    .freq :global(.knob-wrap) {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: auto auto;
      align-items: center;
      column-gap: 10px;
      row-gap: 0;
    }
    .freq :global(.knob) {
      grid-row: 1 / span 2;
    }
    .freq :global(.knob-value) {
      font-size: 22px;
      line-height: 26px;
      justify-self: start;
      align-self: end;
    }
    .freq :global(.unit) {
      justify-self: start;
      align-self: start;
      padding-left: 2px;
      font-size: 11px;
      letter-spacing: 0.5px;
    }
    .steps {
      grid-area: steps;
      gap: 4px;
    }
    .steps button {
      height: 32px;
      font-size: 13px;
    }
    .phase {
      grid-area: phase;
      align-self: start;
      --knob-size: 36px;
    }
    .phase :global(.knob-value) {
      font-size: 15px;
      line-height: 19px;
    }
    .inv {
      width: 44px;
      height: 36px;
      font-size: 18px;
    }
    .mini {
      grid-area: mini;
      --mini-h: 34px;
    }
    /* Nivå: skala + fader, dB-verdien under. Høyden følger venstre kolonne. */
    .level {
      grid-area: level;
      display: grid;
      grid-template-columns: auto auto;
      grid-template-rows: minmax(0, 1fr) auto;
      gap: 4px 0;
      height: auto;
      min-height: 0;
    }
    .level :global(.fader) {
      min-height: 96px;
    }
    .marks {
      font-size: 10px;
      margin-right: -8px;
    }
    .readout {
      grid-column: 1 / span 2;
      align-items: center;
      min-width: 0;
    }
    .readout :global(.db) {
      font-size: 15px;
      text-align: center;
    }
    .cap {
      display: none;
    }
  }
  /* Små M/S-knapper i kanaloverskriften (som i en DAW). Klikkflaten utvides med ::after. */
  .ms {
    display: flex;
    gap: 6px;
    flex: none;
  }
  .ms button {
    position: relative;
    width: 30px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    background: var(--bg);
    font-size: 13px;
    font-weight: 700;
    line-height: 1;
  }
  .ms button::after {
    content: '';
    position: absolute;
    inset: -9px -3px;
  }
  .ms button:hover:not(.on) {
    background: var(--surface-sunken);
  }
  .mute.on {
    background: var(--danger);
    border-color: var(--danger);
    color: #fff;
  }
  .solo.on {
    background: var(--solo);
    border-color: var(--solo);
    color: var(--text);
  }
</style>
