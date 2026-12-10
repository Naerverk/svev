<script lang="ts" generics="T extends string">
  // Segmentert knappegruppe (aria-pressed) (f.eks. kildevalg og flanke).
  import type { Snippet } from 'svelte';

  interface Option {
    value: T;
    label: string;
    /** Tilgjengelig navn hvis det skal avvike fra `label`. */
    aria?: string;
    color?: string;
  }

  interface Props {
    options: Option[];
    value: T;
    label: string; // gruppenavn
    onchange: (v: T) => void;
    size?: 'lg' | 'md';
    grid?: boolean;
    icon?: Snippet<[T, boolean]>;
    disabled?: boolean;
  }

  let { options, value, label, onchange, size = 'md', grid = false, icon, disabled = false }: Props = $props();
</script>

<div
  class="seg {size}"
  class:grid
  role="group"
  aria-label={label}
  style:grid-template-columns={grid ? `repeat(${options.length}, minmax(0, 1fr))` : undefined}
>
  {#each options as o (o.value)}
    <button
      type="button"
      class:on={o.value === value}
      aria-pressed={o.value === value}
      aria-label={o.aria}
      {disabled}
      onclick={() => onchange(o.value)}
    >
      {#if icon}{@render icon(o.value, o.value === value)}{/if}
      {#if o.color}<span class="sw" style:background={o.color} aria-hidden="true"></span>{/if}
      {o.label}
    </button>
  {/each}
</div>

<style>
  .seg {
    display: flex;
    gap: 4px;
    background: var(--surface-sunken);
    padding: 4px;
    border-radius: 12px;
  }
  .seg.grid {
    display: grid;
  }
  .seg.md {
    background: var(--bg);
    border-radius: 10px;
  }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--text-2);
    white-space: nowrap;
  }
  .md button {
    min-height: 40px;
    padding: 0 12px;
    border-radius: 8px;
    font-size: 14px;
  }
  button:hover:not(.on):not(:disabled) {
    color: var(--text);
    background: rgba(255, 255, 255, 0.5);
  }
  button.on {
    background: var(--surface);
    font-weight: 600;
    color: var(--text);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }
  button:disabled {
    opacity: 0.5;
  }
  .sw {
    width: 14px;
    height: 4px;
    border-radius: 2px;
  }
</style>
