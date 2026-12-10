// Web Audio-motor for svev·klang. Ingen AudioContext før start() – trygt å importere i Node.
//
// Fasereferanse: Alle oscillatorer regnes mot ett felles tidspunkt `t0` (ctx-tid, avrundet til hel
// sample). Kanal k har ideelt signal x_k(t) = w_k(f_k·(t − t0) + φ_k/360) · (±nivå).
// OscillatorNode har ingen faseparameter, så hver kilde bruker en PeriodicWave bygd fra
// bølgeformens Fourier-rekke der harmonisk n er rotert n·(ψ + φ), ψ = f·(ts − t0) mod 1 er
// referansefasen i kildens starttidspunkt ts. Da gir en ny kilde startet når som helst samme fase
// som om den hadde gått siden t0.
// - syncPhases() (og automatisk ved start() og forhåndsvalg) lager ny t0 = nå + 30 ms og restarter
//   alle oscillatorer synkront der, med kort utfading/innfading.
// - Bølgeformbytte starter ny kilde faselåst til t0. Frekvensendring glir først på kjørende
//   oscillator (responsivt), og 150 ms etter siste endring krysstones det til en ny faselåst kilde.
// - Faseendring bruker setPeriodicWave på kjørende oscillator.
// - «Naiv» (firkant/sagtann/trekant): kilden er en AudioWorkletNode (naive-osc.worklet.ts) som
//   regner samplene direkte uten båndbegrensning (aliasing). Den starter på samme måte faselåst til
//   t0 (startFrame/t0Frame), frekvensen er en AudioParam og fasen φ sendes som melding. Bytte
//   mellom båndbegrenset og naiv går via samme krysstoning som bølgeformbytte.
// Merk: Ved ulike frekvenser driver faseforholdet mellom kanalene naturlig (det er svevning);
// fasen φ er definert relativt til t0, og «Synk fase» nullstiller referansen.
import { audibleChannels, periodicWaveCoefficients } from './math';
import { isNaiveWaveform } from './naive-wave';
import type { ChannelState, MixerState, Waveform } from './types';

const TIME_CONSTANT = 0.01; // s, for setTargetAtTime
const FADE_TC = 0.006; // s, tidskonstant for ut-/innfading ved kildebytte
const FADE_STOP_S = 0.08; // gammel kilde stoppes etter utfading
const START_LEAD_S = 0.02; // ny kilde startes litt fram i tid (aldri i fortid → eksakt fase)
const SYNC_LEAD_S = 0.03; // syncPhases: felles start på currentTime + 30 ms
const RELOCK_DELAY_MS = 150; // etter siste frekvensendring: faselås kanalen på nytt
const NOISE_SECONDS = 2;
const ANALYSER_FFT = 32768; // kanal- og sum-analysere (rom for 200 ms vindu + trigger-margin)

interface Voice {
  source: AudioNode;
  fade: GainNode; // inn-/utfading ved kildebytte
  waveform: Waveform;
  /** Naiv (AudioWorklet, ikke båndbegrenset) kilde. */
  naive: boolean;
  setFrequency(hz: number, t: number): void;
  /** Ny fase φ (grader). */
  setPhase(deg: number): void;
  /** Stopp på `t`; `onEnded` kalles når kilden er ferdig. */
  stop(t: number, onEnded: () => void): void;
}

interface ChannelNodes {
  voice: Voice | null;
  gain: GainNode; // ±nivå · hørbar
  analyser: AnalyserNode;
  // Siste verdier som er sendt til grafen (for diff)
  frequency: number;
  gainValue: number;
  phase: number;
  relockTimer: ReturnType<typeof setTimeout> | null;
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export class KlangEngine {
  /** Etter limiteren (det som faktisk spilles) – for topp/VU. */
  masterAnalyser: AnalyserNode | null = null;
  /** Summen av kanalene før master/limiter – tidsjustert med kanal-analysatorene. */
  sumAnalyser: AnalyserNode | null = null;
  /** Kalles når AudioContext endrer tilstand, også når nettleseren selv avbryter (Safari «interrupted»). */
  onStateChange: ((running: boolean) => void) | null = null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sumBus: GainNode | null = null;
  private t0: number | null = null; // felles fasereferanse (ctx-tid)
  private limiter: DynamicsCompressorNode | null = null;
  /** Mellom limiter og høyttaler: 0 = «bare til spor». */
  private outGain: GainNode | null = null;
  private lastOut: number | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private channels = new Map<string, ChannelNodes>();
  private lastMaster: number | null = null;
  private pending: MixerState | null = null;
  private peakBuf: Float32Array<ArrayBuffer> | null = null;
  /** AudioWorklet-modulen for naiv oscillator er lastet (ellers brukes båndbegrenset kilde). */
  private naiveReady = false;

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** AudioContext (null før start()). Brukes av koblingen til spor. */
  get audioContext(): AudioContext | null {
    return this.ctx;
  }

  /** Summen av kanalene før master/limiter – samme signal som sumAnalyser viser. */
  get sumNode(): AudioNode | null {
    return this.sumBus;
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  /** Lager (lat) eller gjenopptar AudioContext. Må kalles fra en brukerhandling. */
  async start(): Promise<void> {
    if (!this.ctx) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) throw new Error('Web Audio støttes ikke i denne nettleseren');
      const ctx = new Ctor();
      ctx.onstatechange = () => this.onStateChange?.(this.running);
      this.buildMaster(ctx);
      // Naiv oscillator (AudioWorklet). Feiler lasting, faller «Naiv» tilbake til båndbegrenset.
      try {
        const { loadNaiveOsc } = await import('./naive-osc');
        await loadNaiveOsc(ctx);
        this.naiveReady = true;
      } catch (e) {
        console.warn('Naiv oscillator utilgjengelig – bruker båndbegrenset', e);
      }
      this.ctx = ctx;
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    if (this.pending) this.apply(this.pending);
    this.syncPhases();
  }

  /**
   * Restarter alle oscillatorer synkront på currentTime + 30 ms (ny felles fasereferanse t0),
   * med kort utfading av gamle kilder. Støy restartes ikke (fase gjelder ikke).
   */
  syncPhases(): void {
    const ctx = this.ctx;
    const state = this.pending;
    if (!ctx || !this.sumBus || !state) return;
    const t0 = this.alignTime(ctx, ctx.currentTime + SYNC_LEAD_S);
    this.t0 = t0;
    for (const ch of state.channels) {
      const nodes = this.channels.get(ch.id);
      if (!nodes) continue;
      this.clearRelock(nodes);
      if (ch.waveform === 'noise' && nodes.voice?.waveform === 'noise') continue;
      this.startVoice(ctx, nodes, ch, t0);
    }
  }

  async stop(): Promise<void> {
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend();
  }

  channelAnalyser(id: string): AnalyserNode | null {
    return this.channels.get(id)?.analyser ?? null;
  }

  /** Topp-nivå 0–1 fra master-analysatoren (samme verdi i begge kanaler). */
  readPeak(): { left: number; right: number } {
    const a = this.masterAnalyser;
    if (!a || !this.running) return { left: 0, right: 0 };
    if (!this.peakBuf || this.peakBuf.length !== a.fftSize) this.peakBuf = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(this.peakBuf);
    let peak = 0;
    for (let i = 0; i < this.peakBuf.length; i++) {
      const v = Math.abs(this.peakBuf[i]);
      if (v > peak) peak = v;
    }
    peak = Math.min(1, peak);
    return { left: peak, right: peak };
  }

  /** Idempotent: sender kun endringer mot forrige tilstand til grafen. */
  apply(state: MixerState): void {
    this.pending = state;
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) return;

    const audible = new Set(audibleChannels(state.channels).map((c) => c.id));

    for (const ch of state.channels) {
      let nodes = this.channels.get(ch.id);
      if (!nodes) nodes = this.createChannel(ctx, ch.id);

      // Kilde: bytt ved ny bølgeform (inkl. til/fra støy) eller naiv ↔ båndbegrenset – ny kilde faselåst til t0
      const naive = this.useNaive(ch);
      if (!nodes.voice || nodes.voice.waveform !== ch.waveform || nodes.voice.naive !== naive) {
        this.clearRelock(nodes);
        this.startVoice(ctx, nodes, ch, this.alignTime(ctx, ctx.currentTime + START_LEAD_S));
      } else if (ch.waveform !== 'noise') {
        if (nodes.frequency !== ch.frequency) {
          nodes.voice.setFrequency(ch.frequency, ctx.currentTime);
          nodes.frequency = ch.frequency;
          this.scheduleRelock(nodes, ch.id);
        }
        const phase = ch.phase ?? 0;
        if (nodes.phase !== phase) {
          nodes.voice.setPhase(phase);
          nodes.phase = phase;
        }
      }

      // Invertering: negativ gain (virker også for støy)
      const g = audible.has(ch.id) ? (ch.inverted ? -ch.level : ch.level) : 0;
      if (nodes.gainValue !== g) {
        nodes.gain.gain.setTargetAtTime(g, ctx.currentTime, TIME_CONSTANT);
        nodes.gainValue = g;
      }
    }

    const m = state.master.muted ? 0 : state.master.level;
    const out = state.master.speaker === false ? 0 : 1;
    if (this.outGain && this.lastOut !== out) {
      this.outGain.gain.setTargetAtTime(out, ctx.currentTime, TIME_CONSTANT);
      this.lastOut = out;
    }
    if (this.lastMaster !== m) {
      this.masterGain.gain.setTargetAtTime(m, ctx.currentTime, TIME_CONSTANT);
      this.lastMaster = m;
    }
  }

  // ── intern oppbygging ──

  private buildMaster(ctx: AudioContext): void {
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1;
    this.limiter.ratio.value = 20;
    this.limiter.knee.value = 0;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.1;
    this.masterAnalyser = ctx.createAnalyser();
    this.masterAnalyser.fftSize = 8192;
    // Kanal-gains → sumBus → sumAnalyser → master. Kanal-analysatorene ligger på samme punkt
    // (rett etter kanal-gain, før master/limiter), så sum og kanaler er tidsjustert.
    this.sumBus = ctx.createGain();
    this.sumBus.gain.value = 1;
    this.sumAnalyser = ctx.createAnalyser();
    this.sumAnalyser.fftSize = ANALYSER_FFT;

    this.sumBus.connect(this.sumAnalyser);
    this.sumAnalyser.connect(this.masterGain);
    this.masterGain.connect(this.limiter);
    this.outGain = ctx.createGain();
    this.outGain.gain.value = 0;
    this.limiter.connect(this.outGain);
    this.outGain.connect(ctx.destination);
    this.limiter.connect(this.masterAnalyser);
  }

  private createChannel(ctx: AudioContext, id: string): ChannelNodes {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = ANALYSER_FFT;
    gain.connect(analyser);
    analyser.connect(this.sumBus!);
    const nodes: ChannelNodes = {
      voice: null,
      gain,
      analyser,
      frequency: NaN,
      gainValue: 0,
      phase: NaN,
      relockTimer: null,
    };
    this.channels.set(id, nodes);
    return nodes;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer) {
      const len = Math.floor(ctx.sampleRate * NOISE_SECONDS);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    return this.noiseBuffer;
  }

  /** Tidspunkt avrundet opp til hel sample, slik at f·(t − t0) er eksakt for kildestart. */
  private alignTime(ctx: AudioContext, t: number): number {
    return Math.ceil(t * ctx.sampleRate) / ctx.sampleRate;
  }

  private makeWave(ctx: AudioContext, waveform: Waveform, phaseCycles: number): PeriodicWave {
    const { real, imag } = periodicWaveCoefficients(waveform, phaseCycles);
    return ctx.createPeriodicWave(real, imag, { disableNormalization: true });
  }

  /** Naiv kilde brukes for firkant/sagtann/trekant med «Naiv» på, når worklet-modulen er lastet. */
  private useNaive(ch: ChannelState): boolean {
    return this.naiveReady && !!ch.naive && isNaiveWaveform(ch.waveform);
  }

  private clearRelock(nodes: ChannelNodes): void {
    if (nodes.relockTimer !== null) clearTimeout(nodes.relockTimer);
    nodes.relockTimer = null;
  }

  /** Etter en frekvensendring: krysstone til ny kilde som er faselåst til t0 (debounced). */
  private scheduleRelock(nodes: ChannelNodes, id: string): void {
    this.clearRelock(nodes);
    nodes.relockTimer = setTimeout(() => {
      nodes.relockTimer = null;
      const ctx = this.ctx;
      const ch = this.pending?.channels.find((c) => c.id === id);
      if (!ctx || !ch || ch.waveform === 'noise') return;
      this.startVoice(ctx, nodes, ch, this.alignTime(ctx, ctx.currentTime + START_LEAD_S));
    }, RELOCK_DELAY_MS);
  }

  /**
   * Fader gammel kilde ut fra nå og starter ny kilde på `ts` (fade inn derfra).
   * Oscillatorer får PeriodicWave rotert til referansefasen f·(ts − t0) + φ; naive kilder får
   * startFrame/t0Frame og regner samme referansefase selv.
   */
  private startVoice(ctx: AudioContext, nodes: ChannelNodes, ch: ChannelState, ts: number): void {
    const now = ctx.currentTime;
    const old = nodes.voice;
    if (old) {
      old.fade.gain.cancelScheduledValues(now);
      old.fade.gain.setTargetAtTime(0, now, FADE_TC);
      old.stop(Math.max(ts, now) + FADE_STOP_S, () => {
        old.source.disconnect();
        old.fade.disconnect();
      });
    }

    if (this.t0 === null) this.t0 = ts;
    const waveform = ch.waveform;
    const frequency = ch.frequency;
    const phase = ch.phase ?? 0;
    const naive = this.useNaive(ch);
    const fade = ctx.createGain();
    fade.gain.value = 0;
    fade.gain.setValueAtTime(0, ts);
    fade.gain.setTargetAtTime(1, ts, FADE_TC);

    let voice: Voice;
    if (waveform === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      src.loop = true;
      voice = this.scheduledVoice(src, fade, waveform, () => {}, () => {});
      src.start(ts);
    } else if (naive && isNaiveWaveform(waveform)) {
      const sr = ctx.sampleRate;
      const startFrame = Math.round(ts * sr);
      const node = new AudioWorkletNode(ctx, 'svev-naive-osc', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        parameterData: { frequency },
        processorOptions: { waveform, startFrame, t0Frame: Math.round(this.t0 * sr), shift: phase / 360 },
      });
      const freqParam = node.parameters.get('frequency')!;
      voice = {
        source: node,
        fade,
        waveform,
        naive: true,
        setFrequency: (hz, t) => freqParam.setTargetAtTime(hz, t, TIME_CONSTANT),
        setPhase: (deg) => node.port.postMessage({ type: 'shift', value: deg / 360 }),
        stop: (t, onEnded) => {
          node.port.onmessage = (e: MessageEvent<{ type: string }>) => {
            if (e.data?.type !== 'ended') return;
            node.port.onmessage = null;
            onEnded();
          };
          node.port.postMessage({ type: 'stop', frame: Math.round(t * sr) });
        },
      };
    } else {
      const ref = frequency * (ts - this.t0);
      const offset = ref - Math.floor(ref);
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(this.makeWave(ctx, waveform, offset + phase / 360));
      osc.frequency.value = frequency;
      voice = this.scheduledVoice(
        osc,
        fade,
        waveform,
        (hz, t) => osc.frequency.setTargetAtTime(hz, t, TIME_CONSTANT),
        (deg) => osc.setPeriodicWave(this.makeWave(ctx, waveform, offset + deg / 360)),
      );
      osc.start(ts);
    }

    voice.source.connect(fade);
    fade.connect(nodes.gain);
    nodes.voice = voice;
    nodes.frequency = frequency;
    nodes.phase = phase;
  }

  /** Voice for OscillatorNode/AudioBufferSourceNode (innebygd start/stop/onended). */
  private scheduledVoice(
    source: OscillatorNode | AudioBufferSourceNode,
    fade: GainNode,
    waveform: Waveform,
    setFrequency: Voice['setFrequency'],
    setPhase: Voice['setPhase'],
  ): Voice {
    return {
      source,
      fade,
      waveform,
      naive: false,
      setFrequency,
      setPhase,
      stop: (t, onEnded) => {
        try {
          source.stop(t);
        } catch {
          /* allerede stoppet */
        }
        source.onended = onEnded;
      },
    };
  }
}
