// spor-siden av koblingen: åpner klang, håndtrykk, tar imot sample-blokker og info.

import { writable, type Readable } from 'svelte/store';
import { allowedOrigins, KLANG_URL, originOf } from './config';
import { browserEnv, createEndpoint, type LinkEnv } from './endpoint';
import { sanitizeInfo, sanitizeSamples, type LinkInfo, type LinkStatus } from './protocol';

export const KLANG_WINDOW = 'svev-klang';

export interface SporLinkOptions {
  env?: LinkEnv;
  peerUrl?: string;
  allowed?: string[];
  peerOrigin?: string;
}

export interface SporLinkStats {
  blocks: number;
  dropped: number;
  sampleRate: number | null;
}

export interface SporLink {
  status: Readable<LinkStatus>;
  info: Readable<LinkInfo | null>;
  openKlang(): void;
  stats(): SporLinkStats;
  dispose(): void;
}

export function createSporLink(
  onSamples: (data: Float32Array, sampleRate: number) => void,
  opts: SporLinkOptions = {},
): SporLink {
  const env = opts.env ?? browserEnv();
  const peerUrl = opts.peerUrl ?? KLANG_URL;
  const peerOrigin =
    opts.peerOrigin ?? originOf(peerUrl, typeof location !== 'undefined' ? location.href : env.origin + '/') ?? env.origin;

  const info = writable<LinkInfo | null>(null);
  let blocks = 0;
  let dropped = 0;
  let sampleRate: number | null = null;
  let lastSeq: number | null = null;

  const ep = createEndpoint({
    role: 'spor',
    peerUrl,
    peerName: KLANG_WINDOW,
    allowed: opts.allowed ?? allowedOrigins(),
    peerOrigin,
    env,
    onConnect() {
      lastSeq = null; // ny økt: klang kan ha startet seq på nytt
    },
    onDisconnect() {
      info.set(null);
      lastSeq = null;
    },
    onMessage(m) {
      if (m.type === 'samples') {
        if (lastSeq !== null && m.seq > lastSeq + 1) dropped += m.seq - lastSeq - 1;
        // seq ≤ lastSeq: klang har startet på nytt – ny basis, ikke tap.
        lastSeq = m.seq;
        blocks++;
        sampleRate = m.sampleRate;
        onSamples(sanitizeSamples(m.data), m.sampleRate);
      } else if (m.type === 'info') {
        info.set(sanitizeInfo(m));
      }
    },
  });

  return {
    status: ep.status,
    info: { subscribe: info.subscribe },
    openKlang: () => ep.openPeer(),
    stats: () => ({ blocks, dropped, sampleRate }),
    dispose: () => ep.dispose(),
  };
}
