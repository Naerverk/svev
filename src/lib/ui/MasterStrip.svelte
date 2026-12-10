<script lang="ts">
  import { dbToGain, formatDb, gainToDb } from '../audio/math';
  import Fader from './Fader.svelte';
  import VuMeter from './VuMeter.svelte';
  import EditableValue from './EditableValue.svelte';
  import { faderToGain, gainToFader, parseDb } from './scale';

  interface Props {
    level: number;
    muted: boolean;
    live: boolean;
    readPeak: () => { left: number; right: number };
    onpeak?: (peak: number) => void;
    onlevel: (g: number) => void;
    ontogglemute: () => void;
  }

  let { level, muted, live, readPeak, onpeak, onlevel, ontogglemute }: Props = $props();

  const text = $derived(formatDb(level));

  function commitDb(t: string) {
    const db = parseDb(t);
    if (db === null) return false;
    onlevel(Math.min(1, dbToGain(Math.min(0, db))));
  }
</script>

<div class="master">
  <div class="head">
    <h2>MASTER</h2>
    <span class="badge">LIMITER PÅ</span>
  </div>

  <div class="meters">
    <div class="col">
      <VuMeter read={readPeak} {live} {onpeak} />
      <span class="cap">VU</span>
    </div>
    <div class="col">
      <div class="fader-box">
        <Fader
          pos={gainToFader(level)}
          label="Mastervolum"
          valueNow={Math.round(gainToFader(level) * 100)}
          valueMin={0}
          valueMax={100}
          valueText={text.replace('−∞', 'minus uendelig').replace('−', 'minus ')}
          fill="var(--master-fg)"
          variant="dark"
          onchange={(p) => onlevel(faderToGain(p))}
        />
      </div>
      <span class="cap">VOLUM</span>
    </div>
  </div>

  <div class="value">
    <EditableValue
      class="mdb"
      {text}
      editText={Number.isFinite(gainToDb(level)) ? String(Math.round(gainToDb(level))) : '−∞'}
      label="Skriv inn mastervolum i dB"
      inputmode="text"
      oncommit={commitDb}
    />
  </div>

  <button type="button" class="mute" class:on={muted} aria-pressed={muted} onclick={ontogglemute}>
    {muted ? 'DEMPET' : 'MUTE'}
  </button>

  <p class="warn">Start lavt. Høye frekvenser på full styrke kan skade hørselen, særlig med hodetelefoner.</p>
</div>

<style>
  .master {
    flex: 1 1 220px;
    min-width: 0;
    background: var(--master-bg);
    color: var(--master-fg);
    border-radius: var(--radius-lg);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  h2 {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
  }
  .badge {
    font-size: 12px;
    letter-spacing: 1px;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--master-sunken);
    color: var(--screen-text-2);
  }
  .meters {
    display: flex;
    justify-content: center;
    gap: 28px;
    height: 300px;
    padding-top: 8px;
  }
  .col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .fader-box {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .cap {
    font-size: 12px;
    letter-spacing: 1px;
    color: var(--master-muted);
  }
  .value {
    display: flex;
    justify-content: center;
  }
  .value :global(.mdb) {
    font-family: var(--font-mono);
    font-size: 24px;
    font-weight: 600;
  }
  .value :global(.ev-input) {
    background: var(--master-sunken);
    color: var(--master-fg);
  }
  .mute {
    height: 56px;
    border: 2px solid var(--danger);
    border-radius: 10px;
    background: var(--danger);
    color: #fff;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: 1px;
  }
  .mute:hover {
    filter: brightness(1.08);
  }
  .mute.on {
    background: #fff;
    color: var(--danger);
  }
  .master :global(:focus-visible) {
    outline-color: #7dd3fc;
  }
  .warn {
    font-size: 13px;
    line-height: 19px;
    color: var(--screen-text-2);
  }
  /* Lav (≥ 1100 × ≤ 1240 px): målere til venstre fyller høyden kanalstripene gir; verdi og MUTE til høyre. */
  @media (min-width: 1100px) and (max-height: 1240px) {
    .master {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto auto;
      grid-template-areas:
        'head head'
        'meters value'
        'meters mute'
        'warn warn';
      gap: 8px 14px;
      padding: 10px 12px;
    }
    .head {
      grid-area: head;
    }
    h2 {
      font-size: 18px;
    }
    .badge {
      font-size: 11px;
      padding: 3px 6px;
    }
    .meters {
      grid-area: meters;
      height: auto;
      min-height: 110px;
      gap: 14px;
      padding-top: 2px;
    }
    .col {
      gap: 4px;
    }
    .value {
      grid-area: value;
      align-self: center;
    }
    .value :global(.mdb) {
      font-size: 22px;
    }
    .mute {
      grid-area: mute;
      height: 44px;
      font-size: 15px;
    }
    .warn {
      grid-area: warn;
      font-size: 11px;
      line-height: 15px;
    }
  }
  /* Kompakt (delt skjerm ≈ 990 px): målere fyller høyden kanalstripene gir. */
  @media (min-width: 700px) and (max-width: 1099px) {
    .master {
      padding: 10px;
      gap: 8px;
    }
    h2 {
      font-size: 17px;
    }
    .badge {
      font-size: 10px;
      padding: 3px 6px;
    }
    .meters {
      flex: 1 1 auto;
      height: auto;
      min-height: 150px;
      gap: 16px;
      padding-top: 4px;
    }
    .value :global(.mdb) {
      font-size: 18px;
    }
    .mute {
      height: 44px;
      font-size: 15px;
    }
    .warn {
      font-size: 11px;
      line-height: 15px;
    }
  }
</style>
