<script lang="ts">
  // «Om svev»: kort informasjon, med personvern og lisenser som egne visninger i samme dialog
  // (ingenting åpnes utenfor appen). Lisensene hentes fra lisenser.json først når de vises.
  import CoffeeLink from './CoffeeLink.svelte';

  interface Props {
    open: boolean;
    onclose: () => void;
  }

  let { open, onclose }: Props = $props();

  interface LicenseEntry {
    name: string;
    version: string;
    license: string;
    text: string;
  }
  interface LicenseData {
    own: { license: string; text: string };
    thirdParty: LicenseEntry[];
  }

  /** Lesbare navn på pakkene som følger med appen. */
  const LABELS: Record<string, string> = {
    svelte: 'Svelte',
    '@fontsource-variable/inter': 'Inter (font)',
    '@fontsource-variable/jetbrains-mono': 'JetBrains Mono (font)',
    '@fontsource-variable/space-grotesk': 'Space Grotesk (font)',
  };

  let dlg: HTMLDialogElement | undefined = $state();
  let page = $state<'om' | 'personvern' | 'lisenser'>('om');
  let licenses = $state<LicenseData | null>(null);
  let licenseError = $state(false);

  $effect(() => {
    if (!dlg) return;
    if (open && !dlg.open) {
      page = 'om';
      dlg.showModal();
    } else if (!open && dlg.open) dlg.close();
  });

  async function showLicenses() {
    page = 'lisenser';
    if (licenses) return;
    licenseError = false;
    try {
      const r = await fetch('./lisenser.json');
      if (!r.ok) throw new Error(String(r.status));
      licenses = (await r.json()) as LicenseData;
    } catch {
      licenseError = true;
    }
  }

  function go(p: 'om' | 'personvern') {
    page = p;
  }

  // Klikk på bakgrunnen (utenfor innholdet) lukker.
  function backdrop(e: MouseEvent) {
    if (e.target === dlg) dlg?.close();
  }

  const title = $derived(page === 'om' ? 'Om svev' : page === 'personvern' ? 'Personvern' : 'Lisenser');
</script>

<dialog bind:this={dlg} class="about" aria-labelledby="about-title" onclose={onclose} onclick={backdrop}>
  <div class="body">
    <header>
      {#if page !== 'om'}
        <button type="button" class="back" aria-label="Tilbake til Om svev" onclick={() => go('om')}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
        </button>
      {/if}
      <h2 id="about-title">{title}</h2>
      <button type="button" class="x" aria-label="Lukk" onclick={() => dlg?.close()}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13" /></svg>
      </button>
    </header>

    {#if page === 'om'}
      <p>
        svev er små nettapper for å lære om lydbølger: <strong>klang</strong> er en signalgenerator og
        <strong>spor</strong> et oscilloskop. Alt skjer i nettleseren. svev er et nærverk-prosjekt.
      </p>

      <h3>Personvern</h3>
      <p>
        Lyden fra mikrofonen forlater aldri nettleseren og lagres ikke. Bare innstillinger lagres, i denne
        nettleseren. Ingen innlogging, informasjonskapsler, sporing eller reklame.
      </p>
      <button type="button" class="more" onclick={() => go('personvern')}>Mer om personvern</button>

      <h3>Lisenser</h3>
      <p>
        svev er åpen kildekode under MIT-lisensen. Appen inneholder Svelte (MIT) og fontene Inter, JetBrains Mono
        og Space Grotesk (SIL Open Font License).
      </p>
      <button type="button" class="more" onclick={showLicenses}>Vis lisenstekstene</button>

      <div class="support">
        <CoffeeLink />
        <span>Kontakt: <a href="mailto:jens@naerverk.no">jens@naerverk.no</a></span>
      </div>
      <p class="ver">Versjon {__APP_VERSION__}</p>
    {:else if page === 'personvern'}
      <p>svev samler ikke inn noe om deg. Lyden behandles bare i nettleseren på din egen maskin.</p>

      <h3>Lyd</h3>
      <ul>
        <li>klang lager lyden i nettleseren.</li>
        <li>
          spor bruker mikrofonen bare når du trykker på startknappen og nettleseren har fått tillatelse. Lyden ligger
          noen sekunder i minnet og blir aldri lagret, lastet opp eller sendt noe sted.
        </li>
        <li>Når klang og spor er koblet, går signalet direkte mellom de to vinduene på maskinen din.</li>
        <li>«Lagre bilde» lager bildet i nettleseren og laster det ned til maskinen din.</li>
      </ul>

      <h3>Det som lagres</h3>
      <p>
        Bare innstillinger, som kanaler, nivåer, visning, filter og valgt mikrofon, i nettleserens lokale lagring.
        Ingen informasjonskapsler. Du kan slette innstillingene ved å tømme nettstedsdata for siden i nettleseren.
      </p>

      <h3>Nettverk</h3>
      <p>
        Det eneste som lastes ned, er selve appen (også fontene) fra samme nettsted. Ingenting hentes fra Google eller
        andre. Nettstedet ligger hos Cloudflare, som i likhet med alle nettverter kan registrere tekniske data om
        forespørslene (IP-adresse, tidspunkt og nettleser). Lyd og innstillinger sendes aldri.
      </p>

      <h3>Lenker</h3>
      <p>Lenken til Buy Me a Coffee er en vanlig lenke. Ingenting lastes fra tjenesten før du klikker.</p>
    {:else}
      {#if licenseError}
        <p>Klarte ikke å hente lisenstekstene. Prøv igjen senere.</p>
      {:else if !licenses}
        <p>Henter …</p>
      {:else}
        <p>svev og alt som følger med i appen. Trykk på en linje for å se hele lisensteksten.</p>
        <div class="lic">
          <details>
            <summary><span>svev</span><span class="meta">{__APP_VERSION__} · {licenses.own.license}</span></summary>
            <pre>{licenses.own.text}</pre>
          </details>
          {#each licenses.thirdParty as l (l.name)}
            <details>
              <summary><span>{LABELS[l.name] ?? l.name}</span><span class="meta">{l.version} · {l.license}</span></summary>
              <pre>{l.text}</pre>
            </details>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
</dialog>

<style>
  .about {
    width: min(540px, calc(100% - 32px));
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
    padding: 20px 24px 20px;
    font-size: 15px;
    line-height: 1.5;
  }
  header {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-bottom: 8px;
  }
  h2 {
    flex: 1 1 auto;
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
  }
  h3 {
    margin: 16px 0 4px;
    font-size: 15px;
    font-weight: 600;
  }
  p,
  ul {
    margin: 0;
    color: var(--text-2);
  }
  ul {
    padding-left: 20px;
  }
  li + li {
    margin-top: 4px;
  }
  a {
    color: var(--text);
  }
  .more {
    margin-top: 6px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    font-weight: 500;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .support {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
    margin-top: 20px;
    color: var(--text-2);
  }
  .ver {
    margin-top: 12px;
    font-size: 13px;
    color: var(--muted);
  }
  .lic {
    margin-top: 12px;
    border-top: 1px solid var(--line);
  }
  details {
    border-bottom: 1px solid var(--line);
  }
  summary {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 2px;
    cursor: pointer;
    font-weight: 500;
  }
  summary .meta {
    color: var(--muted);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  pre {
    margin: 0 0 12px;
    max-height: 260px;
    overflow: auto;
    padding: 12px;
    border-radius: 8px;
    background: var(--surface-soft);
    font-size: 12px;
    line-height: 1.45;
    white-space: pre-wrap;
    color: var(--text-2);
  }
  .x,
  .back {
    flex: none;
    width: 44px;
    height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 10px;
    background: transparent;
  }
  .x {
    margin: -8px -12px -8px 0;
  }
  .back {
    margin: -8px 0 -8px -12px;
  }
  .x:hover,
  .back:hover {
    background: var(--bg);
  }
  .x svg,
  .back svg {
    fill: none;
    stroke: var(--text);
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  a:focus-visible,
  .more:focus-visible,
  summary:focus-visible,
  .x:focus-visible,
  .back:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
</style>
