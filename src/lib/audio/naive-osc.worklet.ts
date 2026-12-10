// AudioWorklet-prosessor: naiv (ikke båndbegrenset) oscillator for firkant/sagtann/trekant.
// Lastes via `?worker&url` (se naive-osc.ts). Brukes av KlangEngine som kilde i stedet for
// OscillatorNode når kanalen har «Naiv» på. Selve logikken ligger i NaiveVoice (naive-wave.ts, testet).
//
// Fase: kilden starter på `startFrame` med referansefasen f·(startFrame − t0Frame)/fs (motorens
// felles t0), og fasen akkumuleres derfra (frekvensglidning virker som på OscillatorNode).
// Kanalens fase φ ligger i `shift` (perioder) og endres med en melding. Invertering og nivå ligger
// i kanalens GainNode.
import { NaiveVoice, type NaiveVoiceOptions } from './naive-wave';

declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: unknown): void;

type NaiveMsg = { type: 'stop'; frame: number } | { type: 'shift'; value: number };

class NaiveOscProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'frequency', defaultValue: 440, minValue: 0, maxValue: 24000, automationRate: 'a-rate' }];
  }

  private voice: NaiveVoice;

  constructor(options?: { processorOptions?: NaiveVoiceOptions }) {
    super(options);
    const o = options?.processorOptions;
    this.voice = new NaiveVoice({
      waveform: o?.waveform ?? 'square',
      startFrame: o?.startFrame ?? 0,
      t0Frame: o?.t0Frame ?? o?.startFrame ?? 0,
      shift: o?.shift ?? 0,
    });
    this.port.onmessage = (e: MessageEvent<NaiveMsg>) => {
      const m = e.data;
      if (m.type === 'stop') this.voice.stopFrame = m.frame;
      else if (m.type === 'shift') this.voice.shift = m.value;
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean {
    const out = outputs[0]?.[0];
    if (!out) return true;
    const alive = this.voice.render(out, currentFrame, params.frequency, sampleRate);
    if (!alive) this.port.postMessage({ type: 'ended' });
    return alive;
  }
}

registerProcessor('svev-naive-osc', NaiveOscProcessor);
