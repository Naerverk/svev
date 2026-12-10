// klang-siden av koblingen: åpner spor, håndtrykk, og sender klangs sum-signal som sample-blokker.

import type { Readable } from 'svelte/store';
import type { Capture } from '../capture/capture';
import { allowedOrigins, originOf, SPOR_URL } from './config';
import { browserEnv, createEndpoint, type LinkEnv } from './endpoint';
import { msg, type LinkInfo, type LinkStatus } from './protocol';

export const SPOR_WINDOW = 'svev-spor';

type CaptureFn = (
  ctx: AudioContext,
  source: AudioNode,
  onBlock: (samples: Float32Array<ArrayBuffer>, sampleRate: number) => void,
  blockSize?: number,
) => Promise<Capture>;

export interface KlangLinkOptions {
  env?: LinkEnv;
  /** Overstyr createCapture (tester). Standard: lastes fra ../capture/capture. */
  capture?: CaptureFn;
  peerUrl?: string;
  allowed?: string[];
  peerOrigin?: string;
}

export interface KlangLink {
  status: Readable<LinkStatus>;
  openSpor(): void;
  attach(ctx: AudioContext, sumNode: AudioNode): Promise<void>;
  detach(): void;
  setInfo(info: LinkInfo): void;
  dispose(): void;
}

export function createKlangLink(opts: KlangLinkOptions = {}): KlangLink {
  const env = opts.env ?? browserEnv();
  const peerUrl = opts.peerUrl ?? SPOR_URL;
  const peerOrigin = opts.peerOrigin ?? originOf(peerUrl, typeof location !== 'undefined' ? location.href : env.origin + '/') ?? env.origin;

  let info: LinkInfo | null = null;
  let seq = 0;
  let capture: Capture | null = null;
  let ctxRef: AudioContext | null = null;
  let attachToken = 0;

  const ep = createEndpoint({
    role: 'klang',
    peerUrl,
    peerName: SPOR_WINDOW,
    allowed: opts.allowed ?? allowedOrigins(),
    peerOrigin,
    env,
    onConnect() {
      if (info) ep.send(msg.info(info));
    },
  });

  function onBlock(samples: Float32Array<ArrayBuffer>, sampleRate: number) {
    if (ep.current() !== 'koblet' || !ctxRef || ctxRef.state !== 'running') return;
    ep.send(msg.samples(seq++, sampleRate, samples), [samples.buffer]);
  }

  function detach() {
    attachToken++;
    capture?.disconnect();
    capture = null;
    ctxRef = null;
  }

  return {
    status: ep.status,
    openSpor: () => ep.openPeer(),
    async attach(ctx, sumNode) {
      detach();
      const token = attachToken;
      const fn: CaptureFn = opts.capture ?? (await import('../capture/capture')).createCapture;
      if (token !== attachToken) return;
      const c = await fn(ctx, sumNode, onBlock);
      if (token !== attachToken) {
        c.disconnect(); // detach/attach kom i mellomtiden
        return;
      }
      capture = c;
      ctxRef = ctx;
    },
    detach,
    setInfo(next) {
      info = { running: next.running, label: next.label };
      ep.send(msg.info(info));
    },
    dispose() {
      detach();
      ep.dispose();
    },
  };
}
