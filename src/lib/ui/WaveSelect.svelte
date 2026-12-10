<script lang="ts" module>
  import type { Waveform } from '../audio/types';

  export const WAVE_NAMES: Record<Waveform, string> = {
    sine: 'Sinus',
    square: 'Firkant',
    sawtooth: 'Sagtann',
    triangle: 'Trekant',
    noise: 'Støy',
  };

  const WAVE_ORDER: Waveform[] = ['sine', 'square', 'sawtooth', 'triangle', 'noise'];

  let sine = '';
  for (let i = 0; i <= 28; i++) sine += `${i ? 'L' : 'M'}${2 + i} ${(8 - 5 * Math.sin((2 * Math.PI * i) / 14)).toFixed(1)}`;

  const ICONS: Record<Waveform, string> = {
    sine,
    square: 'M2 12 L2 4 L9 4 L9 12 L16 12 L16 4 L23 4 L23 12 L30 12',
    sawtooth: 'M2 12 L14 4 L14 12 L26 4 L26 12',
    triangle: 'M2 12 L9 4 L16 12 L23 4 L30 12',
    noise: 'M2 8 L4 4 L6 11 L8 6 L10 13 L12 5 L14 9 L16 3 L18 10 L20 6 L22 12 L24 4 L26 9 L28 6 L30 8',
  };
</script>

<script lang="ts">
  interface Props {
    value: Waveform;
    label: string; // gruppenavn, f.eks. «Bølgeform K1»
    onselect: (w: Waveform) => void;
  }

  let { value, label, onselect }: Props = $props();
</script>

<div class="waves" role="group" aria-label={label}>
  {#each WAVE_ORDER as w (w)}
    <button
      type="button"
      aria-label={WAVE_NAMES[w]}
      title={WAVE_NAMES[w]}
      aria-pressed={w === value}
      class:on={w === value}
      onclick={() => onselect(w)}
    >
      <svg viewBox="0 0 32 16" width="26" height="13" aria-hidden="true"><path d={ICONS[w]} /></svg>
    </button>
  {/each}
</div>

<style>
  .waves {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 3px;
    background: var(--bg);
    padding: 4px;
    border-radius: 10px;
  }
  button {
    height: 44px;
    min-width: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
  }
  button:hover:not(.on) {
    background: rgba(255, 255, 255, 0.55);
  }
  button.on {
    background: var(--surface);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
  }
  path {
    fill: none;
    stroke: var(--muted-2);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .on path {
    stroke: var(--text);
  }
</style>
