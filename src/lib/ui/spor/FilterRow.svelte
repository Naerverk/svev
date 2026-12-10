<script lang="ts">
  // Kompakt filterlinje for én kilde: [LP] − 2,0 kHz +   [HP] − 100 Hz +
  // Knappene er 30 px høye; klikkflaten utvides til 44 px med ::after (som M/S i klang).
  // Frekvensen går i 1–2–5-trinn med −/+, eller skrives inn ved klikk på verdien («1,2k» godtas).
  import EditableValue from '../EditableValue.svelte';
  import { FILTER_STEPS, filterEditText, formatFilterFreq, parseNumber, stepFrom } from './format';

  type Kind = 'lp' | 'hp';
  interface Band {
    on: boolean;
    freq: number;
  }

  interface Props {
    /** «klang» / «mikrofon» – brukes i tilgjengelige navn. */
    name: string;
    color: string;
    lp: Band;
    hp: Band;
    onchange: (kind: Kind, partial: Partial<Band>) => void;
  }

  let { name, color, lp, hp, onchange }: Props = $props();

  const META: Record<Kind, { short: string; long: string; title: string }> = {
    lp: { short: 'LP', long: 'Lavpass', title: 'Lavpass: slipper gjennom frekvensene under knekkfrekvensen' },
    hp: { short: 'HP', long: 'Høypass', title: 'Høypass: slipper gjennom frekvensene over knekkfrekvensen' },
  };

  const lo = FILTER_STEPS[0];
  const hi = FILTER_STEPS[FILTER_STEPS.length - 1];

  function commit(kind: Kind, text: string): boolean {
    const v = parseNumber(text);
    if (v === null || !(v > 0)) return false;
    onchange(kind, { freq: Math.min(hi, Math.max(lo, v)) });
    return true;
  }
</script>

<div class="frow" style:--fc={color}>
  {#each ['hp', 'lp'] as const as kind (kind)}
    {@const b = kind === 'lp' ? lp : hp}
    {@const m = META[kind]}
    <div class="fgrp" class:on={b.on} role="group" aria-label="{m.long} {name}">
      <button
        type="button"
        class="tog"
        aria-pressed={b.on}
        aria-label="{m.long} {name}"
        title={m.title}
        onclick={() => onchange(kind, { on: !b.on })}>{m.short}</button
      >
      <button
        type="button"
        class="pm"
        aria-label="{m.long} {name}: lavere frekvens"
        disabled={!b.on || b.freq <= lo * 1.001}
        onclick={() => onchange(kind, { freq: stepFrom(FILTER_STEPS, b.freq, -1) })}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h10" /></svg>
      </button>
      <EditableValue
        class="fval"
        text={formatFilterFreq(b.freq)}
        editText={filterEditText(b.freq)}
        label="Skriv knekkfrekvens {m.long.toLowerCase()} {name} (Hz, f.eks. 1,2k)"
        disabled={!b.on}
        oncommit={(t) => commit(kind, t)}
      />
      <button
        type="button"
        class="pm"
        aria-label="{m.long} {name}: høyere frekvens"
        disabled={!b.on || b.freq >= hi * 0.999}
        onclick={() => onchange(kind, { freq: stepFrom(FILTER_STEPS, b.freq, 1) })}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h10M8 3v10" /></svg>
      </button>
    </div>
  {/each}
</div>

<style>
  .frow {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px 10px;
  }
  .fgrp {
    display: flex;
    align-items: center;
    gap: 3px;
    flex: 1 1 0;
    min-width: 160px;
  }
  button {
    position: relative;
    height: 30px;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: 7px;
    background: var(--surface);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  /* 44 px klikkflate i høyden */
  button::after {
    content: '';
    position: absolute;
    inset: -8px -1px;
  }
  .tog {
    width: 38px;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.5px;
    color: var(--text-2);
    background: var(--bg);
  }
  .tog:hover {
    border-color: var(--line-thumb);
  }
  .on .tog {
    background: var(--fc);
    border-color: color-mix(in srgb, var(--fc) 70%, #000);
    color: var(--text);
  }
  .pm {
    width: 30px;
  }
  .pm svg {
    stroke: var(--text);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .pm:hover:not(:disabled) {
    background: var(--surface-soft);
    border-color: var(--line-thumb);
  }
  .pm:disabled svg {
    stroke: var(--line-strong);
  }
  .fgrp :global(.fval) {
    flex: 1 1 auto;
    width: 0;
    min-width: 62px;
    min-height: 30px;
    padding: 0 2px;
    font-family: var(--font-mono);
    font-size: 13px;
    font-weight: 600;
    text-align: center;
  }
  .fgrp:not(.on) :global(.fval) {
    color: var(--muted-2);
    font-weight: 400;
  }
</style>
