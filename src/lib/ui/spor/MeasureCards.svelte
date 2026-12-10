<script lang="ts">
  // Måleverdier under skjermen: én rad per synlig spor med tuner (TONE) og fire målekort.
  import type { NoteReading } from '../../scope/note';
  import { freqParts, num, sig, timeParts } from './format';
  import type { MeasureView, SourceId } from './types';

  interface Row {
    id: SourceId;
    label: string;
    color: string;
    m: MeasureView | null;
    /** Nærmeste tone, null når tonen er uklar (støy, akkord, stillhet). */
    note?: NoteReading | null;
  }

  interface Props {
    rows: Row[];
    /** Tunerens referanse (A4 i Hz) og valgene. */
    a4?: number;
    a4Options?: readonly number[];
    ona4?: (a4: number) => void;
  }

  let { rows, a4 = 440, a4Options = [], ona4 }: Props = $props();

  /** Innenfor ±5 cent regnes tonen som stemt. */
  const IN_TUNE = 5;
  const centText = (c: number) => `${c >= 0 ? '+' : '\u2212'}${Math.abs(Math.round(c))}`;
  const needlePos = (c: number) => `${50 + Math.max(-50, Math.min(50, c))}%`;

  function cells(m: MeasureView | null) {
    const f = m?.frequency ? freqParts(m.frequency, 4) : { value: '—', unit: 'Hz' };
    const p = m?.period ? timeParts(m.period, 3) : { value: '—', unit: 'ms' };
    const vpp = m?.vpp != null && m.vpp > 0 ? sig(m.vpp, 2) : '—';
    const db = m?.rmsDbfs == null ? '—' : m.rmsDbfs === -Infinity ? '\u2212∞' : num(m.rmsDbfs, 0);
    return [
      { k: 'FREKVENS', v: f.value, u: f.unit },
      { k: 'PERIODE', v: p.value, u: p.unit },
      { k: 'TOPP–TOPP', v: vpp, u: '' },
      { k: 'NIVÅ', v: db, u: 'dBFS' },
    ];
  }
</script>

<section class="meas" aria-label="Måleverdier">
  {#each rows as r (r.id)}
    <div class="row" role="group" aria-label="Måleverdier {r.label}">
      {#if rows.length > 1}
        <span class="who"><span class="sw" style:background={r.color} aria-hidden="true"></span>{r.label}</span>
      {/if}
      <dl class="grid">
        <div class="card tone" style:--c={r.color} class:tinted={rows.length > 1}>
          <dt>
            TONE
            {#if ona4 && a4Options.length > 0 && r === rows[0]}
              <select class="ref" aria-label="Referansetone A4" title="Referansetone: A4 i Hz" value={String(a4)}
                onchange={(e) => ona4(Number(e.currentTarget.value))}>
                {#each a4Options as o (o)}
                  <option value={String(o)}>A = {o}</option>
                {/each}
              </select>
            {/if}
          </dt>
          {#if r.note}
            {@const ok = Math.abs(r.note.cents) <= IN_TUNE}
            <dd class="tune" class:ok aria-label="{r.note.name}{r.note.octave}, {centText(r.note.cents)} cent">
              <span class="nn">{r.note.name}<sub>{r.note.octave}</sub></span>
              <span class="meter" aria-hidden="true"><span class="needle" style:left={needlePos(r.note.cents)}></span></span>
              <span class="ct">{centText(r.note.cents)}<span class="u">cent</span></span>
            </dd>
          {:else}
            <dd>—</dd>
          {/if}
        </div>
        {#each cells(r.m) as c (c.k)}
          <div class="card" style:--c={r.color} class:tinted={rows.length > 1}>
            <dt>{c.k}</dt>
            <dd>{c.v}{#if c.u}<span class="u">{c.u}</span>{/if}</dd>
          </div>
        {/each}
      </dl>
    </div>
  {/each}
</section>

<style>
  .meas {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .who {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: var(--text-2);
  }
  .sw {
    width: 16px;
    height: 4px;
    border-radius: 2px;
  }
  .grid {
    margin: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) repeat(4, minmax(0, 1fr));
    gap: 12px;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .card.tinted {
    border-left: 4px solid var(--c);
  }
  dt {
    font-size: 12px;
    letter-spacing: 1px;
    color: var(--muted);
  }
  dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 30px;
    font-weight: 600;
    line-height: 38px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }
  dt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .ref {
    font: inherit;
    font-size: 11px;
    letter-spacing: 0;
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    padding: 0 2px;
    cursor: pointer;
  }
  /* Tuner: tonenavn · nål (−50 … +50 cent) · avvik, på én linje (samme høyde som de andre kortene). */
  .tune {
    display: flex;
    align-items: center;
    gap: 10px;
    --tc: #b45309;
  }
  .tune.ok {
    --tc: var(--ok);
  }
  .nn {
    flex: none;
    min-width: 2.3ch;
  }
  .nn sub {
    font-size: 0.6em;
    vertical-align: baseline;
    margin-left: 1px;
  }
  .meter {
    position: relative;
    flex: 1 1 auto;
    min-width: 36px;
    height: 16px;
    border-radius: 4px;
    background: linear-gradient(90deg, transparent calc(45% - 1px), var(--ok-bg) calc(45% - 1px), var(--ok-bg) 55%, transparent 55%),
      var(--surface-sunken);
  }
  .meter::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 2px;
    bottom: 2px;
    width: 1px;
    background: var(--ok);
  }
  .needle {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 4px;
    margin-left: -2px;
    border-radius: 2px;
    background: var(--tc);
    transition: left 0.25s ease-out;
  }
  .ct {
    flex: none;
    font-size: 0.7em;
    color: var(--tc);
  }
  .ct .u {
    font-size: 0.7em;
    margin-left: 0.2em;
  }
  .u {
    margin-left: 0.3em;
    font-size: 16px;
    color: var(--muted);
  }
  /* Bredt, men lavt vindu: kompakte kort, og ved to spor står navnet til venstre for kortene. */
  @media (min-width: 1100px) and (max-height: 1240px) {
    .meas {
      gap: 6px;
    }
    .row {
      flex-direction: row;
      align-items: center;
      gap: 10px;
    }
    .who {
      flex: none;
      width: 82px;
    }
    .grid {
      flex: 1 1 auto;
      gap: 8px;
    }
    .card {
      padding: 6px 12px;
      gap: 0;
      border-radius: 12px;
    }
    dt {
      font-size: 11px;
    }
    dd {
      font-size: 22px;
      line-height: 28px;
    }
    .u {
      font-size: 14px;
    }
  }
  @media (max-width: 900px) {
    dd {
      font-size: 24px;
      line-height: 32px;
    }
  }
  @media (max-width: 640px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .card.tone {
      grid-column: 1 / -1;
    }
    .card {
      padding: 10px 12px;
    }
  }
</style>
