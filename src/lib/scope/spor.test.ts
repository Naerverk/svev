// Røyktest av runes-store (krever svelte-plugin i vite.config.ts). Ingen AudioContext i Node.
import { beforeEach, expect, it } from 'vitest';
import { TRIGGER_DIV } from './frame';
import { spor } from './spor.svelte';

const SR = 48000;

function feed(freq: number, seconds: number, amp: number) {
  const block = 1024;
  for (let o = 0; o < seconds * SR; o += block) {
    const b = new Float32Array(block);
    for (let i = 0; i < block; i++) b[i] = amp * Math.sin((2 * Math.PI * freq * (o + i)) / SR);
    spor.sources.klang.push(b, SR);
  }
}

beforeEach(() => {
  spor.sources.klang.clear();
  if (spor.state.hold) spor.toggleHold();
  void spor.setSourceMode('klang');
  spor.reset();
});

it('store fungerer uten Web Audio', () => {
  expect(spor.state.timePerDiv).toBe(1e-3);
  expect(spor.micStatus).toBe('av');
  expect(spor.sourceMode).toBe('klang');
  expect(spor.frame('klang')).toBeNull();
  expect(spor.measurements('klang')).toBeNull();
  expect(spor.measurements('mic')).toBeNull();
  expect(spor.auto()).toBeNull();
  spor.setTimePerDiv(1);
  expect(spor.state.timePerDiv).toBe(2e-3);
  spor.setYPerDiv(-1);
  expect(spor.state.yPerDiv).toBe(0.1);
  spor.setTrigger({ edge: 'falling' });
  expect(spor.state.trigger.edge).toBe('falling');
  expect(spor.link.stats()).toEqual({ blocks: 0, dropped: 0, sampleRate: null });
});

it('måler, autosetter og tegner fra klang-kilden', () => {
  feed(440, 0.5, 0.25);
  const m = spor.measurements('klang')!;
  expect(Math.abs(m.frequency! - 440)).toBeLessThan(1);
  expect(m.vpp).toBeCloseTo(0.5, 2);

  const a = spor.auto()!;
  expect(a.timePerDiv).toBe(5e-4);
  expect(spor.state.timePerDiv).toBe(5e-4);
  expect(spor.state.traces.klang.gain).toBeCloseTo(2.6, 1);

  const f = spor.frame('klang')!;
  expect(f.triggered).toBe(true);
  expect(f.count).toBeCloseTo(240);
  const p = f.start + (TRIGGER_DIV / 10) * f.count;
  const i = Math.floor(p);
  expect(f.data[i] + (f.data[i + 1] - f.data[i]) * (p - i)).toBeCloseTo(spor.state.trigger.level, 2);

  const sp = spor.spectrum('klang', 4096)!;
  expect(sp.db.length).toBe(2049);
  let best = 0;
  for (let k = 1; k < sp.db.length; k++) if (sp.db[k] > sp.db[best]) best = k;
  expect(Math.abs(best * sp.binHz - 440)).toBeLessThan(sp.binHz);
});

it('HOLD fryser dataene', () => {
  feed(440, 0.3, 0.5);
  spor.toggleHold();
  const before = spor.measurements('klang')!;
  feed(1000, 0.3, 0.1);
  expect(spor.measurements('klang')!.frequency).toBeCloseTo(before.frequency!, 3);
  spor.toggleHold();
  expect(Math.abs(spor.measurements('klang')!.frequency! - 1000)).toBeLessThan(3);
});

it('Begge: mikrofon uten data gir null, klang tegnes fortsatt; mikrofonfeil havner i status', async () => {
  feed(440, 0.2, 0.5);
  await spor.setSourceMode('begge');
  expect(spor.sourceMode).toBe('begge');
  expect(spor.micStatus).toBe('feil');
  expect(spor.micError).toMatch(/mikrofon/i);
  expect(spor.frame('mic')).toBeNull();
  expect(spor.frame('klang')).not.toBeNull();
  await spor.setSourceMode('klang');
  expect(spor.micStatus).toBe('av');
});

it('markøravlesning tar hensyn til gain', () => {
  spor.setCursors({ t1: 1, t2: 3, v1: 1, v2: -1 });
  spor.setGain('klang', 2);
  const r = spor.cursorReadout('klang');
  expect(r.dt).toBeCloseTo(2e-3);
  expect(r.dv).toBeCloseTo((2 * 0.2) / 2);
});
