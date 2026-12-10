// Kobler en AudioNode til opptaks-worklet og leverer mono-blokker til en callback.
import workletUrl from './capture.worklet.ts?worker&url';

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

function ensureModule(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    p = ctx.audioWorklet.addModule(workletUrl);
    loaded.set(ctx, p);
  }
  return p;
}

export interface Capture {
  node: AudioWorkletNode;
  disconnect(): void;
}

/**
 * Starter opptak fra `source`. `onBlock` får Float32Array (eies av mottaker, kan overføres videre).
 * Noden kobles til destination via gain 0 slik at alle nettlesere faktisk prosesserer den.
 */
export async function createCapture(
  ctx: AudioContext,
  source: AudioNode,
  onBlock: (samples: Float32Array<ArrayBuffer>, sampleRate: number) => void,
  blockSize = 1024,
): Promise<Capture> {
  await ensureModule(ctx);
  const node = new AudioWorkletNode(ctx, 'svev-capture', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    processorOptions: { blockSize },
  });
  node.port.onmessage = (e: MessageEvent<{ samples: Float32Array<ArrayBuffer>; sampleRate: number }>) =>
    onBlock(e.data.samples, e.data.sampleRate);
  const silent = ctx.createGain();
  silent.gain.value = 0;
  source.connect(node);
  node.connect(silent);
  silent.connect(ctx.destination);
  return {
    node,
    disconnect() {
      node.port.onmessage = null;
      try {
        source.disconnect(node);
      } catch {
        /* allerede frakoblet */
      }
      node.disconnect();
      silent.disconnect();
    },
  };
}
