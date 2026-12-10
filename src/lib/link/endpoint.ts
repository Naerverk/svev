// Felles kjerne for koblingen: håndtrykk, heartbeat, origin-/kilde-sjekk og sending.
// Brukes av både klang-link.ts og spor-link.ts. Alle nettleseravhengigheter injiseres (LinkEnv)
// slik at logikken kan testes i node med falske vinduer.

import { readable, writable, type Readable } from 'svelte/store';
import { isLinkMsg, msg, type LinkMsg, type LinkStatus, type Role } from './protocol';

/** Det vi trenger av et annet vindu (WindowProxy). */
export interface PeerWindow {
  postMessage(message: unknown, targetOrigin: string, transfer?: Transferable[]): void;
  readonly closed?: boolean;
  focus?(): void;
}

export interface MessageEventLike {
  data: unknown;
  origin: string;
  source: unknown;
}

export interface LinkEnv {
  /** Egen origin (location.origin). */
  origin: string;
  /** Vinduet som åpnet oss (window.opener), eller null. */
  opener: PeerWindow | null;
  open(url: string, name: string): PeerWindow | null;
  addEventListener(type: 'message', fn: (e: MessageEventLike) => void): void;
  addEventListener(type: 'pagehide', fn: () => void): void;
  removeEventListener(type: 'message', fn: (e: MessageEventLike) => void): void;
  removeEventListener(type: 'pagehide', fn: () => void): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
  now(): number;
}

export const HEARTBEAT_MS = 1000;
/** Frakoblet etter så lang tid uten melding fra motparten. */
export const TIMEOUT_MS = 3000;
/** Hvor lenge vi viser «kobler» før vi gir opp (nytt vindu kan bruke litt tid på å laste). */
export const HANDSHAKE_MS = 8000;

/**
 * Åpner (eller gjenbruker) et navngitt vindu. Finnes vinduet allerede, navigeres det ikke på nytt
 * (spor/klang beholder tilstanden), men får fokus og et nytt håndtrykk.
 */
export function openNamed(url: string, name: string): PeerWindow | null {
  let w: Window | null = null;
  try {
    w = window.open('', name);
  } catch {
    w = null;
  }
  if (!w) return window.open(url, name);
  let fresh = false;
  try {
    // Nytt vindu er about:blank med vår origin; eksisterende app-vindu på annen origin kaster.
    fresh = w.location.href === 'about:blank';
  } catch {
    fresh = false;
  }
  if (fresh) {
    try {
      w.location.href = new URL(url, location.href).href;
    } catch {
      return window.open(url, name);
    }
  }
  try {
    w.focus();
  } catch {
    /* ignorer */
  }
  return w;
}

export function browserEnv(): LinkEnv {
  return {
    origin: location.origin,
    opener: (window.opener as PeerWindow | null) ?? null,
    open: openNamed,
    addEventListener: (t: string, fn: (e: never) => void) => window.addEventListener(t, fn as EventListener),
    removeEventListener: (t: string, fn: (e: never) => void) => window.removeEventListener(t, fn as EventListener),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id as number),
    now: () => performance.now(),
  };
}

export interface EndpointOptions {
  role: Role;
  /** URL til motparten (kan være relativ). */
  peerUrl: string;
  /** Vindusnavn for motparten ('svev-spor' / 'svev-klang'). */
  peerName: string;
  /** Godkjente origins (fra allowedOrigins()). */
  allowed: string[];
  /** Origin vi sender `hello` til (motpartens origin fra konfig). */
  peerOrigin: string;
  env: LinkEnv;
  /** Gyldige app-meldinger fra tilkoblet motpart (samples, info). */
  onMessage?(m: LinkMsg): void;
  /** Kalles hver gang vi blir koblet (nytt håndtrykk). */
  onConnect?(): void;
  /** Kalles når vi går fra koblet/kobler til frakoblet. */
  onDisconnect?(): void;
}

export interface Endpoint {
  status: Readable<LinkStatus>;
  /** Nåværende status (synkront). */
  current(): LinkStatus;
  /** Åpner/gjenbruker motpartens vindu og starter håndtrykk. */
  openPeer(): void;
  /** Sender til tilkoblet motpart. Returnerer false hvis ikke koblet. */
  send(m: LinkMsg, transfer?: Transferable[]): boolean;
  dispose(): void;
}

export function createEndpoint(o: EndpointOptions): Endpoint {
  const { env } = o;
  const peerRole: Role = o.role === 'klang' ? 'spor' : 'klang';
  const allowed = new Set(o.allowed);
  const statusW = writable<LinkStatus>('frakoblet');
  let state: LinkStatus = 'frakoblet';
  let peer: PeerWindow | null = null;
  /** Origin bekreftet i håndtrykket – brukes som targetOrigin for alt etter hello. */
  let confirmedOrigin: string | null = null;
  let lastHeard = 0;
  let connectStart = 0;
  let disposed = false;

  function setStatus(s: LinkStatus) {
    if (s === state) return;
    const prev = state;
    state = s;
    statusW.set(s);
    if (s === 'koblet') o.onConnect?.();
    else if (s === 'frakoblet' && prev !== 'frakoblet') o.onDisconnect?.();
  }

  function post(target: PeerWindow, m: LinkMsg, origin: string, transfer?: Transferable[]) {
    try {
      if (transfer && transfer.length) target.postMessage(m, origin, transfer);
      else target.postMessage(m, origin);
    } catch {
      /* vinduet kan være lukket / navigert bort */
    }
  }

  function sendHello() {
    if (peer) post(peer, msg.hello(o.role), o.peerOrigin);
  }

  function beginHandshake(target: PeerWindow) {
    peer = target;
    confirmedOrigin = null;
    connectStart = env.now();
    setStatus('kobler');
    sendHello();
  }

  function isClosed(w: PeerWindow | null): boolean {
    try {
      return !w || w.closed === true;
    } catch {
      return false;
    }
  }

  function onMessageEvent(e: MessageEventLike) {
    if (disposed) return;
    const data = e.data;
    if (!isLinkMsg(data)) return; // krever svev: 1
    if (typeof e.origin !== 'string' || !allowed.has(e.origin)) return;
    if (!e.source) return;
    const src = e.source as PeerWindow;

    if (data.type === 'hello') {
      if (data.role !== peerRole) return;
      // hello etablerer (eller fornyer) motparten; origin er allerede sjekket.
      peer = src;
      confirmedOrigin = e.origin;
      lastHeard = env.now();
      post(src, msg.helloAck(o.role), e.origin);
      setStatus('koblet');
      return;
    }

    if (src !== peer) return;

    if (data.type === 'hello-ack') {
      if (data.role !== peerRole) return;
      confirmedOrigin = e.origin;
      lastHeard = env.now();
      setStatus('koblet');
      return;
    }

    if (state !== 'koblet' || e.origin !== confirmedOrigin) return;
    lastHeard = env.now();
    if (data.type === 'bye') {
      confirmedOrigin = null;
      setStatus('frakoblet');
      return;
    }
    if (data.type === 'ping') return;
    o.onMessage?.(data);
  }

  function tick() {
    if (disposed) return;
    if (peer && isClosed(peer)) {
      peer = null;
      confirmedOrigin = null;
      setStatus('frakoblet');
      return;
    }
    const now = env.now();
    if (state === 'koblet') {
      if (now - lastHeard > TIMEOUT_MS) {
        confirmedOrigin = null;
        setStatus('frakoblet');
        // fall gjennom: prøv nytt håndtrykk i stillhet
      } else {
        if (peer && confirmedOrigin) post(peer, msg.ping(), confirmedOrigin);
        return;
      }
    }
    if (state === 'kobler' && now - connectStart > HANDSHAKE_MS) setStatus('frakoblet');
    // Fortsatt ukoblet med kjent motpart: send hello igjen (håndterer at vinduet laster/lastes på nytt).
    sendHello();
  }

  function onPageHide() {
    if (peer && confirmedOrigin) post(peer, msg.bye(), confirmedOrigin);
    confirmedOrigin = null;
    setStatus('frakoblet');
  }

  env.addEventListener('message', onMessageEvent);
  env.addEventListener('pagehide', onPageHide);
  const timer = env.setInterval(tick, HEARTBEAT_MS);

  // Ble vi åpnet av motparten? Da sier vi hei først.
  if (env.opener) beginHandshake(env.opener);

  return {
    status: readable<LinkStatus>(state, (set) => statusW.subscribe(set)),
    current: () => state,
    openPeer() {
      if (disposed) return;
      const w = env.open(o.peerUrl, o.peerName);
      if (!w) return; // popup blokkert
      if (w === peer && state === 'koblet') {
        // Gjenbrukt vindu som allerede er koblet: nytt håndtrykk, behold koblet-status.
        sendHello();
        return;
      }
      beginHandshake(w);
    },
    send(m, transfer) {
      if (state !== 'koblet' || !peer || !confirmedOrigin) return false;
      post(peer, m, confirmedOrigin, transfer);
      return true;
    },
    dispose() {
      if (disposed) return;
      if (peer && confirmedOrigin && state === 'koblet') post(peer, msg.bye(), confirmedOrigin);
      disposed = true;
      env.removeEventListener('message', onMessageEvent);
      env.removeEventListener('pagehide', onPageHide);
      env.clearInterval(timer);
      peer = null;
      confirmedOrigin = null;
      setStatus('frakoblet');
    },
  };
}
