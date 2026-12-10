<script lang="ts">
  // Akkord- og instrumentvalg som ligger i samme rad som forhåndsvalgene.
  // Én tone-meny (C3–H4, bare stamtoner) i stedet for egne menyer for tone og oktav.
  import type { ChordTuning, VoicingState } from '../audio/types';

  interface Option {
    id: string;
    label: string;
  }

  interface Props {
    voicing: VoicingState;
    /** Aktivt valg (fra presetId), ellers null. */
    active: { kind: 'akkord' | 'instrument'; id: string } | null;
    noteNames: readonly string[];
    octaves: readonly number[];
    chordTypes: readonly Option[];
    instruments: readonly Option[];
    onchord: (id: string) => void;
    oninstrument: (id: string) => void;
    onroot: (change: { note?: number; octave?: number; tuning?: ChordTuning }) => void;
  }

  let { voicing, active, noteNames, chordTypes, instruments, onchord, oninstrument, onroot }: Props = $props();

  const NATURALS = [0, 2, 4, 5, 7, 9, 11]; // C D E F G A H
  const TONE_OCTAVES = [3, 4];

  const chordOn = $derived(active?.kind === 'akkord');
  const instOn = $derived(active?.kind === 'instrument');
  const chordValue = $derived(chordOn ? active!.id : '');
  const instValue = $derived(instOn ? active!.id : '');

  const toneKey = (note: number, octave: number) => `${note}:${octave}`;
  const tones = $derived.by(() => {
    const list = TONE_OCTAVES.flatMap((o) => NATURALS.map((n) => ({ note: n, octave: o })));
    // Et lagret valg utenfor listen (f.eks. F♯5) vises fortsatt.
    if (!list.some((t) => t.note === voicing.note && t.octave === voicing.octave)) {
      list.push({ note: voicing.note, octave: voicing.octave });
    }
    return list.map((t) => ({ key: toneKey(t.note, t.octave), label: `${noteNames[t.note]}${t.octave}`, ...t }));
  });

  function pick(e: Event, fn: (id: string) => void) {
    const el = e.currentTarget as HTMLSelectElement;
    if (el.value) fn(el.value);
  }

  function pickTone(e: Event) {
    const [note, octave] = (e.currentTarget as HTMLSelectElement).value.split(':').map(Number);
    onroot({ note, octave });
  }
</script>

<span class="sep" aria-hidden="true"></span>

<select class="sel" class:on={chordOn} aria-label="Akkord" value={chordValue} onchange={(e) => pick(e, onchord)}>
  <option value="" disabled>Akkord …</option>
  {#each chordTypes as t (t.id)}
    <option value={t.id}>{t.label}</option>
  {/each}
</select>

<select class="sel" class:on={instOn} aria-label="Instrument" value={instValue} onchange={(e) => pick(e, oninstrument)}>
  <option value="" disabled>Instrument …</option>
  {#each instruments as t (t.id)}
    <option value={t.id}>{t.label}</option>
  {/each}
</select>

<label class="tone" title="Grunntone for akkord og instrument">
  <span>på</span>
  <select class="sel narrow" value={toneKey(voicing.note, voicing.octave)} onchange={pickTone}>
    {#each tones as t (t.key)}
      <option value={t.key}>{t.label}</option>
    {/each}
  </select>
</label>

{#if chordOn}
  <button
    type="button"
    class="ren"
    class:on={voicing.tuning === 'ren'}
    aria-pressed={voicing.tuning === 'ren'}
    title="Ren stemming (heltallsforhold) i stedet for likesvevende"
    onclick={() => onroot({ tuning: voicing.tuning === 'ren' ? 'likesvevende' : 'ren' })}>Ren stemming</button
  >
{/if}

<style>
  .sep {
    width: 1px;
    align-self: stretch;
    background: var(--line);
    margin: 0 4px;
  }
  .sel {
    appearance: none;
    -webkit-appearance: none;
    font: inherit;
    color: var(--text);
    height: 44px;
    padding: 0 36px 0 16px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background-color: var(--surface);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%233F4642' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 13px center;
    cursor: pointer;
    min-width: 0;
  }
  .sel.narrow {
    padding-left: 12px;
  }
  .sel:hover:not(.on) {
    background-color: var(--bg);
  }
  .sel:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  /* Aktivt valg ser ut som en aktiv forhåndsvalg-knapp. */
  .sel.on {
    border: 2px solid var(--text);
    background-color: var(--text);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%23FFFFFF' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    color: #fff;
    font-weight: 600;
  }
  .sel.on option {
    color: var(--text);
    background: var(--surface);
    font-weight: 400;
  }
  .tone {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    font-size: 14px;
  }
  .ren {
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    font-size: 14px;
  }
  .ren:hover:not(.on) {
    background: var(--bg);
  }
  .ren.on {
    border: 2px solid var(--text);
    font-weight: 600;
  }
  @media (min-width: 1100px) and (max-height: 1240px) {
    /* Bredden følger valgt tekst (ikke lengste alternativ), så raden holder seg på én linje. */
    .sel {
      field-sizing: content;
      padding: 0 30px 0 12px;
      background-position: right 11px center;
    }
    .sel.narrow {
      padding-left: 10px;
    }
    .ren {
      padding: 0 12px;
    }
    .sep {
      margin: 0 2px;
    }
  }
  @media (max-width: 520px) {
    .sep {
      display: none;
    }
    .sel:not(.narrow) {
      flex: 1 1 140px;
    }
  }
</style>
