<script lang="ts">
  import { mixer } from '../../lib/state/mixer.svelte';
  import { audibleChannels, beatInfo, formatDb, formatHzUnit, renderWave } from '../../lib/audio/math';
  import { findTrigger } from '../../lib/ui/ScopeCanvas.svelte';
  import type { ChannelState } from '../../lib/audio/types';
  import AppHeader from '../../lib/ui/AppHeader.svelte';
  import StatusPill from '../../lib/ui/StatusPill.svelte';
  import LiveDisplay, { type LegendItem } from '../../lib/ui/LiveDisplay.svelte';
  import ChannelStrip from '../../lib/ui/ChannelStrip.svelte';
  import MasterStrip from '../../lib/ui/MasterStrip.svelte';
  import PresetBar from '../../lib/ui/PresetBar.svelte';
  import VoicingBar from '../../lib/ui/VoicingBar.svelte';
  import { activeVoicing, currentVoicing, voicingTitle } from '../../lib/state/mixer-core';
  import type { ScopeFrame, ScopeTrace } from '../../lib/ui/ScopeCanvas.svelte';
  import { autoWindowMs, loadView, saveView, type ViewSettings } from '../../lib/ui/view';
  import { onDestroy } from 'svelte';
  import { createKlangLink } from '../../lib/link/klang-link';
  import { SPOR_URL } from '../../lib/link/config';

  const PHOSPHOR = '#4BE39B';
  const SUM = 4; // indeks for sumsporet i rammen
  const LIMITER_GAIN = Math.pow(10, -1 / 20);

  const st = mixer.state;
  const engine = mixer.engine;

  let busy = $state(false);
  let error = $state<string | null>(null);
  let peak = $state(0);
  // Topp-teksten viser høyeste topp de siste ~1,5 s (6 målinger à 250 ms). Uten holdetid hoppet den
  // flere dB opp og ned når to nære toner svever (f.eks. 440 + 443 Hz gir 3 topper i sekundet).
  const PEAK_HOLD = 6;
  let peakHist: number[] = [];
  function onPeak(p: number) {
    peakHist.push(p);
    if (peakHist.length > PEAK_HOLD) peakHist.shift();
    const held = Math.max(...peakHist);
    if (held !== peak) peak = held;
  }

  // Kanalspor som er skjult i hovedskjermen (klikk på forklaringen). Kun visning, lagres ikke.
  let hiddenTraces = $state([false, false, false, false]);

  // Visningsinnstillinger for hovedvinduet (lagres lokalt, uavhengig av mikser-tilstanden)
  const view = $state<ViewSettings>(loadView());
  $effect(() => saveView({ windowMs: view.windowMs, yZoom: view.yZoom }));
  const WINDOW_S = $derived(view.windowMs / 1000);

  const running = $derived(st.running);

  // Kanaler som faktisk høres (solo/mute-regel og nivå > 0)
  const audible = $derived.by(() => {
    const ids = new Set(audibleChannels(st.channels).filter((c) => c.level > 0).map((c) => c.id));
    return st.channels.map((c) => ids.has(c.id));
  });
  const totalLevel = $derived(st.channels.reduce((s, c, i) => s + (audible[i] ? c.level : 0), 0));
  const masterOn = $derived(!st.master.muted && st.master.level > 0);
  // Én felles skala for alle spor i hovedvinduet (live og forhåndsvisning): sum = Σ kanaler visuelt.
  const scaleK = $derived((0.85 / Math.max(1, totalLevel)) * view.yZoom);

  const beat = $derived(beatInfo(st.channels));
  const voicing = $derived(currentVoicing(st));
  const activeVoice = $derived(activeVoicing(st));
  const selectionText = $derived(voicingTitle(st));
  const legend: LegendItem[] = $derived(
    st.channels.map((c, i) => {
      const isNoise = c.waveform === 'noise';
      let text = `${c.name} ${isNoise ? 'støy' : formatHzUnit(c.frequency)}`;
      if (!isNoise && c.phase) text += ` · ${c.phase}°`;
      if (c.inverted) text += ' · Ø';
      if (c.naive && (c.waveform === 'square' || c.waveform === 'sawtooth' || c.waveform === 'triangle')) text += ' · naiv';
      return { color: c.color, text, active: audible[i], hidden: hiddenTraces[i] };
    }),
  );

  function autoView() {
    const freqs = st.channels.filter((c, i) => audible[i] && c.waveform !== 'noise').map((c) => c.frequency);
    view.windowMs = autoWindowMs(freqs);
    view.yZoom = 1;
  }

  // ---------- live-data ----------
  // Alle analysatorer leses i ett øyeblikksbilde per animasjonsbilde (deles av hovedvindu og minisoper).
  // Sum leses før og etter kanalene; ulikt resultat betyr at lydtråden skrev imellom → les på nytt.
  const bufs = new Map<AnalyserNode, Float32Array<ArrayBuffer>>();
  function read(a: AnalyserNode | null): Float32Array<ArrayBuffer> | null {
    if (!a) return null;
    let b = bufs.get(a);
    if (!b || b.length !== a.fftSize) {
      b = new Float32Array(a.fftSize);
      bufs.set(a, b);
    }
    a.getFloatTimeDomainData(b);
    return b;
  }
  let check: Float32Array<ArrayBuffer> | null = null;
  const snap: (Float32Array | null)[] = [null, null, null, null, null];
  let snapStamp = -1;
  function snapshot(): ReadonlyArray<Float32Array | null> {
    const stamp = Number(document.timeline?.currentTime ?? performance.now());
    if (stamp === snapStamp) return snap;
    snapStamp = stamp;
    const sa = engine.sumAnalyser;
    for (let attempt = 0; attempt < 3; attempt++) {
      const sum = read(sa);
      for (let i = 0; i < 4; i++) snap[i] = read(engine.channelAnalyser(st.channels[i].id));
      snap[SUM] = sum;
      if (!sa || !sum) break;
      if (!check || check.length !== sa.fftSize) check = new Float32Array(sa.fftSize);
      sa.getFloatTimeDomainData(check);
      const n = sum.length;
      let same = true;
      for (let j = n - 4; j < n; j++) if (check[j] !== sum[j]) same = false;
      if (same) break;
    }
    return snap;
  }

  const fftSize = $derived(running ? (engine.sumAnalyser?.fftSize ?? 2048) : 2048);
  const sampleRate = $derived(running ? engine.sampleRate : 48000);
  // Trigger trenger slingringsmonn: vis høyst ~60 % av bufferen.
  const liveWindow = $derived(Math.max(64, Math.min(Math.round(WINDOW_S * sampleRate), Math.floor(fftSize * 0.6))));
  const windowMs = $derived(running ? Math.round((liveWindow / sampleRate) * 1000) : view.windowMs);

  // Hovedrammen: [sum, K1..K4] – summen tegnes først (under), kanalene oppå.
  // Trigg på summen; er den stille (f.eks. utslukking), på første hørbare kanal. Felles startindeks for alle spor.
  // Trigger: «Auto» låser på laveste hørbare tone, så den står i ro (og hele summen når de andre
  // er overtoner av den). «Sum» låser på summen, som bare står stille når tonene har felles periode.
  let trigMode = $state('auto');
  let hold = $state(true);
  const speakerOn = $derived(st.master.speaker !== false);
  // «Beregnet»: kurvene regnes ut fra innstillingene, alle kanaler starter ved t = 0 (med sin fase)
  // og legges oppå hverandre – alltid stille. «Målt»: det som faktisk kommer ut av lydmotoren.
  let displayMode = $state<'beregnet' | 'maalt'>('beregnet');
  const measured = $derived(running && displayMode === 'maalt');
  const lowestIdx = $derived.by(() => {
    let best = -1;
    st.channels.forEach((c, i) => {
      if (audible[i] && c.waveform !== 'noise' && (best < 0 || c.frequency < st.channels[best].frequency)) best = i;
    });
    return best;
  });
  const triggerOrder = $derived.by(() => {
    const chans = audible.flatMap((a, i) => (a ? [i + 1] : []));
    const first =
      trigMode === 'sum' ? 0 : trigMode === 'auto' ? (lowestIdx >= 0 ? lowestIdx + 1 : 0) : st.channels.findIndex((c) => c.id === trigMode) + 1;
    return [first, ...[0, ...chans].filter((k) => k !== first)];
  });
  const trigOptions = $derived([
    { value: 'auto', label: 'Auto' },
    { value: 'sum', label: 'Sum' },
    ...st.channels.filter((_, i) => audible[i]).map((c) => ({ value: c.id, label: c.name })),
  ]);
  // Auto-hold (standard på): skjermen viser alltid et rent, fryst bilde. Endres en parameter – også
  // mens man drar – tas et nytt bilde ca. 10 ganger i sekundet, og et siste når lyden har satt seg.
  const REFRESH_MS = 100;
  const SETTLE_MS = 350;
  let holdTick = $state(0);
  let lastParams = '';
  let throttle: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const paramKey = $derived(JSON.stringify([st.channels, st.master, view.windowMs, view.yZoom, hiddenTraces]));
  $effect(() => {
    const key = paramKey;
    const changed = lastParams !== '' && key !== lastParams;
    lastParams = key;
    if (!changed || !hold) return;
    throttle ??= setTimeout(() => {
      throttle = undefined;
      holdTick++;
    }, REFRESH_MS);
    clearTimeout(settle);
    settle = setTimeout(() => holdTick++, SETTLE_MS);
  });
  onDestroy(() => {
    clearTimeout(throttle);
    clearTimeout(settle);
  });

  const liveFrame: (Float32Array | null)[] = [null, null, null, null, null];
  function liveSource(): ScopeFrame {
    const s = snapshot();
    liveFrame[0] = s[SUM];
    for (let i = 0; i < 4; i++) liveFrame[i + 1] = audible[i] ? s[i] : null;
    return liveFrame;
  }

  // ---------- forhåndsvisning (statisk, beregnet med renderWave; samme skala som live) ----------
  const preview = $derived.by(() => {
    const chans = st.channels;
    const maxF = Math.max(20, ...chans.map((c) => (c.waveform === 'noise' ? 0 : c.frequency)));
    const n = Math.min(16384, Math.max(1200, Math.ceil(maxF * WINDOW_S * 16)));
    const sum = new Float32Array(n + 1);
    const series = chans.map((c, i) => {
      if (!audible[i]) return null;
      const s = renderWave(c.waveform, c.frequency * WINDOW_S, n, c.phase, c.inverted);
      for (let j = 0; j <= n; j++) {
        s[j] *= c.level; // som kanal-analysatoren: etter kanal-gain
        sum[j] += s[j];
      }
      return s;
    });
    const frame: ScopeFrame = [sum, ...series];
    return frame;
  });
  const previewSource = $derived(() => preview);

  // ---------- spor ----------
  // Summen tegnes først (tykk fosfor), kanalene tynt oppå med alpha slik at begge synes når de overlapper.
  const traces: ScopeTrace[] = $derived([
    { color: PHOSPHOR, width: 4, alpha: 0.85, scale: scaleK },
    ...st.channels.map((c, i) => ({ color: c.color, width: 1.4, alpha: 0.9, scale: scaleK, hidden: hiddenTraces[i] })),
  ]);

  // ---------- minisoper ----------
  // Hvert minisop trigges på SIN EGEN kanal (stigende nullgjennomgang med hysterese), så kurven står
  // stille uansett hva de andre kanalene gjør. Faseforholdet mellom kanalene vises i hovedskjermen.
  const MINI_N = 160; // sampler for 3 perioder i forhåndsvisningen
  function miniPreviewFor(c: ChannelState): Float32Array {
    if (c.waveform === 'noise') return renderWave(c.waveform, 3, MINI_N, c.phase, c.inverted);
    // Regn ut litt mer enn 3 perioder og klipp fra første trigger – samme utsnitt som live.
    const extra = Math.round(MINI_N * 1.5);
    const long = renderWave(c.waveform, 3 * (1 + extra / MINI_N), MINI_N + extra, c.phase, c.inverted);
    const t = findTrigger(long, MINI_N + 1);
    const s = Math.ceil(t);
    return t < 0 ? long.slice(0, MINI_N + 1) : long.slice(s, s + MINI_N + 1);
  }
  const miniPreview = $derived(st.channels.map(miniPreviewFor));
  function miniSourceFor(i: number): () => ScopeFrame {
    if (running && audible[i]) {
      const frame: (Float32Array | null)[] = [null];
      return () => {
        frame[0] = snapshot()[i];
        return frame;
      };
    }
    const data = miniPreview[i];
    return () => [data];
  }
  function miniWindowFor(c: ChannelState): number {
    const want = c.waveform === 'noise' ? 0.01 * sampleRate : (3 * sampleRate) / c.frequency;
    return Math.max(16, Math.min(Math.round(want), Math.floor(fftSize * 0.6)));
  }

  // ---------- tekster ----------
  const peakText = $derived(
    running
      ? `Topp ${formatDb(peak)}FS · Limiter −1 dBFS · ${peak >= LIMITER_GAIN * 0.98 ? 'limiter griper inn' : 'ingen klipping'}`
      : 'Topp — · Limiter −1 dBFS',
  );

  // Brikker: lyd (LIVE / Lyd av) og advarsel (Master dempet). Feil vises i meldingslinjen under skjermen.
  const soundPill = $derived(
    running ? { tone: 'live' as const, text: 'LIVE', label: 'Lyd på (LIVE)' } : { tone: 'off' as const, text: 'Lyd av', label: undefined },
  );

  // Kobling til spor (eget vindu, kan være annet domene). Sender sum-signalet når koblet og lyden går.
  const link = createKlangLink();
  const linkStatus = link.status;
  let attachedCtx: AudioContext | null = null;

  async function attachLink() {
    const ctx = engine.audioContext;
    const node = engine.sumNode;
    if (!ctx || !node || ctx === attachedCtx) return;
    attachedCtx = ctx;
    try {
      await link.attach(ctx, node);
    } catch (e) {
      attachedCtx = null;
      console.error('Kunne ikke koble opptak til spor', e);
    }
  }

  $effect(() => {
    const label = legend
      .filter((l) => l.active)
      .map((l) => l.text)
      .join(' + ');
    link.setInfo({ running, label });
  });

  onDestroy(() => link.dispose());

  async function start() {
    if (busy) return;
    busy = true;
    error = null;
    try {
      await mixer.start();
      await attachLink();
    } catch (e) {
      error = e instanceof Error && /støttes ikke/.test(e.message) ? 'Web Audio mangler' : 'Kunne ikke starte lyd';
      console.error(e);
    } finally {
      busy = false;
    }
  }

  async function stop() {
    if (busy) return;
    busy = true;
    try {
      await mixer.stop();
    } finally {
      busy = false;
      peak = 0;
      peakHist = [];
    }
  }
</script>

<div class="app-page">
  <div class="app-wrap">
    <AppHeader app="klang" hrefs={{ spor: SPOR_URL }} link={$linkStatus} onopen={() => link.openSpor()}>
      {#snippet status()}
        <StatusPill tone={soundPill.tone} text={soundPill.text} label={soundPill.label} />
        {#if running && !speakerOn}
          <StatusPill tone="warn" text="Bare til spor" label="Høyttaleren er av – signalet sendes bare til spor" />
        {:else if running && !masterOn}
          <StatusPill tone="warn" text="Master dempet" />
        {/if}
      {/snippet}
      {#snippet actions()}
        <button type="button" class="hbtn" class:on={running} disabled={busy} aria-pressed={running} onclick={start}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            {#if running}
              <rect x="2" y="7" width="2.5" height="2" rx="1" />
              <rect x="6.75" y="4" width="2.5" height="8" rx="1" />
              <rect x="11.5" y="2" width="2.5" height="12" rx="1" />
            {:else}
              <path d="M4 2 L14 8 L4 14 Z" />
            {/if}
          </svg>
          {running ? 'Lyd på' : 'Start lyd'}
        </button>
        <button
          type="button"
          class="hbtn-sq spk"
          class:off={!speakerOn}
          aria-pressed={speakerOn}
          aria-label={speakerOn ? 'Høyttaler på – klikk for bare å sende til spor' : 'Bare til spor – klikk for å slå på høyttaleren'}
          title={speakerOn ? 'Høyttaler på. Klikk: ingen lyd ut, bare send til spor.' : 'Bare til spor. Klikk: lyd ut i høyttaleren igjen.'}
          onclick={() => mixer.toggleSpeaker()}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M4 9h4l5-4v14l-5-4H4z" />
            {#if speakerOn}
              <path class="wave" d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
            {:else}
              <path class="wave" d="M17 9l5 6M22 9l-5 6" />
            {/if}
          </svg>
        </button>
        <button type="button" class="hbtn-sq" aria-label="Stopp lyd" title="Stopp lyd" disabled={!running || busy} onclick={stop}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="1.5" /></svg>
        </button>
      {/snippet}
    </AppHeader>

    <LiveDisplay
      {legend}
      beatText={beat.text}
      {selectionText}
      live={measured}
      {traces}
      source={measured ? liveSource : previewSource}
      window={liveWindow}
      trigger={triggerOrder}
      windowMs={measured ? windowMs : view.windowMs}
      modeLabel={measured ? 'MÅLT' : running ? 'BEREGNET' : 'FORHÅNDSVISNING'}
      mode={displayMode}
      onmode={(m) => (displayMode = m)}
      {peakText}
      phosphor={PHOSPHOR}
      viewMs={view.windowMs}
      yZoom={view.yZoom}
      onviewms={(ms) => (view.windowMs = ms)}
      onyzoom={(z) => (view.yZoom = z)}
      onauto={autoView}
      onsync={() => mixer.syncPhases()}
      ontoggletrace={(i) => (hiddenTraces[i] = !hiddenTraces[i])}
      trigValue={trigOptions.some((o) => o.value === trigMode) ? trigMode : 'auto'}
      {trigOptions}
      ontrig={measured ? (v) => (trigMode = v) : undefined}
      {hold}
      refresh={holdTick}
      onhold={measured ? () => (hold = !hold) : undefined}
    />

    <div class="app-notes">
      {#if error}
        <p class="err" role="alert">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"
            ><circle cx="8" cy="8" r="7" /><path d="M8 4.5v4.5M8 11.2v.3" /></svg
          >{error}
        </p>
      {/if}
    </div>

    <section class="mixer" aria-label="Mikser">
      {#each st.channels as c, i (c.id)}
        <ChannelStrip
          channel={c}
          audible={audible[i]}
          live={running && audible[i]}
          miniSource={miniSourceFor(i)}
          miniWindow={miniWindowFor(c)}
          miniScale={running && audible[i] ? Math.min(100, 0.7 / Math.max(c.level, 0.001)) : 0.7}
          onwaveform={(w) => mixer.setWaveform(c.id, w)}
          onfrequency={(hz) => mixer.setFrequency(c.id, hz)}
          onnudge={(d) => mixer.nudge(c.id, d)}
          onoctave={(d) => mixer.octave(c.id, d)}
          onlevel={(g) => mixer.setLevel(c.id, g)}
          ontogglemute={() => mixer.toggleMute(c.id)}
          ontogglesolo={() => mixer.toggleSolo(c.id)}
          onphase={(deg) => mixer.setPhase(c.id, deg)}
          ontoggleinvert={() => mixer.toggleInvert(c.id)}
          ontogglenaive={() => mixer.toggleNaive(c.id)}
        />
      {/each}
      <MasterStrip
        level={st.master.level}
        muted={st.master.muted}
        live={running}
        readPeak={() => engine.readPeak()}
        onpeak={onPeak}
        onlevel={(g) => mixer.setMasterLevel(g)}
        ontogglemute={() => mixer.toggleMasterMute()}
      />
    </section>

    <PresetBar
      presets={mixer.presets}
      activeId={st.presetId}
      onapply={(id) => mixer.applyPreset(id)}
      onreset={() => mixer.reset()}
    >
      <VoicingBar
        {voicing}
        active={activeVoice}
        noteNames={mixer.noteNames}
        octaves={mixer.octaves}
        chordTypes={mixer.chordTypes}
        instruments={mixer.instruments}
        onchord={(id) => mixer.applyVoicing({ kind: 'akkord', id })}
        oninstrument={(id) => mixer.applyVoicing({ kind: 'instrument', id })}
        onroot={(change) => mixer.setVoicingRoot(change)}
      />
    </PresetBar>
  </div>
</div>

<style>
  .spk .wave {
    fill: none;
    stroke: var(--text);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .spk.off {
    background: var(--warn-soft, #fdecc8);
    border-color: var(--warn, #d97706);
  }
  .mixer {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
  }
  /* Bredt vindu: fire kanaler + master på én rad. */
  @media (min-width: 1100px) {
    .mixer {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }
  @media (min-width: 1100px) and (max-height: 1240px) {
    .mixer {
      gap: 12px;
    }
  }
  /* Kompakt (delt skjerm ≈ 990 px): alle fire kanaler + master på én rad. */
  @media (min-width: 700px) and (max-width: 1099px) {
    .mixer {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 8px;
    }
  }
</style>
