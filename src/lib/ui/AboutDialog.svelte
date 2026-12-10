<script lang="ts">
  // «Om svev»: kort informasjon, KI-merking, personvern og lisenser. Åpnes fra headeren.
  interface Props {
    open: boolean;
    onclose: () => void;
  }

  let { open, onclose }: Props = $props();

  let dlg: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  });

  // Klikk på bakgrunnen (utenfor innholdet) lukker.
  function backdrop(e: MouseEvent) {
    if (e.target === dlg) dlg?.close();
  }
</script>

<dialog bind:this={dlg} class="about" aria-labelledby="about-title" onclose={onclose} onclick={backdrop}>
  <div class="body">
    <header>
      <h2 id="about-title">Om svev</h2>
      <button type="button" class="x" aria-label="Lukk" onclick={() => dlg?.close()}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13" /></svg>
      </button>
    </header>

    <p>
      svev er små nettapper for å lære om lydbølger: <strong>klang</strong> er en signalgenerator og
      <strong>spor</strong> et oscilloskop. Alt skjer i nettleseren. svev er et
      <a href="https://naerverk.no" target="_blank" rel="noreferrer">nærverk</a>-prosjekt.
    </p>

    <h3>KI-assistert</h3>
    <p>
      svev er utviklet med KI-assistanse (Claude Code). Koden er gjennomgått og testet, men kan ha feil.
      Meld gjerne fra om noe ikke stemmer.
    </p>

    <h3>Personvern</h3>
    <ul>
      <li>Lyden fra mikrofonen forlater aldri nettleseren og lagres ikke.</li>
      <li>Bare innstillinger lagres, i denne nettleseren.</li>
      <li>Ingen innlogging, informasjonskapsler, sporing eller reklame. Alt lastes fra samme sted som appen.</li>
    </ul>

    <h3>Lisenser</h3>
    <p>
      svev er åpen kildekode under MIT-lisensen. Appen inneholder Svelte (MIT) og fontene Inter, JetBrains Mono
      og Space Grotesk (SIL Open Font License).
    </p>

    <p class="links">
      <a href="https://github.com/Naerverk/svev" target="_blank" rel="noreferrer">Kildekode</a>
      <a href="./tredjepartslisenser.txt" target="_blank" rel="noreferrer">Tredjepartslisenser</a>
      <a href="https://github.com/Naerverk/svev/blob/main/PRIVACY.md" target="_blank" rel="noreferrer">Personvern i detalj</a>
      <a href="https://www.buymeacoffee.com/jenslien" target="_blank" rel="noreferrer">Støtt utviklingen</a>
    </p>
    <p class="contact">Kontakt: <a href="mailto:jens@naerverk.no">jens@naerverk.no</a></p>
    <p class="ver">Versjon {__APP_VERSION__}</p>
  </div>
</dialog>

<style>
  .about {
    width: min(520px, calc(100% - 32px));
    max-height: calc(100dvh - 32px);
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.25);
  }
  .about::backdrop {
    background: rgba(27, 31, 28, 0.45);
  }
  .body {
    padding: 20px 24px 18px;
    font-size: 15px;
    line-height: 1.5;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
  }
  h3 {
    margin: 16px 0 4px;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: var(--muted);
  }
  p,
  ul {
    margin: 0;
    color: var(--text-2);
  }
  ul {
    padding-left: 20px;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    margin-top: 16px;
  }
  .links a {
    color: var(--text);
    font-weight: 500;
  }
  .contact {
    margin-top: 12px;
  }
  .contact a,
  p a {
    color: var(--text);
  }
  .ver {
    margin-top: 12px;
    font-size: 13px;
    color: var(--muted);
  }
  .x {
    width: 44px;
    height: 44px;
    margin: -8px -12px -8px 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 10px;
    background: transparent;
  }
  .x:hover {
    background: var(--bg);
  }
  .x svg {
    fill: none;
    stroke: var(--text);
    stroke-width: 1.8;
    stroke-linecap: round;
  }
  a:focus-visible,
  .x:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
</style>
