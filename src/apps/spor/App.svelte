<script lang="ts">
  import { onDestroy } from 'svelte';
  import { spor } from '../../lib/scope/spor.svelte';
  import { TRIGGER_DIV } from '../../lib/scope/frame';
  import { magnitudeDb } from '../../lib/scope/filter';
  import AppHeader from '../../lib/ui/AppHeader.svelte';
  import { KLANG_URL } from '../../lib/link/config';
  import ScopeScreen from '../../lib/ui/spor/ScopeScreen.svelte';
  import SpectrumScreen from '../../lib/ui/spor/SpectrumScreen.svelte';
  import StepKnob from '../../lib/ui/StepKnob.svelte';
  import Segmented from '../../lib/ui/Segmented.svelte';
  import StatusPill from '../../lib/ui/StatusPill.svelte';
  import { A4_OPTIONS, noteFromFreq, TUNER_MIN_CLARITY, type NoteReading } from '../../lib/scope/note';
  import MeasureCards from '../../lib/ui/spor/MeasureCards.svelte';
  import FilterRow from '../../lib/ui/spor/FilterRow.svelte';
  import InputMeter from '../../lib/ui/spor/InputMeter.svelte';
  import { HARMONIC_REFS, isHarmonicRef } from '../../lib/scope/harmonics';
  import { saveSnapshot } from '../../lib/ui/spor/snapshot';
  import {
    formatDiv,
    filterSummary,
    formatGain,
    GAIN_STEPS,
    num,
    parseNumber,
    parseTimeDiv,
    sig,
    TIME_STEPS,
    Y_STEPS,
  } from '../../lib/ui/spor/format';
  import {
    TRACE_COLORS,
    TRACE_LABELS,
    type MeasureView,
    type SourceId,
    type SpectrumFrame,
    type TraceFrame,
    type TraceView,
  } from '../../lib/ui/spor/types';

  type Mode = 'mic' | 'klang' | 'begge';

  const st = spor.state;

  const linkStatus = spor.link.status;
  const linkInfo = spor.link.info;

  // ---------- kildevalg ----------
  const mode: Mode = $derived(
    st.sources.mic.enabled && st.sources.klang.enabled ? 'begge' : st.sources.klang.enabled ? 'klang' : 'mic',
  );
  // Kalles fra klikk: storen starter/stopper mikrofonen etter valget.
  async function setMode(m: Mode) {
    if (m !== 'begge') {
      if (st.trigger.source !== m) spor.setTrigger({ source: m });
    }
    await spor.setSourceMode(m);
    await refreshDevices();
    poll();
  }

  const enabledIds = $derived((['klang', 'mic'] as const).filter((id) => st.sources[id].enabled));
  const traces: TraceView[] = $derived(
    enabledIds
      .filter((id) => st.traces[id].visible)
      .map((id) => ({ id, color: TRACE_COLORS[id], gain: st.traces[id].gain, label: TRACE_LABELS[id] })),
  );

  // ---------- poll (4 Hz): aktiv-status, måleverdier, trigget ----------
  let active = $state({ mic: false, klang: false });
  let meas = $state<Record<SourceId, MeasureView | null>>({ mic: null, klang: null });
  let notes = $state<Record<SourceId, NoteReading | null>>({ mic: null, klang: null });

  /** Tuner: bare når perioden er tydelig og signalet ikke er svakt (ellers «—»). */
  function tunerNote(m: MeasureView | null, prev: number | null): NoteReading | null {
    if (!m?.frequency || (m.clarity ?? 0) < TUNER_MIN_CLARITY || (m.rmsDbfs ?? -Infinity) < -60) return null;
    return noteFromFreq(m.frequency, st.tunerA4, prev);
  }
  let triggered = $state(false);
  let sampleRate = $state(0);
  let points = $state(0);
  let dropped = $state(0);

  function poll() {
    active = { mic: spor.sources.mic.active, klang: spor.sources.klang.active };
    const s = spor.link.stats();
    dropped = s.dropped;
    if (st.hold) return;
    const m: Record<SourceId, MeasureView | null> = { mic: null, klang: null };
    const n: Record<SourceId, NoteReading | null> = { mic: null, klang: null };
    for (const id of enabledIds) {
      m[id] = active[id] ? spor.measurements(id) : null;
      n[id] = tunerNote(m[id], notes[id]?.midi ?? null);
    }
    meas = m;
    notes = n;
    const f = lastFrame[spor.triggerSource] ?? lastFrame[enabledIds[0]];
    triggered = !!f?.triggered;
    const src = spor.sources[spor.triggerSource].active ? spor.triggerSource : enabledIds.find((id) => active[id]);
    sampleRate = src ? spor.sources[src].sampleRate : 0;
    points = f ? Math.round(f.count) : 0;
  }
  const pollId = setInterval(poll, 250);
  onDestroy(() => clearInterval(pollId));

  // ---------- rammer (leses av canvas-løkkene, aldri reaktivt) ----------
  const lastFrame: Partial<Record<SourceId, TraceFrame | null>> = {};
  const frameBufs: Partial<Record<SourceId, Float32Array>> = {};
  const specBufs: Partial<Record<SourceId, Float32Array>> = {};
  function getFrame(id: SourceId): TraceFrame | null {
    if (!spor.sources[id].active) return (lastFrame[id] = null);
    const f = spor.frame(id, frameBufs[id]);
    if (f) frameBufs[id] = f.data;
    lastFrame[id] = f;
    return f;
  }
  function getSpectrum(id: SourceId): SpectrumFrame | null {
    if (!spor.sources[id].active) return null;
    const s = spor.spectrum(id, undefined, specBufs[id]);
    if (s) specBufs[id] = s.db;
    return s;
  }

  // ---------- mikrofon ----------
  const micBusy = $derived(spor.micStatus === 'starter');
  const micError = $derived(spor.micError);
  let devices = $state<{ deviceId: string; label: string }[]>([]);

  async function refreshDevices() {
    devices = (await spor.listInputDevices()).filter((d) => d.deviceId && d.deviceId !== 'default');
  }
  $effect(() => {
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    md.addEventListener('devicechange', refreshDevices);
    return () => md.removeEventListener('devicechange', refreshDevices);
  });

  // getUserMedia krever klikk: storen kaster ikke, feil havner i spor.micError (norsk).
  async function startMic() {
    if (micBusy) return;
    await spor.startMic();
    await refreshDevices();
    poll();
  }

  async function chooseDevice(id: string) {
    await spor.setDevice(id || null);
    poll();
  }

  // ---------- kontroller ----------
  // Én GAIN per aktiv kilde: i «Begge» vises klang og mikrofon samtidig (ingen målvelger).
  const gainIds: SourceId[] = $derived(mode === 'begge' ? ['klang', 'mic'] : [mode]);
  const trigSource: SourceId = $derived(mode === 'begge' ? st.trigger.source : mode);
  const trigGain = $derived(st.traces[trigSource].gain);

  const isLive = $derived(traces.some((t) => active[t.id]));
  const liveState = $derived(st.hold ? 'hold' : isLive ? 'live' : 'idle');

  const ydiv = (v: number) => sig(v, 2);

  const overlay = $derived.by(() => {
    const g =
      mode === 'begge'
        ? traces.map((t) => formatGain(t.gain)).join(' / ')
        : formatGain(st.traces[mode].gain);
    const arrow = st.trigger.edge === 'rising' ? '↑' : '↓';
    const trigSrc = mode === 'begge' ? `${TRACE_LABELS[trigSource].toLowerCase()} ` : '';
    const sr = sampleRate > 0 ? `${sig(sampleRate / 1000, 3)} kHz` : '— kHz';
    return {
      tl: `Gain ${g} · ${ydiv(st.yPerDiv)}/rute`,
      tc: `${formatDiv(st.timePerDiv)}/div`,
      tr: `Trigger ${trigSrc}${arrow} ${num(st.trigger.level, 2)}`,
      bl: !isLive ? 'Ingen signal' : triggered ? 'Trigget · låst' : 'Fri løping',
      br: `${sr} · ${points} punkter`,
    };
  });
  // ---------- filtre ----------
  // Under HOLD viser skjermteksten filtrene slik de var da bildet ble frosset (bildet er filtrert
  // med dem); endringer gjelder det levende signalet og vises når HOLD slås av.
  let heldFilters = $state<typeof st.filters | null>(null);
  $effect.pre(() => {
    if (st.hold && !heldFilters) heldFilters = $state.snapshot(st.filters);
    else if (!st.hold && heldFilters) heldFilters = null;
  });
  const shownFilters = $derived(heldFilters ?? st.filters);
  /** «klang HP 100 Hz · LP 2,0 kHz · 12 dB/okt» per synlig spor med aktivt filter. */
  const filterNotes = $derived(
    traces.flatMap((t) => {
      const sum = filterSummary(shownFilters[t.id]);
      return sum ? [{ id: t.id, text: `${t.label.toLowerCase()} ${sum}`, color: t.color }] : [];
    }),
  );
  const filterCurves = $derived(
    filterNotes.map((n) => ({
      ...n,
      db: (f: number) => magnitudeDb(shownFilters[n.id], f, spor.sources[n.id].sampleRate || 48000),
    })),
  );

  const specOverlay = $derived({
    tl: 'Spekter · dBFS/Hz',
    tr: sampleRate > 0 ? `${sig(sampleRate / 1000, 3)} kHz · FFT` : 'FFT',
  });

  const rows = $derived(
    traces.map((t) => ({ id: t.id, label: t.label, color: t.color, m: meas[t.id], note: notes[t.id] })),
  );
  const inputDb = $derived.by(() => {
    const m = meas[mode === 'klang' ? 'klang' : 'mic'];
    const v = m?.peakDbfs;
    return v == null ? null : v;
  });

  // ---------- kobling ----------
  const klangHint = $derived.by(() => {
    if (!st.sources.klang.enabled) return null;
    if ($linkStatus !== 'koblet') return 'Trykk «Start klang» øverst for å åpne signalgeneratoren og koble den til.';
    if ($linkInfo && !$linkInfo.running) return 'klang er koblet, men lyden er av. Trykk «Start lyd» i klang.';
    return null;
  });

  // ---------- skjerm-ref og lagring ----------
  let scopeRef: ScopeScreen | undefined = $state();
  let specRef: SpectrumScreen | undefined = $state();
  let saveMsg = $state<string | null>(null);

  function saveImage() {
    const img = st.view === 'tid' ? scopeRef?.capture() : specRef?.capture();
    if (!img) return;
    const settings = [
      `Visning: ${st.view === 'tid' ? 'Tid' : 'Spekter'}`,
      `Kilde: ${mode === 'begge' ? 'Begge' : TRACE_LABELS[mode]}`,
      ...traces.map((t) => `Gain ${t.label.toLowerCase()}: ${formatGain(t.gain)}`),
      `Tid/rute: ${formatDiv(st.timePerDiv)}`,
      `Y-skala: ${ydiv(st.yPerDiv)} /rute`,
      ...traces.map((t) => `Filter ${t.label.toLowerCase()}: ${filterSummary(shownFilters[t.id]) ?? 'av'}`),
      `Trigger: ${TRACE_LABELS[st.trigger.source].toLowerCase()}, ${st.trigger.edge === 'rising' ? 'stigende' : 'fallende'}, nivå ${num(st.trigger.level, 2)}`,
    ];
    saveSnapshot(img, {
      title: 'svev·spor',
      settings,
      rows: rows.map((r) => ({ label: r.label, color: r.color, m: r.m })),
    });
    saveMsg = 'Bilde lagret';
    setTimeout(() => (saveMsg = null), 2500);
  }

  let autoMsg = $state<string | null>(null);
  function runAuto() {
    const r = spor.auto();
    autoMsg = r ? null : 'Ingen signal å stille inn etter';
    if (!r) setTimeout(() => (autoMsg = null), 3000);
  }

  // ---------- tastatursnarveier ----------
  function onkeydown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, select, textarea, [role=slider]')) return;
    if (e.key === 'h' || e.key === 'H') {
      spor.toggleHold();
      e.preventDefault();
    } else if (e.key === 'a' || e.key === 'A') {
      runAuto();
      e.preventDefault();
    }
  }
</script>

<svelte:window {onkeydown} />

{#snippet srcIcon(id: Mode, on: boolean)}
  {#if id === 'mic'}
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" class="ico" class:on
      ><path d="M12 3 a3 3 0 0 1 3 3 v6 a3 3 0 0 1 -6 0 v-6 a3 3 0 0 1 3 -3 Z M6 11 a6 6 0 0 0 12 0 M12 17 v4" /></svg
    >
  {:else if id === 'klang'}
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" class="ico" class:on
      ><path d="M2 12 C5 4 7 4 9 12 C11 20 13 20 15 12 C17 4 19 4 22 12" /></svg
    >
  {/if}
{/snippet}


<div class="app-page">
  <div class="app-wrap">
    <AppHeader app="spor" hrefs={{ klang: KLANG_URL }} link={$linkStatus} onopen={() => spor.link.openKlang()}>
      {#snippet status()}
        <StatusPill
          tone={liveState === 'hold' ? 'hold' : liveState === 'live' ? 'live' : 'off'}
          text={liveState === 'hold' ? 'Hold' : liveState === 'live' ? 'Live' : 'Venter'}
          label={liveState === 'hold' ? 'Visning fryst (HOLD)' : liveState === 'live' ? 'Signal (LIVE)' : 'Venter på signal'}
        />
      {/snippet}
      {#snippet actions()}
        <div class="kilde">
        <Segmented
          label="Kilde"
          size="lg"
          value={mode}
          options={[
            { value: 'mic', label: 'Mikrofon' },
            { value: 'klang', label: 'klang' },
            { value: 'begge', label: 'Begge' },
          ]}
          icon={srcIcon}
          onchange={setMode}
        />
        </div>
        {#if st.sources.mic.enabled && spor.micStatus !== 'på'}
          <button type="button" class="hbtn mic-btn" onclick={startMic} disabled={micBusy} aria-describedby={micError ? 'mic-err' : undefined}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"
              ><path d="M12 3 a3 3 0 0 1 3 3 v6 a3 3 0 0 1 -6 0 v-6 a3 3 0 0 1 3 -3 Z M6 11 a6 6 0 0 0 12 0 M12 17 v4" /></svg
            >{micBusy ? 'Starter …' : 'Start mikrofon'}
          </button>
        {/if}
      {/snippet}
    </AppHeader>

    <div class="main">
      <div class="left" class:two={rows.length > 1}>
        <div class="app-bar" class:spec={st.view === 'spekter'}>
          <div class="tabs" role="tablist" aria-label="Visning">
            {#each [{ v: 'tid', l: 'Tid' }, { v: 'spekter', l: 'Spekter (FFT)' }] as const as t (t.v)}
              <button
                type="button"
                role="tab"
                id="tab-{t.v}"
                aria-selected={st.view === t.v}
                aria-controls="panel-view"
                tabindex={st.view === t.v ? 0 : -1}
                class:on={st.view === t.v}
                onclick={() => spor.setView(t.v)}
                onkeydown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                    const next = st.view === 'tid' ? 'spekter' : 'tid';
                    spor.setView(next);
                    document.getElementById(`tab-${next}`)?.focus();
                    e.preventDefault();
                  }
                }}>{t.l}</button
              >
            {/each}
          </div>
          {#if st.view === 'spekter'}
            <label class="refsel" title="Forventet nivå for overtonene n·f (relativt til målt grunntone). Topper som ikke ligger på n·f er forvrengning eller aliasing.">
              <select
                class="sel"
                aria-label="Referansekurve for overtoner"
                class:on={st.spectrumRef !== 'ingen'}
                value={st.spectrumRef}
                onchange={(e) => {
                  const v = e.currentTarget.value;
                  if (isHarmonicRef(v)) spor.setSpectrumRef(v);
                }}
              >
                {#each HARMONIC_REFS as r (r.value)}
                  <option value={r.value}>{r.value === 'ingen' ? 'Ingen referanse' : `Ref. ${r.label.charAt(0).toLowerCase()}${r.label.slice(1)}`}</option>
                {/each}
              </select>
            </label>
            <button type="button" class="avg" class:on={st.spectrumAvg} aria-pressed={st.spectrumAvg}
              title="Gjennomsnitt over flere målinger: roligere støygulv, samme nivåer"
              onclick={() => spor.toggleSpectrumAvg()}>Snitt</button
            >
            <button type="button" class="avg" class:on={st.spectrumNyquist} aria-pressed={st.spectrumNyquist}
              title="Vis Nyquist-grensen (halve samplefrekvensen): over den finnes ingen frekvenser"
              onclick={() => spor.toggleSpectrumNyquist()}>Nyquist</button
            >
          {/if}
          <InputMeter db={inputDb} />
        </div>

        <div id="panel-view" class="view" role="tabpanel" aria-labelledby="tab-{st.view}" aria-describedby="screen-desc">
          <p class="visually-hidden" id="screen-desc">
            {st.view === 'tid'
              ? `Oscilloskopskjerm, 10 × 8 ruter. ${overlay.tl}, ${overlay.tc}, ${overlay.tr}.`
              : 'Frekvensspekter fra 20 Hz til 20 kHz i dBFS.'}
            {filterNotes.length ? `Filter: ${filterNotes.map((n) => n.text).join('; ')}.` : ''}
          </p>
          {#if st.view === 'tid'}
            <ScopeScreen
              bind:this={scopeRef}
              {traces}
              {getFrame}
              timePerDiv={st.timePerDiv}
              yPerDiv={st.yPerDiv}
              trigger={{ ...st.trigger, source: trigSource }}
              triggerGain={trigGain}
              triggerDiv={TRIGGER_DIV}
              hold={st.hold}
              cursors={st.cursors}
              {overlay}
              notes={filterNotes}
              oncursors={(c) => spor.setCursors(c)}
              ontriggerlevel={(level) => spor.setTrigger({ level })}
              onedge={() => spor.setTrigger({ edge: st.trigger.edge === 'rising' ? 'falling' : 'rising' })}
            />
          {:else}
            <SpectrumScreen
              bind:this={specRef}
              {traces}
              {getSpectrum}
              hold={st.hold}
              overlay={specOverlay}
              filters={filterCurves}
              fundamentals={{ klang: meas.klang?.frequency ?? null, mic: meas.mic?.frequency ?? null }}
              reference={st.spectrumRef}
              average={st.spectrumAvg}
              nyquist={st.spectrumNyquist}
            />
          {/if}
        </div>


        <div class="app-notes">
          {#if micError}
            <p class="err" id="mic-err" role="alert">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"
                ><circle cx="8" cy="8" r="7" /><path d="M8 4.5v4.5M8 11.2v.3" /></svg
              >{micError}
            </p>
          {/if}
          {#if klangHint}
            <p>{klangHint}</p>
          {/if}
          {#if mode === 'begge' && st.view === 'tid'}
            <p class="note">I «Begge» er tidsforholdet mellom mikrofon og klang omtrentlig (to ulike lydklokker).</p>
          {/if}
          {#if dropped > 0}
            <p class="diag">Tapte blokker fra klang: {dropped}</p>
          {/if}
        </div>

        <MeasureCards {rows} a4={st.tunerA4} a4Options={A4_OPTIONS} ona4={(v) => spor.setTunerA4(v)} />
      </div>

      <aside class="panel" aria-label="Kontroller">
        <!-- AUTO og HOLD side om side (som AUTO og RUN/STOP på et oscilloskop). -->
        <div class="ah">
          <button type="button" class="auto" onclick={runAuto} aria-describedby="auto-desc" aria-keyshortcuts="a">
            <span class="big">Auto</span>
            <span class="small" id="auto-desc" aria-live="polite">{autoMsg ?? 'tid · gain · trigger'}</span>
          </button>
          <button
            type="button"
            class="hold"
            class:on={st.hold}
            aria-pressed={st.hold}
            aria-describedby="hold-desc"
            onclick={() => spor.toggleHold()}
            aria-keyshortcuts="h"
          >
            <span class="big">
              {#if st.hold}
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2 L14 8 L4 14 Z" /></svg>
              {:else}
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"
                  ><rect x="3" y="2" width="3.5" height="12" rx="1" /><rect x="9.5" y="2" width="3.5" height="12" rx="1" /></svg
                >
              {/if}
              Hold
            </span>
            <span class="small" id="hold-desc">{st.hold ? 'trykk for live' : 'frys bildet'}</span>
          </button>
        </div>

        {#each gainIds as id (id)}
          <!-- Kanalboks per kilde: GAIN + filterflanke på én linje, LP/HP under (mikser-lignende). -->
          <div class="chan" class:multi={gainIds.length > 1} style:--tc={TRACE_COLORS[id]}>
            <div class="chan-top">
              <StepKnob
                label={gainIds.length > 1 ? `Gain ${TRACE_LABELS[id].toLowerCase()}` : 'Gain'}
                hint={gainIds.length > 1 ? '' : 'forsterkning'}
                ariaLabel="Gain {TRACE_LABELS[id].toLowerCase()}"
                steps={GAIN_STEPS}
                value={st.traces[id].gain}
                format={formatGain}
                editText={(v) => sig(v, 2)}
                parse={parseNumber}
                color={TRACE_COLORS[id]}
                swatch={gainIds.length > 1 ? TRACE_COLORS[id] : undefined}
                disabled={st.view !== 'tid'}
                onchange={(g) => spor.setGain(id, g)}
              />
              <div class="slope">
                <span class="slope-head"
                  ><span class="lbl">Filter</span><span class="unit" title="Hvor bratt filtrene demper: 12 eller 24 dB per oktav"
                    >dB/okt</span
                  ></span
                >
                <Segmented
                  label="Filterflanke {TRACE_LABELS[id].toLowerCase()} (dB per oktav)"
                  grid
                  value={String(st.filters[id].slope) as '12' | '24'}
                  options={[
                    { value: '12', label: '12', aria: '12 dB per oktav' },
                    { value: '24', label: '24', aria: '24 dB per oktav' },
                  ]}
                  onchange={(v) => spor.setFilterSlope(id, v === '24' ? 24 : 12)}
                />
              </div>
            </div>
            <FilterRow
              name={TRACE_LABELS[id].toLowerCase()}
              color={TRACE_COLORS[id]}
              lp={st.filters[id].lp}
              hp={st.filters[id].hp}
              onchange={(kind, partial) => spor.setFilter(id, kind, partial)}
            />
          </div>
        {/each}
        <StepKnob
          label="Tid/rute"
          hint="x-skala"
          ariaLabel="Tid per rute"
          steps={TIME_STEPS}
          value={st.timePerDiv}
          format={formatDiv}
          parse={parseTimeDiv}
          disabled={st.view !== 'tid'}
          onchange={(v) => spor.setTimePerDiv(v, true)}
        />
        <StepKnob
          label="Y-skala"
          hint="per rute"
          ariaLabel="Y-skala per rute"
          steps={Y_STEPS}
          value={st.yPerDiv}
          format={ydiv}
          parse={parseNumber}
          disabled={st.view !== 'tid'}
          onchange={(v) => spor.setYPerDiv(v, true)}
        />

        {#if mode === 'begge'}
          <div class="sect">
            <span class="lbl" id="trig-src-lbl">Trigger</span>
            <Segmented
              label="Triggerkilde"
              grid
              value={st.trigger.source}
              options={(['klang', 'mic'] as const).map((id) => ({
                value: id,
                label: TRACE_LABELS[id],
                aria: `Trigg på ${TRACE_LABELS[id].toLowerCase()}`,
                color: TRACE_COLORS[id],
              }))}
              onchange={(v) => spor.setTrigger({ source: v })}
            />
          </div>
        {/if}


        <div class="tools">
          <button
            type="button"
            class="tool"
            class:on={st.cursors.enabled}
            aria-pressed={st.cursors.enabled}
            disabled={st.view !== 'tid'}
            onclick={() => spor.setCursors({ enabled: !st.cursors.enabled })}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"
              ><path d="M7 3v18M17 3v18M3 8h18M3 16h18" stroke-dasharray="2 2.5" /></svg
            >Markører
          </button>
          <button type="button" class="tool" onclick={saveImage}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"
              ><path d="M12 3v12M7 10l5 5 5-5M4 19h16" /></svg
            >Lagre bilde
          </button>
        </div>
        <p class="visually-hidden" role="status">{saveMsg ?? ''}</p>

        {#if st.sources.mic.enabled && devices.length > 0}
          <label class="sect dev">
            <span class="lbl">Inngang</span>
            <select
              value={st.sources.mic.deviceId ?? devices[0]?.deviceId}
              onchange={(e) => chooseDevice((e.currentTarget as HTMLSelectElement).value)}
            >
              {#each devices as d (d.deviceId)}
                <option value={d.deviceId}>{d.label}</option>
              {/each}
            </select>
          </label>
        {/if}

      </aside>
    </div>
  </div>
</div>

<style>
  .ico {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .ico.on {
    stroke: var(--text);
  }
  .mic-btn svg {
    fill: none !important;
    stroke: #fff;
    stroke-width: 2;
    stroke-linecap: round;
  }
  .note {
    font-size: 13px;
    color: var(--muted);
  }

  /* hoveddel: skjermkolonnen følger felles skjermhøyde (--screen-h), panelet ved siden av */
  .main {
    display: flex;
    flex-wrap: wrap;
    gap: 24px;
    align-items: flex-start;
  }
  .left {
    flex: 999 1 520px;
    min-width: 0;
    max-width: calc(var(--screen-h) * 1.25);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .refsel {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  /* Spekter: kortere inngangsmåler, så referansevalget får plass på samme rad. */
  .app-bar.spec :global(.meter .bar) {
    width: 72px;
  }
  .refsel .sel {
    appearance: none;
    -webkit-appearance: none;
    font: inherit;
    font-size: 14px;
    color: var(--text);
    height: 44px;
    padding: 0 34px 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background-color: var(--surface);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%233F4642' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 12px center;
    cursor: pointer;
    min-width: 0;
  }
  .refsel .sel:hover {
    background-color: var(--bg);
  }
  .refsel .sel.on {
    border-color: var(--text);
    box-shadow: inset 0 0 0 1px var(--text);
    font-weight: 600;
  }
  .avg {
    flex: none;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    font-size: 14px;
  }
  .avg:hover:not(.on) {
    background: var(--bg);
  }
  .avg.on {
    border-color: var(--text);
    box-shadow: inset 0 0 0 1px var(--text);
    font-weight: 600;
  }
  .tabs {
    display: flex;
    gap: 4px;
    background: var(--surface-sunken);
    padding: 4px;
    border-radius: 12px;
  }
  .tabs button {
    min-height: 44px;
    padding: 0 18px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--text-2);
  }
  .tabs button:hover:not(.on) {
    color: var(--text);
    background: rgba(255, 255, 255, 0.5);
  }
  .tabs button.on {
    background: var(--surface);
    font-weight: 600;
    color: var(--text);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }

  /* kanalboks: GAIN + filterflanke, LP/HP under */
  .chan {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border-top: 1px solid var(--line-soft);
    padding-top: 14px;
  }
  .chan-top {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    align-items: stretch;
  }
  .panel .chan :global(div.row) {
    flex: 1 1 228px;
    min-width: 0;
    border-top: 0;
    padding-top: 0;
  }
  .slope {
    flex: 0 0 112px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 4px;
  }
  .slope-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 6px;
  }
  .slope .unit {
    font-size: 12px;
    color: var(--muted);
  }

  /* kontrollpanel */
  .panel {
    flex: 1 1 300px;
    max-width: 420px;
    min-width: 0;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .auto {
    height: 76px;
    border: 0;
    border-radius: 14px;
    background: var(--text);
    color: #fff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
  }
  .auto:hover {
    background: #000;
  }
  .auto .big {
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 700;
  }
  .auto .small {
    font-size: 13px;
    color: var(--screen-text-2);
  }
  .sect {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border-top: 1px solid var(--line-soft);
    padding-top: 14px;
  }
  .lbl {
    font-size: 13px;
    font-weight: 600;
  }
  select {
    min-height: 44px;
    width: 100%;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    font: inherit;
    color: var(--text);
  }
  .ah {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .hold {
    height: 76px;
    border: 2px solid var(--text);
    border-radius: 14px;
    background: var(--surface);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
  }
  .hold .big {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
  }
  .hold svg {
    fill: currentColor;
  }
  .hold .small {
    font-size: 13px;
    color: var(--muted);
  }
  .hold:hover:not(.on) {
    background: var(--surface-soft);
  }
  .hold.on {
    background: var(--text);
    color: #fff;
  }
  .hold.on .small {
    color: var(--screen-text-2);
  }
  .tools {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 48px;
    padding: 0 8px;
    white-space: nowrap;
    font-size: 14px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    font-weight: 500;
  }
  .tool svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .tool:hover:not(:disabled) {
    border-color: var(--line-thumb);
  }
  .tool.on {
    background: var(--text);
    border-color: var(--text);
    color: #fff;
  }
  .tool:disabled {
    opacity: 0.45;
  }

  @media (max-width: 1099px) {
    /* Kompakt header: ikonene i kildevalget skjules så alt får plass på én linje ved ≈ 990 px. */
    .kilde :global(.ico) {
      display: none;
    }
    .kilde :global(button) {
      padding: 0 14px;
    }
    .main {
      gap: 16px;
    }
    .panel {
      padding: 14px;
      gap: 14px;
    }
    .auto,
    .hold {
      height: 64px;
    }
  }
  @media (max-width: 900px) {
    .panel {
      max-width: none;
    }
  }
  /* Følg felles skjermhøyde kun i delt visning (≈ 880–1100 px), ellers som før. */
  @media (max-width: 880px), (min-width: 1100px) {
    .left {
      max-width: none;
    }
  }

  /* ---------- fyll vinduet (≥ 700 px) ----------
     Skjermen (10 × 8 ruter) får høyden som er igjen i kolonnen etter visningsvalg, meldinger og
     måleverdier, og bredden følger av høyden (begrenset av kolonnebredden). Panelet ved siden av
     har naturlig høyde. */
  @media (min-width: 700px) {
    .main {
      flex: 1 1 auto;
      min-height: 0;
    }
    .left {
      align-self: stretch;
      container-type: inline-size;
    }
    /* Høyden er det som er igjen, men aldri mer enn skjermen trenger ved full kolonnebredde (10:8). */
    .view {
      flex: 1 1 0;
      min-height: var(--screen-min);
      max-height: 80cqw;
      container-type: size;
    }
    .view :global(.screen) {
      width: min(100cqw, 125cqh);
    }
  }
  /* Bredt vindu: kolonnen er omtrent like bred som skjermen (høyden minus fast innhold over/under). */
  @media (min-width: 1100px) {
    .main {
      flex-wrap: nowrap;
    }
    .left {
      flex: 0 1 auto;
      width: calc((100dvh - var(--spor-chrome, 300px)) * 1.25);
      min-width: 520px;
    }
    .panel {
      max-width: 400px;
    }
  }
  @media (min-width: 1100px) and (max-height: 1240px) {
    /* Fast innhold over/under skjermen: luft, header, visningsvalg og én rad måleverdier
       (to rader + merknad i «Begge»). Meldinger gjør skjermen litt smalere enn kolonnen. */
    .left {
      --spor-chrome: 221px;
    }
    .left.two {
      --spor-chrome: 317px;
    }
    .main {
      gap: 20px;
    }
    .panel {
      padding: 12px 14px;
      gap: 10px;
      --knob-size: 52px;
    }
    .panel :global(div.row) {
      padding-top: 8px;
      gap: 2px;
    }
    .chan {
      padding-top: 8px;
      gap: 6px;
    }
    .panel :global(.knob .knob-value) {
      font-size: 20px;
    }
    .auto {
      height: 54px;
      border-radius: 12px;
    }
    .auto .big {
      font-size: 22px;
    }
    .auto .small {
      font-size: 12px;
    }
    .sect {
      padding-top: 8px;
      gap: 6px;
    }
    /* Trigger og inngang: etikett og valg på samme linje. */
    .sect {
      flex-direction: row;
      align-items: center;
    }
    .sect .lbl {
      flex: none;
      min-width: 76px;
    }
    .sect > :global(:not(.lbl)) {
      flex: 1 1 auto;
      min-width: 0;
    }
    .hold {
      height: 54px;
      border-radius: 12px;
    }
    .hold .big {
      font-size: 19px;
    }
    .hold .small {
      font-size: 12px;
    }
    .tool {
      min-height: 44px;
    }
  }
</style>
