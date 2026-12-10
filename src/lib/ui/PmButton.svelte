<script lang="ts">
  // −/+-knapp (44 × 44) som brukes i begge apper: spors trinnknotter og klangs tidsvindu.
  interface Props {
    dir: 1 | -1;
    label: string;
    disabled?: boolean;
    onclick: () => void;
  }
  let { dir, label, disabled = false, onclick }: Props = $props();
</script>

<button type="button" class="pm" aria-label={label} {disabled} {onclick}>
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={dir > 0 ? 'M3 8h10M8 3v10' : 'M3 8h10'} />
  </svg>
</button>

<style>
  .pm {
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .pm svg {
    stroke: var(--text);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .pm:hover:not(:disabled) {
    background: var(--surface-soft);
    border-color: var(--line-strong);
  }
  .pm:disabled svg {
    stroke: var(--line-strong);
  }
</style>
