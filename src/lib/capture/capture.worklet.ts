// AudioWorklet-prosessor: samler input (miks ned til mono) i blokker og sender dem til hovedtråden.
// Lastes via `?worker&url` (se capture.ts).

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: unknown): void;

interface CaptureOptions {
  processorOptions?: { blockSize?: number };
}

class CaptureProcessor extends AudioWorkletProcessor {
  private size: number;
  private buf: Float32Array<ArrayBuffer>;
  private idx = 0;

  constructor(options?: CaptureOptions) {
    super(options);
    this.size = options?.processorOptions?.blockSize ?? 1024;
    this.buf = new Float32Array(this.size);
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const frames = input[0].length;
    const chans = input.length;
    for (let i = 0; i < frames; i++) {
      let v = 0;
      for (let c = 0; c < chans; c++) v += input[c][i];
      this.buf[this.idx++] = v / chans;
      if (this.idx === this.size) {
        this.port.postMessage({ samples: this.buf, sampleRate }, [this.buf.buffer]);
        this.buf = new Float32Array(this.size);
        this.idx = 0;
      }
    }
    return true;
  }
}

registerProcessor('svev-capture', CaptureProcessor);
