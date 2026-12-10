// Meldingsformat mellom klang og spor (postMessage). Innkommende data valideres alltid –
// vi stoler aldri på strukturen til det som kommer inn.

export type Role = 'klang' | 'spor';
export type LinkStatus = 'frakoblet' | 'kobler' | 'koblet';
export interface LinkInfo {
  running: boolean;
  label: string;
}

export type HelloMsg = { svev: 1; type: 'hello'; role: Role; version: 1 };
export type HelloAckMsg = { svev: 1; type: 'hello-ack'; role: Role; version: 1 };
export type PingMsg = { svev: 1; type: 'ping' };
export type SamplesMsg = { svev: 1; type: 'samples'; seq: number; sampleRate: number; data: Float32Array };
export type InfoMsg = { svev: 1; type: 'info'; running: boolean; label: string };
export type ByeMsg = { svev: 1; type: 'bye' };

export type LinkMsg = HelloMsg | HelloAckMsg | PingMsg | SamplesMsg | InfoMsg | ByeMsg;

export const PROTOCOL_VERSION = 1 as const;
/** Største blokk vi godtar (sampler). */
export const MAX_BLOCK = 16384;
export const MIN_SAMPLE_RATE = 3000;
export const MAX_SAMPLE_RATE = 768000;
export const MAX_LABEL = 200;

type Rec = Record<string, unknown>;

function isRecord(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null;
}

function isRole(v: unknown): v is Role {
  return v === 'klang' || v === 'spor';
}

/** Type guard: gyldig svev-melding (krever `svev: 1`, kjent `type` og riktige felt). */
export function isLinkMsg(v: unknown): v is LinkMsg {
  if (!isRecord(v) || v.svev !== 1) return false;
  switch (v.type) {
    case 'hello':
    case 'hello-ack':
      return isRole(v.role) && v.version === PROTOCOL_VERSION;
    case 'ping':
    case 'bye':
      return true;
    case 'samples': {
      const { seq, sampleRate, data } = v;
      return (
        typeof seq === 'number' &&
        Number.isSafeInteger(seq) &&
        seq >= 0 &&
        typeof sampleRate === 'number' &&
        Number.isFinite(sampleRate) &&
        sampleRate >= MIN_SAMPLE_RATE &&
        sampleRate <= MAX_SAMPLE_RATE &&
        data instanceof Float32Array &&
        data.length > 0 &&
        data.length <= MAX_BLOCK
      );
    }
    case 'info':
      return typeof v.running === 'boolean' && typeof v.label === 'string';
    default:
      return false;
  }
}

/** Erstatter ikke-endelige verdier med 0 og klipper til ±4 (vern mot søppel). Endrer på stedet. */
export function sanitizeSamples(data: Float32Array): Float32Array {
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    if (!Number.isFinite(x)) data[i] = 0;
    else if (x > 4) data[i] = 4;
    else if (x < -4) data[i] = -4;
  }
  return data;
}

export function sanitizeInfo(m: InfoMsg): LinkInfo {
  return { running: m.running, label: m.label.slice(0, MAX_LABEL) };
}

export const msg = {
  hello: (role: Role): HelloMsg => ({ svev: 1, type: 'hello', role, version: PROTOCOL_VERSION }),
  helloAck: (role: Role): HelloAckMsg => ({ svev: 1, type: 'hello-ack', role, version: PROTOCOL_VERSION }),
  ping: (): PingMsg => ({ svev: 1, type: 'ping' }),
  bye: (): ByeMsg => ({ svev: 1, type: 'bye' }),
  info: (i: LinkInfo): InfoMsg => ({ svev: 1, type: 'info', running: i.running, label: i.label }),
  samples: (seq: number, sampleRate: number, data: Float32Array): SamplesMsg => ({
    svev: 1,
    type: 'samples',
    seq,
    sampleRate,
    data,
  }),
};
