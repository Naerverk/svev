// Kilder for svev·spor: mikrofon (getUserMedia) og klang (sampler via koblingen).
// Ingen AudioContext eller getUserMedia før MicSource.start() – trygt å importere i Node.
import { RingBuffer } from '../capture/ring-buffer';
import { FilterChain, type FilterSettings } from './filter';
import type { ScopeSource } from './types';

/** Sekunder lydhistorikk i hver kilde. */
export const RING_SECONDS = 4;
/** klang regnes som aktiv så lenge det har kommet sampler innen denne tiden. */
export const KLANG_ACTIVE_MS = 1000;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Anslår når siste sample ble tatt opp (ms, performance.now-tidslinje) ut fra samplenummer og
 * ankomsttid for blokkene. Tar det tidligste ankomstavviket (minst forsinkelse/jitter) og lar det
 * drive sakte oppover så klokkedrift og endret latens følges.
 */
export class SampleClock {
  private offset = NaN; // ms: ankomsttid − samplenummer/sr
  private sr = 0;

  update(totalWritten: number, sampleRate: number, at: number = now()): void {
    if (!(sampleRate > 0)) return;
    if (sampleRate !== this.sr) {
      this.sr = sampleRate;
      this.offset = NaN;
    }
    const o = at - (totalWritten / sampleRate) * 1000;
    if (Number.isNaN(this.offset) || o < this.offset) this.offset = o;
    else this.offset += (o - this.offset) * 0.01;
  }

  /** Estimert tidspunkt for sample nr. `totalWritten` (dvs. den siste). */
  timeOf(totalWritten: number): number {
    return this.sr > 0 ? this.offset + (totalWritten / this.sr) * 1000 : NaN;
  }

  reset(): void {
    this.offset = NaN;
    this.sr = 0;
  }
}

/**
 * Filter på inngangen til en kilde: samplene filtreres når de kommer inn (før ringbufferen), slik at
 * skjerm, trigger, AUTO, måleverdier og FFT bruker det filtrerte signalet.
 */
class InputFilter {
  readonly chain = new FilterChain();
  private scratch: Float32Array | null = null;

  apply(block: Float32Array, sampleRate: number): Float32Array {
    if (!this.chain.active) {
      this.chain.process(block, sampleRate); // registrerer samplerate (ingen kopi)
      return block;
    }
    const n = block.length;
    if (!this.scratch || this.scratch.length < n) this.scratch = new Float32Array(n);
    return this.chain.process(block, sampleRate, this.scratch);
  }
}

export interface FilterableSource {
  /**
   * Nye filterinnstillinger. Ved reell endring tømmes ringbufferen, slik at det som vises,
   * måles og analyseres aldri blander gammel og ny filtrering (bufferen fylles igjen i løpet av
   * én blokk ≈ 21 ms; HOLD viser en egen frosset kopi og påvirkes ikke). Returnerer true ved endring.
   */
  setFilter(settings: FilterSettings): boolean;
  /** Respons (dB) for kildens filter ved f (bruker kildens samplerate). */
  filterMagnitudeDb(f: number): number;
}

// ── klang ──

export interface KlangSource extends ScopeSource, FilterableSource {
  id: 'klang';
  /** Kalles fra createSporLink(onSamples). */
  push(data: Float32Array, sampleRate: number): void;
  clear(): void;
}

export function createKlangSource(opts: { seconds?: number; now?: () => number } = {}): KlangSource {
  const seconds = opts.seconds ?? RING_SECONDS;
  const clock = opts.now ?? now;
  let ring: RingBuffer | null = null;
  let sr = 0;
  let lastPush = -Infinity;
  const sampleClock = new SampleClock();
  const filter = new InputFilter();

  return {
    id: 'klang',
    get sampleRate() {
      return sr;
    },
    get active() {
      return ring !== null && clock() - lastPush < KLANG_ACTIVE_MS;
    },
    get totalWritten() {
      return ring?.totalWritten ?? 0;
    },
    get latestTime() {
      return ring ? sampleClock.timeOf(ring.totalWritten) : NaN;
    },
    readLatest(out: Float32Array, n?: number): number {
      return ring ? ring.readLatest(out, n) : 0;
    },
    push(data: Float32Array, sampleRate: number): void {
      if (!(sampleRate > 0) || !Number.isFinite(sampleRate)) return;
      if (!ring || sampleRate !== sr) {
        ring = new RingBuffer(Math.ceil(sampleRate * seconds));
        sr = sampleRate;
        sampleClock.reset();
      }
      ring.push(filter.apply(data, sampleRate));
      lastPush = clock();
      sampleClock.update(ring.totalWritten, sr, lastPush);
    },
    clear(): void {
      ring?.clear();
      sampleClock.reset();
      filter.chain.reset();
      lastPush = -Infinity;
    },
    setFilter(settings: FilterSettings): boolean {
      const changed = filter.chain.set(settings);
      if (changed) {
        ring?.clear();
        sampleClock.reset();
      }
      return changed;
    },
    filterMagnitudeDb(f: number): number {
      return filter.chain.magnitudeDb(f, sr);
    },
  };
}

// ── mikrofon ──

export type MicErrorCode = 'insecure' | 'unsupported' | 'denied' | 'notfound' | 'busy' | 'unknown';

export class MicError extends Error {
  constructor(
    readonly code: MicErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'MicError';
  }
}

const MIC_MESSAGES: Record<MicErrorCode, string> = {
  insecure: 'Mikrofonen krever sikker tilkobling (https eller localhost).',
  unsupported: 'Nettleseren støtter ikke mikrofonopptak.',
  denied: 'Tilgang til mikrofonen ble nektet. Tillat mikrofon i nettleserens innstillinger og prøv igjen.',
  notfound: 'Fant ingen mikrofon. Koble til en inngangsenhet og prøv igjen.',
  busy: 'Mikrofonen er opptatt eller utilgjengelig (brukes den av et annet program?).',
  unknown: 'Kunne ikke starte mikrofonen.',
};

/** Oversetter feil fra getUserMedia o.l. til MicError med norsk melding. */
export function toMicError(err: unknown): MicError {
  if (err instanceof MicError) return err;
  const name = (err as { name?: unknown } | null)?.name;
  let code: MicErrorCode = 'unknown';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      code = 'denied';
      break;
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      code = 'notfound';
      break;
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      code = 'busy';
      break;
  }
  return new MicError(code, MIC_MESSAGES[code], err);
}

export interface InputDevice {
  deviceId: string;
  label: string;
}

/** Inngangsenheter. Navn er tomme før tilgang er gitt – da brukes «Mikrofon 1» osv. */
export async function listInputDevices(): Promise<InputDevice[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all
      .filter((d) => d.kind === 'audioinput')
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Mikrofon ${i + 1}` }));
  } catch {
    return [];
  }
}

export interface MicSource extends ScopeSource, FilterableSource {
  id: 'mic';
  readonly running: boolean;
  readonly deviceId: string | null;
  /** Må kalles fra et klikk (lager/gjenopptar AudioContext). Kaster MicError. */
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Bytter inngang; starter på nytt hvis den går. null = systemstandard. */
  setDevice(id: string | null): Promise<void>;
  listInputDevices(): Promise<InputDevice[]>;
  /** Kalles hvis enheten forsvinner mens den går (f.eks. plugget ut). */
  onEnded: ((err: MicError) => void) | null;
}

export function createMicSource(opts: { deviceId?: string | null; seconds?: number } = {}): MicSource {
  const seconds = opts.seconds ?? RING_SECONDS;
  let deviceId: string | null = opts.deviceId ?? null;
  let ctx: AudioContext | null = null;
  let ring: RingBuffer | null = null;
  let stream: MediaStream | null = null;
  let srcNode: MediaStreamAudioSourceNode | null = null;
  let capture: { disconnect(): void } | null = null;
  let running = false;
  let pending: Promise<void> | null = null;
  const sampleClock = new SampleClock();
  const filter = new InputFilter();

  function teardown(): void {
    capture?.disconnect();
    capture = null;
    try {
      srcNode?.disconnect();
    } catch {
      /* ignorer */
    }
    srcNode = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    running = false;
  }

  async function getStream(): Promise<MediaStream> {
    const audio = (id: string | null): MediaTrackConstraints => ({
      ...(id ? { deviceId: { exact: id } } : {}),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    });
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: audio(deviceId) });
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      // valgt enhet finnes ikke lenger → prøv systemstandard
      if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
        deviceId = null;
        return await navigator.mediaDevices.getUserMedia({ audio: audio(null) });
      }
      throw err;
    }
  }

  async function doStart(): Promise<void> {
    if (running) return;
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') {
      throw new MicError('unsupported', MIC_MESSAGES.unsupported);
    }
    if (window.isSecureContext === false) throw new MicError('insecure', MIC_MESSAGES.insecure);
    if (!navigator.mediaDevices?.getUserMedia) throw new MicError('unsupported', MIC_MESSAGES.unsupported);

    // AudioContext lages/gjenopptas synkront i klikket, før første await.
    ctx ??= new AudioContext({ latencyHint: 'interactive' });
    const resumed = ctx.resume().catch(() => undefined);
    try {
      stream = await getStream();
      const { createCapture } = await import('../capture/capture');
      srcNode = ctx.createMediaStreamSource(stream);
      if (!ring || ring.capacity !== Math.ceil(ctx.sampleRate * seconds)) {
        ring = new RingBuffer(Math.ceil(ctx.sampleRate * seconds));
      } else ring.clear();
      sampleClock.reset();
      filter.chain.reset();
      const r = ring;
      capture = await createCapture(ctx, srcNode, (block, sr) => {
        r.push(filter.apply(block, sr));
        sampleClock.update(r.totalWritten, sr);
      });
      for (const t of stream.getAudioTracks()) {
        t.addEventListener('ended', () => {
          if (!running) return;
          teardown();
          source.onEnded?.(new MicError('notfound', 'Mikrofonen ble koblet fra.'));
        });
      }
      await resumed;
      running = true;
    } catch (err) {
      teardown();
      throw toMicError(err);
    }
  }

  const source: MicSource = {
    id: 'mic',
    onEnded: null,
    get sampleRate() {
      return ctx?.sampleRate ?? 0;
    },
    get active() {
      return running;
    },
    get running() {
      return running;
    },
    get deviceId() {
      return deviceId;
    },
    get totalWritten() {
      return ring?.totalWritten ?? 0;
    },
    get latestTime() {
      return ring ? sampleClock.timeOf(ring.totalWritten) : NaN;
    },
    readLatest(out: Float32Array, n?: number): number {
      return ring ? ring.readLatest(out, n) : 0;
    },
    start(): Promise<void> {
      pending ??= doStart().finally(() => (pending = null));
      return pending;
    },
    async stop(): Promise<void> {
      if (pending) await pending.catch(() => undefined);
      teardown();
      if (ctx && ctx.state === 'running') await ctx.suspend().catch(() => undefined);
    },
    async setDevice(id: string | null): Promise<void> {
      if (id === deviceId) return;
      deviceId = id;
      if (running || pending) {
        await source.stop();
        await source.start();
      }
    },
    listInputDevices,
    setFilter(settings: FilterSettings): boolean {
      const changed = filter.chain.set(settings);
      if (changed) {
        ring?.clear();
        sampleClock.reset();
      }
      return changed;
    },
    filterMagnitudeDb(f: number): number {
      return filter.chain.magnitudeDb(f, ctx?.sampleRate ?? 0);
    },
  };
  return source;
}
