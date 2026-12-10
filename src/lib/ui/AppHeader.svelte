<script lang="ts">
  // Felles header for klang og spor: merke + koblingsmerke til den andre appen | statusbrikker + hovedhandling.
  // Knapper i `actions` kan bruke klassene `hbtn` (primær, 52 px høy) og `hbtn-sq` (kvadratisk sekundær).
  import type { Snippet } from 'svelte';
  import AboutDialog from './AboutDialog.svelte';

  type AppId = 'klang' | 'spor';

  interface Props {
    /** Hvilken app headeren står i (merke og aktiv fane). */
    app: AppId;
    /** Adresser til appene. */
    hrefs?: Partial<Record<AppId, string>>;
    /** Åpner den andre appen i eget vindu (kobler dem). Uten denne følger merket lenken. */
    onopen?: (app: AppId) => void;
    /** Koblingsstatus mot den andre appen. */
    link?: 'frakoblet' | 'kobler' | 'koblet';
    /** Statusbrikker (kobling, LIVE, advarsler). */
    status?: Snippet;
    /** Hovedhandling(er) helt til høyre. */
    actions?: Snippet;
  }

  let { app, hrefs = {}, onopen, link = 'frakoblet', status, actions }: Props = $props();

  const other: AppId = $derived(app === 'klang' ? 'spor' : 'klang');
  let aboutOpen = $state(false);

  function open(e: MouseEvent, id: AppId) {
    if (!onopen || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    onopen(id);
  }
</script>

<header class="hdr">
  <div class="left">
    <h1>svev<span>·{app}</span></h1>
    <a
      class="peer {link}"
      href={hrefs[other] ?? `../${other}/`}
      target="svev-{other}"
      title={link === 'koblet' ? `Koblet til ${other} – klikk for å vise vinduet` : `Åpne ${other} i eget vindu og koble til`}
      onclick={(e) => open(e, other)}
    >
      {#if link === 'frakoblet'}
        <svg class="ext" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"
          ><path d="M9 2h5v5M14 2 7 9M12 10v4H2V4h4" /></svg
        >Start {other}
      {:else}
        <span class="led" aria-hidden="true"></span>{other}
        {link === 'koblet' ? 'koblet' : 'kobler …'}
      {/if}
    </a>
    <button type="button" class="info" aria-label="Om svev" title="Om svev: personvern og lisenser"
      aria-haspopup="dialog" onclick={() => (aboutOpen = true)}>i</button>
  </div>
  <AboutDialog open={aboutOpen} onclose={() => (aboutOpen = false)} />
  <div class="right">
    {#if status}
      <div class="status">{@render status()}</div>
    {/if}
    {#if actions}
      <div class="actions">{@render actions()}</div>
    {/if}
  </div>
</header>

<style>
  .hdr {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 24px;
    min-height: 52px;
  }
  .left,
  .right,
  .status,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
  }
  .left {
    gap: 12px 24px;
  }
  .right {
    gap: 10px 12px;
    justify-content: flex-end;
  }
  .status {
    gap: 8px;
  }
  .actions {
    gap: 8px;
  }
  h1 {
    font-family: var(--font-display);
    font-size: 30px;
    font-weight: 700;
    letter-spacing: -0.5px;
    line-height: 1.1;
    white-space: nowrap;
  }
  h1 span {
    color: var(--muted);
    font-weight: 500;
  }
  /* Koblingsmerke rett etter logoen: «Start spor» / «● spor koblet». */
  .peer {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: var(--surface);
    color: var(--text-2);
    font-size: 14px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
  }
  .peer::after {
    content: '';
    position: absolute;
    inset: -7px -2px;
  }
  .peer:hover {
    color: var(--text);
    border-color: var(--text-2);
  }
  .peer .led {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--muted);
  }
  .peer.koblet {
    border-color: transparent;
    background: var(--ok-soft, #ddefe4);
    color: var(--text);
  }
  .peer.koblet .led {
    background: var(--ok);
  }
  .peer.kobler .led {
    background: var(--warn, #d97706);
  }
  /* «Om svev»: liten rund knapp etter koblingsmerket. */
  .info {
    position: relative;
    width: 30px;
    height: 30px;
    margin-left: -12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
    background: var(--surface);
    color: var(--text-2);
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 700;
  }
  .info::after {
    content: '';
    position: absolute;
    inset: -7px;
  }
  .info:hover {
    color: var(--text);
    border-color: var(--text-2);
  }
  .info:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .ext {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.7;
  }

  /* hovedhandlinger (brukes av begge apper) */
  .hdr :global(.hbtn) {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 52px;
    padding: 0 22px;
    border: 0;
    border-radius: 12px;
    background: var(--text);
    color: #fff;
    font-size: 17px;
    font-weight: 600;
    white-space: nowrap;
  }
  .hdr :global(.hbtn svg) {
    fill: #fff;
  }
  .hdr :global(.hbtn.on) {
    background: var(--ok);
  }
  .hdr :global(.hbtn:disabled) {
    opacity: 0.7;
  }
  .hdr :global(.hbtn-sq) {
    width: 52px;
    height: 52px;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--surface);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .hdr :global(.hbtn-sq svg) {
    fill: var(--text);
  }
  .hdr :global(.hbtn-sq:disabled svg) {
    fill: var(--line-strong);
  }

  @media (max-width: 1099px) {
    .hdr {
      gap: 12px 16px;
    }
    .left {
      gap: 12px 16px;
    }
    h1 {
      font-size: 26px;
    }
    .hdr :global(.hbtn) {
      padding: 0 14px;
      font-size: 16px;
      gap: 8px;
    }
  }
  @media (max-width: 520px) {
    .right {
      width: 100%;
      justify-content: space-between;
    }
  }
</style>
