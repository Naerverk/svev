<script lang="ts">
  // «INNGANG»-måler over skjermen: toppnivå i dBFS (−60 … 0).
  import { num } from './format';
  let { db, label = 'INNGANG' }: { db: number | null; label?: string } = $props();
  const pct = $derived(db == null || !Number.isFinite(db) ? 0 : Math.max(0, Math.min(1, (db + 60) / 60)) * 100);
  const color = $derived(db != null && db > -1 ? 'var(--vu-red)' : db != null && db > -6 ? 'var(--vu-yellow)' : '#16a34a');
  const text = $derived(db == null ? '—' : db === -Infinity ? '\u2212∞' : num(db, 0));
</script>

<div class="meter">
  <span class="lbl" aria-hidden="true">{label}</span>
  <div
    class="bar"
    role="meter"
    aria-label="Inngangsnivå"
    aria-valuemin={-60}
    aria-valuemax={0}
    aria-valuenow={db != null && Number.isFinite(db) ? Math.round(db) : -60}
    aria-valuetext="{text} dBFS"
  >
    <div class="fill" style:width="{pct}%" style:background={color}></div>
  </div>
  <span class="v">{text} dBFS</span>
</div>

<style>
  .meter {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--text-2);
  }
  .lbl {
    letter-spacing: 1px;
  }
  .bar {
    width: 160px;
    height: 10px;
    border-radius: 5px;
    background: var(--line);
    overflow: hidden;
  }
  .fill {
    height: 10px;
    transition: width 0.12s linear;
  }
  .v {
    font-family: var(--font-mono);
    min-width: 9ch;
  }
  @media (max-width: 480px) {
    .bar {
      width: 90px;
    }
  }
</style>
