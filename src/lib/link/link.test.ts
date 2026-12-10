import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import type { Capture } from '../capture/capture';
import { createEndpoint, type LinkEnv, type MessageEventLike, type PeerWindow } from './endpoint';
import { createKlangLink } from './klang-link';
import { createSporLink } from './spor-link';
import { isLinkMsg, msg } from './protocol';

// --- Falske vinduer --------------------------------------------------------------------------

type Listener = (e: MessageEventLike) => void;

class FakeWin {
  listeners = { message: new Set<Listener>(), pagehide: new Set<() => void>() };
  closed = false;
  opener: PeerWindow | null = null;
  /** Hva open() returnerer (settes av testen). */
  openTarget: FakeWin | null = null;
  openCalls: Array<[string, string]> = [];
  received: unknown[] = [];
  private proxies = new Map<FakeWin, PeerWindow>();

  constructor(readonly origin: string) {}

  /** `this` sin referanse til `target` (stabil identitet, som WindowProxy). */
  ref(target: FakeWin): PeerWindow {
    let p = this.proxies.get(target);
    if (!p) {
      const viewer = this;
      p = {
        get closed() {
          return target.closed;
        },
        postMessage(m: unknown, targetOrigin: string, transfer?: Transferable[]) {
          if (targetOrigin === '*') throw new Error('targetOrigin * brukt');
          if (targetOrigin !== target.origin) return; // nettleseren dropper meldingen
          // Strukturert kloning er ikke nødvendig her; simuler transfer ved å «nøytre» bufferen.
          const data = transfer && transfer.length ? structuredClone(m, { transfer }) : structuredClone(m);
          setTimeout(() => target.deliver({ data, origin: viewer.origin, source: target.ref(viewer) }), 0);
        },
      };
      this.proxies.set(target, p);
    }
    return p;
  }

  deliver(e: MessageEventLike) {
    if (this.closed) return;
    this.received.push(e.data);
    for (const l of this.listeners.message) l(e);
  }

  env(): LinkEnv {
    return {
      origin: this.origin,
      opener: this.opener,
      open: (url, name) => {
        this.openCalls.push([url, name]);
        return this.openTarget ? this.ref(this.openTarget) : null;
      },
      addEventListener: ((t: 'message' | 'pagehide', fn: Listener & (() => void)) => {
        this.listeners[t].add(fn);
      }) as LinkEnv['addEventListener'],
      removeEventListener: ((t: 'message' | 'pagehide', fn: Listener & (() => void)) => {
        this.listeners[t].delete(fn);
      }) as LinkEnv['removeEventListener'],
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (id) => clearInterval(id as ReturnType<typeof setInterval>),
      now: () => Date.now(),
    };
  }
}

const KO = 'https://svev-klang.pages.dev';
const SO = 'https://svev-spor.pages.dev';
const allowed = [KO, SO];

function fakeCapture() {
  let onBlock: ((s: Float32Array<ArrayBuffer>, sr: number) => void) | null = null;
  let disconnected = 0;
  const capture = vi.fn(async (_ctx: AudioContext, _src: AudioNode, cb: typeof onBlock) => {
    onBlock = cb;
    return { node: {} as AudioWorkletNode, disconnect: () => disconnected++ } satisfies Capture;
  });
  return {
    capture,
    emit: (n = 1024, sr = 48000) => onBlock?.(new Float32Array(n).fill(0.5) as Float32Array<ArrayBuffer>, sr),
    get disconnected() {
      return disconnected;
    },
  };
}

const ctxRunning = { state: 'running' } as AudioContext;

function pair(opts: { klangOrigin?: string } = {}) {
  const klangWin = new FakeWin(opts.klangOrigin ?? KO);
  const sporWin = new FakeWin(SO);
  return { klangWin, sporWin };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const flush = () => vi.advanceTimersByTimeAsync(1);

// --- protokoll ------------------------------------------------------------------------------

describe('isLinkMsg', () => {
  it('godtar gyldige meldinger', () => {
    expect(isLinkMsg(msg.hello('klang'))).toBe(true);
    expect(isLinkMsg(msg.ping())).toBe(true);
    expect(isLinkMsg(msg.samples(0, 48000, new Float32Array(1024)))).toBe(true);
    expect(isLinkMsg(msg.info({ running: true, label: 'K1' }))).toBe(true);
  });
  it('avviser ukjent/ugyldig struktur', () => {
    expect(isLinkMsg(null)).toBe(false);
    expect(isLinkMsg({ type: 'ping' })).toBe(false); // mangler svev: 1
    expect(isLinkMsg({ svev: 2, type: 'ping' })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'hello', role: 'x', version: 1 })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'hello', role: 'klang', version: 2 })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'samples', seq: 0, sampleRate: 48000, data: [0, 1] })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'samples', seq: 0, sampleRate: NaN, data: new Float32Array(4) })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'samples', seq: -1, sampleRate: 48000, data: new Float32Array(4) })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'samples', seq: 0, sampleRate: 48000, data: new Float32Array(16385) })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'info', running: 'ja', label: '' })).toBe(false);
    expect(isLinkMsg({ svev: 1, type: 'evil' })).toBe(false);
  });
});

// --- håndtrykk og flyt ------------------------------------------------------------------------

describe('kobling klang ↔ spor', () => {
  it('klang åpner spor: spor sier hei via opener, begge blir koblet, samples flyter', async () => {
    const { klangWin, sporWin } = pair();
    klangWin.openTarget = sporWin;
    const cap = fakeCapture();
    const klang = createKlangLink({ env: klangWin.env(), capture: cap.capture, allowed, peerUrl: SO + '/' });
    expect(get(klang.status)).toBe('frakoblet');

    klang.openSpor();
    expect(klangWin.openCalls).toEqual([[SO + '/', 'svev-spor']]);
    expect(get(klang.status)).toBe('kobler');

    // spor «laster» og ser opener
    sporWin.opener = sporWin.ref(klangWin);
    const got: Array<[number, number]> = [];
    const spor = createSporLink((d, sr) => got.push([d.length, sr]), { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    expect(get(spor.status)).toBe('kobler');
    await flush();
    await flush();
    expect(get(klang.status)).toBe('koblet');
    expect(get(spor.status)).toBe('koblet');

    klang.setInfo({ running: true, label: 'K1 440 Hz' });
    await klang.attach(ctxRunning, {} as AudioNode);
    cap.emit();
    cap.emit();
    await flush();
    expect(got).toEqual([
      [1024, 48000],
      [1024, 48000],
    ]);
    expect(get(spor.info)).toEqual({ running: true, label: 'K1 440 Hz' });
    expect(spor.stats()).toEqual({ blocks: 2, dropped: 0, sampleRate: 48000 });

    klang.dispose();
    spor.dispose();
  });

  it('spor åpner klang: klang sier hei via opener', async () => {
    const { klangWin, sporWin } = pair();
    sporWin.openTarget = klangWin;
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    spor.openKlang();
    expect(sporWin.openCalls[0][1]).toBe('svev-klang');
    klangWin.opener = klangWin.ref(sporWin);
    const klang = createKlangLink({ env: klangWin.env(), capture: fakeCapture().capture, allowed, peerUrl: SO + '/' });
    await flush();
    await flush();
    expect(get(spor.status)).toBe('koblet');
    expect(get(klang.status)).toBe('koblet');
    klang.dispose();
    spor.dispose();
  });

  it('nytt vindu som ikke har lastet ennå: hello sendes på nytt hvert sekund', async () => {
    const { klangWin, sporWin } = pair();
    klangWin.openTarget = sporWin;
    const klang = createKlangLink({ env: klangWin.env(), capture: fakeCapture().capture, allowed, peerUrl: SO + '/' });
    klang.openSpor();
    await vi.advanceTimersByTimeAsync(2500); // spor laster sakte, ingen lytter ennå
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' }); // uten opener
    expect(get(spor.status)).toBe('frakoblet');
    await vi.advanceTimersByTimeAsync(1000);
    expect(get(klang.status)).toBe('koblet');
    expect(get(spor.status)).toBe('koblet');
    klang.dispose();
    spor.dispose();
  });

  it('avviser meldinger fra ukjent origin og fra feil kilde', async () => {
    const { klangWin, sporWin } = pair({ klangOrigin: 'https://evil.example' });
    sporWin.opener = sporWin.ref(klangWin);
    const got: number[] = [];
    const spor = createSporLink((d) => got.push(d.length), { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    // «klang» på feil origin sier hei direkte
    sporWin.deliver({ data: msg.hello('klang'), origin: 'https://evil.example', source: sporWin.ref(klangWin) });
    await flush();
    expect(get(spor.status)).toBe('kobler');
    // spor sendte hello til konfig-origin (KO), så evil-vinduet fikk ingenting
    expect(klangWin.received).toEqual([]);

    // Nå: ekte klang kobler, deretter prøver et tredje vindu (riktig origin, annen kilde) å sende samples
    const real = new FakeWin(KO);
    sporWin.deliver({ data: msg.hello('klang'), origin: KO, source: sporWin.ref(real) });
    expect(get(spor.status)).toBe('koblet');
    const intruder = new FakeWin(KO);
    sporWin.deliver({
      data: msg.samples(0, 48000, new Float32Array(8)),
      origin: KO,
      source: sporWin.ref(intruder),
    });
    // meldinger uten svev: 1
    sporWin.deliver({
      data: { type: 'samples', seq: 0, sampleRate: 48000, data: new Float32Array(8) },
      origin: KO,
      source: sporWin.ref(real),
    });
    expect(got).toEqual([]);
    sporWin.deliver({ data: msg.samples(0, 48000, new Float32Array(8)), origin: KO, source: sporWin.ref(real) });
    expect(got).toEqual([8]);
    spor.dispose();
  });

  it('feil rolle i hello ignoreres', async () => {
    const { sporWin } = pair();
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    const other = new FakeWin(SO);
    sporWin.deliver({ data: msg.hello('spor'), origin: SO, source: sporWin.ref(other) });
    expect(get(spor.status)).toBe('frakoblet');
    spor.dispose();
  });

  it('timeout: frakoblet etter 3 s uten meldinger', async () => {
    const { klangWin, sporWin } = pair();
    sporWin.opener = sporWin.ref(klangWin);
    const klang = createKlangLink({ env: klangWin.env(), capture: fakeCapture().capture, allowed, peerUrl: SO + '/' });
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    await flush();
    await flush();
    expect(get(spor.status)).toBe('koblet');
    // heartbeat holder koblingen i live
    await vi.advanceTimersByTimeAsync(10_000);
    expect(get(spor.status)).toBe('koblet');
    expect(get(klang.status)).toBe('koblet');

    klang.dispose();
    spor.dispose();
  });

  it('håndtrykk uten svar: kobler → frakoblet etter HANDSHAKE_MS', async () => {
    const { klangWin, sporWin } = pair(); // klang har ingen lytter
    sporWin.opener = sporWin.ref(klangWin);
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(get(spor.status)).toBe('kobler');
    await vi.advanceTimersByTimeAsync(4000);
    expect(get(spor.status)).toBe('frakoblet');
    spor.dispose();
  });

  it('timeout etter etablert kobling', async () => {
    const { sporWin } = pair();
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    const klangWin = new FakeWin(KO);
    sporWin.deliver({ data: msg.hello('klang'), origin: KO, source: sporWin.ref(klangWin) });
    expect(get(spor.status)).toBe('koblet');
    await vi.advanceTimersByTimeAsync(3000);
    expect(get(spor.status)).toBe('koblet');
    await vi.advanceTimersByTimeAsync(1000);
    expect(get(spor.status)).toBe('frakoblet');
    spor.dispose();
  });

  it('lukket motpart → frakoblet', async () => {
    const { klangWin, sporWin } = pair();
    sporWin.opener = sporWin.ref(klangWin);
    const klang = createKlangLink({ env: klangWin.env(), capture: fakeCapture().capture, allowed, peerUrl: SO + '/' });
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    await flush();
    await flush();
    klangWin.closed = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(get(spor.status)).toBe('frakoblet');
    klang.dispose();
    spor.dispose();
  });

  it('seq-hull telles som tapte blokker; ny basis når seq går bakover', async () => {
    const { sporWin } = pair();
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    const k = new FakeWin(KO);
    const src = sporWin.ref(k);
    sporWin.deliver({ data: msg.hello('klang'), origin: KO, source: src });
    const send = (seq: number) =>
      sporWin.deliver({ data: msg.samples(seq, 44100, new Float32Array(1024)), origin: KO, source: src });
    send(0);
    send(1);
    send(4); // 2 og 3 tapt
    send(5);
    send(9); // 6,7,8 tapt
    send(0); // klang startet på nytt
    send(1);
    expect(spor.stats()).toEqual({ blocks: 7, dropped: 5, sampleRate: 44100 });
    spor.dispose();
  });

  it('ikke-endelige sampler nulles', () => {
    const { sporWin } = pair();
    let got: Float32Array | null = null;
    const spor = createSporLink((d) => (got = d), { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    const k = new FakeWin(KO);
    const src = sporWin.ref(k);
    sporWin.deliver({ data: msg.hello('klang'), origin: KO, source: src });
    sporWin.deliver({
      data: msg.samples(0, 48000, new Float32Array([NaN, Infinity, 0.25, -100])),
      origin: KO,
      source: src,
    });
    expect(Array.from(got!)).toEqual([0, 0, 0.25, -4]);
    spor.dispose();
  });

  it('bye → frakoblet, info nullstilles; dispose sender bye', async () => {
    const { klangWin, sporWin } = pair();
    sporWin.opener = sporWin.ref(klangWin);
    const klang = createKlangLink({ env: klangWin.env(), capture: fakeCapture().capture, allowed, peerUrl: SO + '/' });
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    await flush();
    await flush();
    klang.setInfo({ running: false, label: 'stille' });
    await flush();
    expect(get(spor.info)).toEqual({ running: false, label: 'stille' });

    klang.dispose();
    expect(get(klang.status)).toBe('frakoblet');
    await flush();
    expect(get(spor.status)).toBe('frakoblet');
    expect(get(spor.info)).toBeNull();
    expect(klangWin.listeners.message.size).toBe(0);
    expect(klangWin.listeners.pagehide.size).toBe(0);
    spor.dispose();
  });

  it('klang sender ikke samples når den ikke er koblet eller ctx ikke kjører', async () => {
    const { klangWin, sporWin } = pair();
    const cap = fakeCapture();
    const klang = createKlangLink({ env: klangWin.env(), capture: cap.capture, allowed, peerUrl: SO + '/' });
    const ctx = { state: 'running' } as { state: AudioContextState };
    await klang.attach(ctx as AudioContext, {} as AudioNode);
    cap.emit(); // ikke koblet
    const got: number[] = [];
    sporWin.opener = sporWin.ref(klangWin);
    const spor = createSporLink((d) => got.push(d.length), { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    await flush();
    await flush();
    ctx.state = 'suspended';
    cap.emit();
    ctx.state = 'running';
    cap.emit(64);
    await flush();
    expect(got).toEqual([64]);
    expect(spor.stats().dropped).toBe(0); // seq økes bare for sendte blokker
    klang.detach();
    expect(cap.disconnected).toBe(1);
    klang.dispose();
    spor.dispose();
  });

  it('gjenbruk: «Åpne spor» igjen gjør nytt håndtrykk uten å miste koblingen', async () => {
    const { klangWin, sporWin } = pair();
    klangWin.openTarget = sporWin;
    const klang = createKlangLink({ env: klangWin.env(), capture: fakeCapture().capture, allowed, peerUrl: SO + '/' });
    klang.openSpor();
    sporWin.opener = sporWin.ref(klangWin);
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    await flush();
    await flush();
    expect(get(klang.status)).toBe('koblet');
    const before = sporWin.received.filter((m) => (m as { type: string }).type === 'hello').length;
    klang.openSpor();
    expect(get(klang.status)).toBe('koblet');
    await flush();
    const after = sporWin.received.filter((m) => (m as { type: string }).type === 'hello').length;
    expect(after).toBe(before + 1);
    expect(klangWin.openCalls.length).toBe(2);
    klang.dispose();
    spor.dispose();
  });

  it('pagehide sender bye', async () => {
    const { klangWin, sporWin } = pair();
    sporWin.opener = sporWin.ref(klangWin);
    const klang = createKlangLink({ env: klangWin.env(), capture: fakeCapture().capture, allowed, peerUrl: SO + '/' });
    const spor = createSporLink(() => {}, { env: sporWin.env(), allowed, peerUrl: KO + '/' });
    await flush();
    await flush();
    for (const f of klangWin.listeners.pagehide) f();
    await flush();
    expect(get(spor.status)).toBe('frakoblet');
    klang.dispose();
    spor.dispose();
  });
});

describe('endpoint', () => {
  it('bruker aldri targetOrigin *', async () => {
    // FakeWin kaster ved '*'; samme origin (dev) skal bruke egen origin.
    const a = new FakeWin('http://localhost:5173');
    const b = new FakeWin('http://localhost:5173');
    b.opener = b.ref(a);
    const ea = createEndpoint({
      role: 'klang',
      peerUrl: '../spor/',
      peerName: 'svev-spor',
      allowed: ['http://localhost:5173'],
      peerOrigin: 'http://localhost:5173',
      env: a.env(),
    });
    const eb = createEndpoint({
      role: 'spor',
      peerUrl: '../klang/',
      peerName: 'svev-klang',
      allowed: ['http://localhost:5173'],
      peerOrigin: 'http://localhost:5173',
      env: b.env(),
    });
    await flush();
    await flush();
    expect(ea.current()).toBe('koblet');
    expect(eb.current()).toBe('koblet');
    ea.dispose();
    eb.dispose();
  });
});
