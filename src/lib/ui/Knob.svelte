<script lang="ts">
  // Dreieknapp med SVG-bue (270°, fra 135° til 405°).
  // Verdien er normalisert 0–1; forelderen mapper til Hz e.l.
  import EditableValue from './EditableValue.svelte';
  import { arcPath, clamp01, polar } from './scale';

  type StepKind = 'small' | 'fine' | 'page';

  interface Props {
    value: number; // 0–1
    label: string; // tilgjengelig navn, f.eks. «Frekvens K1»
    color: string;
    display: string; // stor verdi under knappen
    unit: string; // liten tekst under verdien
    valueNow: number;
    valueMin: number;
    valueMax: number;
    valueText: string;
    editText: string;
    onchange: (v: number) => void;
    /** Valgfri overstyring for taster (f.eks. ±1 Hz). dir = ±1. */
    onstep?: (dir: 1 | -1, kind: StepKind) => void;
    oncommit: (text: string) => boolean | void;
    disabled?: boolean;
    size?: number;
    /** Liten variant: verdi og enhet ved siden av knappen. */
    compact?: boolean;
  }

  let {
    value,
    label,
    color,
    display,
    unit,
    valueNow,
    valueMin,
    valueMax,
    valueText,
    editText,
    onchange,
    onstep,
    oncommit,
    disabled = false,
    size = 120,
    compact = false,
  }: Props = $props();

  const A0 = 135;
  const SPAN = 270;
  const DRAG_RANGE_PX = 300; // full vandring
  const FINE = 0.1;

  let editing = $state(false);

  const angle = $derived(A0 + SPAN * clamp01(value));
  const track = arcPath(A0, A0 + SPAN, 42);
  const arc = $derived(arcPath(A0, Math.max(angle, A0 + 1), 42));
  const i1 = $derived(polar(angle, 13));
  const i2 = $derived(polar(angle, 29));

  // --- drag ---
  let dragging = $state(false);
  let lastY = 0;
  let acc = 0; // uavrundet akkumulator, så avrunding i forelder ikke «setter seg fast»

  function onpointerdown(e: PointerEvent) {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    (e.currentTarget as HTMLElement).focus();
    dragging = true;
    lastY = e.clientY;
    acc = clamp01(value);
  }

  function onpointermove(e: PointerEvent) {
    if (!dragging) return;
    const dy = lastY - e.clientY;
    lastY = e.clientY;
    if (dy === 0) return;
    acc = clamp01(acc + (dy / DRAG_RANGE_PX) * (e.shiftKey ? FINE : 1));
    onchange(acc);
  }

  function endDrag(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  }

  function onwheel(e: WheelEvent) {
    if (disabled) return;
    e.preventDefault();
    const raw = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (raw === 0) return;
    const dir = raw < 0 ? 1 : -1;
    onchange(clamp01(value + dir * (e.shiftKey ? 0.0008 : 0.004)));
  }

  function step(dir: 1 | -1, kind: StepKind) {
    if (onstep) onstep(dir, kind);
    else onchange(clamp01(value + dir * (kind === 'page' ? 0.1 : kind === 'fine' ? 0.002 : 0.01)));
  }

  function onkeydown(e: KeyboardEvent) {
    if (disabled) return;
    const fine = e.shiftKey ? 'fine' : 'small';
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        step(1, fine);
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        step(-1, fine);
        break;
      case 'PageUp':
        step(1, 'page');
        break;
      case 'PageDown':
        step(-1, 'page');
        break;
      case 'Home':
        onchange(0);
        break;
      case 'End':
        onchange(1);
        break;
      case 'Enter':
        editing = true;
        break;
      default:
        return;
    }
    e.preventDefault();
  }
</script>

<div class="knob-wrap" class:disabled class:compact>
  <div
    class="knob"
    class:dragging
    role="slider"
    tabindex={disabled ? -1 : 0}
    aria-label={label}
    aria-valuenow={valueNow}
    aria-valuemin={valueMin}
    aria-valuemax={valueMax}
    aria-valuetext={valueText}
    aria-disabled={disabled}
    aria-orientation="vertical"
    style:--size="{size}px"
    {onpointerdown}
    {onpointermove}
    onpointerup={endDrag}
    onpointercancel={endDrag}
    onlostpointercapture={() => (dragging = false)}
    {onwheel}
    {onkeydown}
    ondblclick={() => !disabled && (editing = true)}
  >
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <path d={track} class="track" />
      {#if !disabled}
        <path d={arc} style:stroke={color} class="arc" />
      {/if}
      <circle cx="50" cy="50" r="33" class="cap" />
      <line x1={i1[0]} y1={i1[1]} x2={i2[0]} y2={i2[1]} class="ind" />
    </svg>
  </div>
  <EditableValue
    class="knob-value"
    text={display}
    {editText}
    label="Skriv inn {label.toLowerCase()}"
    {oncommit}
    {disabled}
    bind:editing
  />
  <span class="unit">{unit}</span>
</div>

<style>
  .knob-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }
  /* Størrelsen kan overstyres av forelderen med --knob-size (f.eks. kompakt mikser). */
  .knob {
    width: var(--knob-size, var(--size));
    height: var(--knob-size, var(--size));
    touch-action: none;
    cursor: ns-resize;
    border-radius: 50%;
    user-select: none;
    -webkit-user-select: none;
  }
  .knob.dragging {
    cursor: grabbing;
  }
  .disabled .knob {
    cursor: default;
  }
  svg {
    width: 100%;
    height: 100%;
    display: block;
    overflow: visible;
  }
  .track {
    fill: none;
    stroke: var(--surface-sunken);
    stroke-width: 7;
    stroke-linecap: round;
  }
  .arc {
    fill: none;
    stroke-width: 7;
    stroke-linecap: round;
  }
  .cap {
    fill: var(--surface-soft);
    stroke: var(--line-strong);
    stroke-width: 1.5;
  }
  .ind {
    stroke: var(--text);
    stroke-width: 4;
    stroke-linecap: round;
  }
  .disabled .ind {
    stroke: var(--line-strong);
  }
  .knob-wrap :global(.knob-value) {
    font-family: var(--font-mono);
    font-size: 28px;
    font-weight: 600;
    line-height: 34px;
  }
  .compact {
    display: grid;
    grid-template-columns: auto auto;
    grid-template-rows: auto auto;
    align-items: center;
    column-gap: 8px;
    row-gap: 0;
  }
  .compact .knob {
    grid-row: 1 / span 2;
  }
  .compact :global(.knob-value) {
    font-size: 18px;
    line-height: 24px;
    justify-self: start;
    align-self: end;
  }
  .compact .unit {
    justify-self: start;
    align-self: start;
    padding-left: 4px;
  }
  .unit {
    font-size: 12px;
    letter-spacing: 1px;
    color: var(--muted);
    text-transform: uppercase;
  }
</style>
