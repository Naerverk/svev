<script lang="ts">
  // Vertikal fader. Posisjon 0–1 (forelderen mapper til gain via faderskala).
  import { clamp01 } from './scale';

  interface Props {
    pos: number;
    label: string;
    valueNow: number;
    valueMin?: number;
    valueMax?: number;
    valueText: string;
    fill: string; // farge på nivåsøylen
    variant?: 'light' | 'dark';
    onchange: (pos: number) => void;
    ondblclick?: () => void;
  }

  let {
    pos,
    label,
    valueNow,
    valueMin = 0,
    valueMax = 1,
    valueText,
    fill,
    variant = 'light',
    onchange,
    ondblclick,
  }: Props = $props();

  let el: HTMLDivElement | undefined = $state();
  let dragging = $state(false);
  let lastY = 0;
  let acc = 0;

  const pct = $derived(clamp01(pos) * 100);

  function posFromY(clientY: number): number {
    if (!el) return pos;
    const r = el.getBoundingClientRect();
    return clamp01((r.bottom - clientY) / r.height);
  }

  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    el?.setPointerCapture(e.pointerId);
    el?.focus();
    dragging = true;
    lastY = e.clientY;
    const onThumb = (e.target as HTMLElement).classList.contains('thumb');
    if (onThumb) {
      acc = clamp01(pos);
    } else {
      acc = posFromY(e.clientY);
      onchange(acc);
    }
  }

  function onpointermove(e: PointerEvent) {
    if (!dragging || !el) return;
    const dy = lastY - e.clientY;
    lastY = e.clientY;
    if (dy === 0) return;
    const h = el.getBoundingClientRect().height || 1;
    acc = clamp01(acc + (dy / h) * (e.shiftKey ? 0.1 : 1));
    onchange(acc);
  }

  function endDrag(e: PointerEvent) {
    dragging = false;
    if (el?.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  }

  function onwheel(e: WheelEvent) {
    e.preventDefault();
    const raw = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (raw === 0) return;
    onchange(clamp01(pos + (raw < 0 ? 1 : -1) * (e.shiftKey ? 0.005 : 0.02)));
  }

  function onkeydown(e: KeyboardEvent) {
    const s = e.shiftKey ? 0.005 : 0.02;
    let next: number;
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = pos + s;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = pos - s;
        break;
      case 'PageUp':
        next = pos + 0.125;
        break;
      case 'PageDown':
        next = pos - 0.125;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    onchange(clamp01(next));
  }
</script>

<div
  bind:this={el}
  class="fader {variant}"
  class:dragging
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-orientation="vertical"
  aria-valuenow={valueNow}
  aria-valuemin={valueMin}
  aria-valuemax={valueMax}
  aria-valuetext={valueText}
  {onpointerdown}
  {onpointermove}
  onpointerup={endDrag}
  onpointercancel={endDrag}
  onlostpointercapture={() => (dragging = false)}
  {onwheel}
  {onkeydown}
  {ondblclick}
>
  <div class="rail">
    <div class="level" style:height="{pct}%" style:background={fill}></div>
  </div>
  <div class="thumb" style:bottom="calc({pct}% - 11px)"></div>
</div>

<style>
  .fader {
    position: relative;
    width: 44px;
    height: 100%;
    min-height: 120px;
    touch-action: none;
    cursor: ns-resize;
    user-select: none;
    -webkit-user-select: none;
    border-radius: 8px;
    flex-shrink: 0;
  }
  .rail {
    position: absolute;
    left: 17px;
    top: 0;
    bottom: 0;
    width: 10px;
    border-radius: 5px;
    background: var(--surface-sunken);
    overflow: hidden;
  }
  .dark .rail {
    background: var(--master-sunken);
  }
  .level {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    border-radius: 5px;
  }
  .thumb {
    position: absolute;
    left: 0;
    width: 44px;
    height: 22px;
    border-radius: 6px;
    background: #fff;
    border: 1px solid var(--line-thumb);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    cursor: grab;
  }
  .thumb::after {
    content: '';
    position: absolute;
    left: 10px;
    right: 10px;
    top: 10px;
    height: 1px;
    background: var(--line-thumb);
  }
  .dark .thumb {
    border: 0;
  }
  .dragging .thumb {
    cursor: grabbing;
  }
</style>
