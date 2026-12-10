// Laster AudioWorklet-modulen for naiv oscillator (importeres dynamisk av motoren, så Node/tester
// slipper `?worker&url`).
import workletUrl from './naive-osc.worklet.ts?worker&url';

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

export function loadNaiveOsc(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    p = ctx.audioWorklet.addModule(workletUrl);
    loaded.set(ctx, p);
  }
  return p;
}

export const NAIVE_OSC_NAME = 'svev-naive-osc';
