<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Preset } from '../audio/types';

  interface Props {
    presets: Preset[];
    activeId: string | null;
    onapply: (id: string) => void;
    onreset: () => void;
    /** Ekstra kontroller i samme rad, før «Nullstill» (akkord-/instrumentmenyer). */
    children?: Snippet;
  }

  let { presets, activeId, onapply, onreset, children }: Props = $props();
</script>

<section class="presets" aria-label="Forhåndsvalg">
  <h2 class="cap">FORHÅNDSVALG</h2>
  {#each presets as p (p.id)}
    <button type="button" class="preset" class:on={p.id === activeId} aria-pressed={p.id === activeId} onclick={() => onapply(p.id)}>
      {p.label}
    </button>
  {/each}
  {#if children}{@render children()}{/if}
  <button type="button" class="reset" onclick={onreset}>Nullstill</button>
</section>

<style>
  .presets {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: 16px 20px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 12px;
  }
  .cap {
    font-size: 13px;
    font-weight: 400;
    letter-spacing: 1px;
    color: var(--muted);
    margin-right: 8px;
  }
  .preset {
    min-height: 44px;
    padding: 0 16px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    text-align: left;
  }
  .preset:hover:not(.on) {
    background: var(--bg);
  }
  .preset.on {
    border: 2px solid var(--text);
    background: var(--text);
    color: #fff;
    font-weight: 600;
  }
  .reset {
    margin-left: auto;
    min-height: 44px;
    padding: 0 16px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--text-2);
    text-decoration: underline;
  }
  .reset:hover {
    color: var(--text);
  }
  /* Bredt, men lavt vindu: tettere, så hele raden (inkl. akkord/instrument/tone/Nullstill) blir én linje. */
  @media (min-width: 1100px) and (max-height: 1240px) {
    .presets {
      padding: 8px 12px;
      gap: 8px 6px;
      font-size: 14px;
    }
    .cap {
      font-size: 12px;
      margin-right: 2px;
    }
    .preset {
      padding: 0 10px;
    }
    .reset {
      padding: 0 8px;
    }
  }
  /* Under 1600 px: overskriften skjules visuelt (finnes fortsatt for skjermleser) for å holde én linje. */
  @media (min-width: 1100px) and (max-width: 1599px) and (max-height: 1240px) {
    .cap {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  }
  @media (max-width: 520px) {
    .presets {
      padding: 14px;
    }
    .preset {
      flex: 1 1 100%;
    }
  }
</style>
