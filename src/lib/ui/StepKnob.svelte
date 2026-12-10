<script lang="ts">
  // Kontrollrad: etikett + hint, [−] knapp-knott verdi [+]. Verdien går i faste trinn (1–2–5).
  import Knob from './Knob.svelte';
  import PmButton from './PmButton.svelte';
  import { nearestIndex } from './spor/format';

  interface Props {
    label: string; // «GAIN»
    hint: string; // «forsterkning»
    ariaLabel: string; // «Gain mikrofon»
    steps: readonly number[];
    value: number;
    format: (v: number) => string;
    /** Tekst i redigeringsfeltet (uten enhet). */
    editText?: (v: number) => string;
    parse: (text: string) => number | null;
    onchange: (v: number) => void;
    color?: string;
    unit?: string;
    disabled?: boolean;
    /** Valgfri fargeprikk foran etiketten (sporfarge). */
    swatch?: string;
    /** Ekstra innhold mellom etikett og knott (f.eks. sporvalg). */
    children?: import('svelte').Snippet;
  }

  let {
    label,
    hint,
    ariaLabel,
    steps,
    value,
    format,
    editText,
    parse,
    onchange,
    color = 'var(--text)',
    unit = '',
    disabled = false,
    swatch,
    children,
  }: Props = $props();

  const idx = $derived(nearestIndex(steps, value));
  const last = $derived(steps.length - 1);
  // Verdien kan ligge mellom trinn (f.eks. gain fra AUTO): vis den faktiske verdien.
  const text = $derived(format(value));
  const canDown = $derived(value > steps[0] * 1.001);
  const canUp = $derived(value < steps[last] * 0.999);

  function setIdx(i: number) {
    const j = Math.max(0, Math.min(last, i));
    if (steps[j] !== value) onchange(steps[j]);
  }

  /** Neste trinn over/under den faktiske verdien. */
  function step(dir: 1 | -1, n = 1) {
    let j: number;
    if (dir > 0) {
      j = steps.findIndex((s) => s > value * 1.001);
      if (j < 0) j = last;
      j += n - 1;
    } else {
      j = -1;
      for (let i = last; i >= 0; i--) {
        if (steps[i] < value * 0.999) {
          j = i;
          break;
        }
      }
      if (j < 0) j = 0;
      j -= n - 1;
    }
    setIdx(j);
  }

  function commit(t: string) {
    const v = parse(t);
    if (v === null || !(v > 0)) return false;
    onchange(steps[nearestIndex(steps, v)]);
  }
</script>

<div class="row" class:disabled>
  <div class="head">
    <span class="lbl"
      >{#if swatch}<span class="sw" style:background={swatch} aria-hidden="true"></span>{/if}{label}</span
    >
    <span class="hint">{hint}</span>
  </div>
  {#if children}{@render children()}{/if}
  <div class="ctl">
    <PmButton dir={-1} label="{ariaLabel} ned" disabled={disabled || !canDown} onclick={() => step(-1)} />
    <div class="knob">
      <Knob
        value={last > 0 ? idx / last : 0}
        label={ariaLabel}
        {color}
        display={text}
        {unit}
        valueNow={idx}
        valueMin={0}
        valueMax={last}
        valueText={text}
        editText={editText ? editText(value) : text}
        onchange={(v) => setIdx(Math.round(v * last))}
        onstep={(dir, kind) => step(dir, kind === 'page' ? 3 : 1)}
        oncommit={commit}
        {disabled}
        size={72}
        compact
      />
    </div>
    <PmButton dir={1} label="{ariaLabel} opp" disabled={disabled || !canUp} onclick={() => step(1)} />
  </div>
</div>

<style>
  .row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    border-top: 1px solid var(--line-soft);
    padding-top: 14px;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
  }
  .lbl {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 1px;
  }
  .sw {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 7px;
    border-radius: 50%;
    vertical-align: 0;
  }
  .hint {
    font-size: 12px;
    color: var(--muted);
  }
  .ctl {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .knob {
    flex: 1;
    min-width: 0;
    display: flex;
    justify-content: center;
  }
  .knob :global(.knob-value) {
    font-size: 22px;
    min-width: 72px;
    text-align: left;
  }
</style>
