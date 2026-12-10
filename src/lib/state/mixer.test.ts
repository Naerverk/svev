// Røyktest av runes-store (krever svelte-plugin i vite.config.ts). Ingen AudioContext i Node.
import { expect, it } from 'vitest';
import { mixer } from './mixer.svelte';

it('store fungerer uten Web Audio', () => {
  mixer.reset();
  mixer.octave('k1', 1);
  expect(mixer.state.channels[0].frequency).toBe(880);
  expect(mixer.state.presetId).toBeNull();
  mixer.applyPreset('oktav');
  expect(mixer.state.presetId).toBe('oktav');
  expect(mixer.presets.length).toBe(5);
  expect(mixer.engine.running).toBe(false);
  expect(mixer.engine.masterAnalyser).toBeNull();
  expect(mixer.engine.sumAnalyser).toBeNull();
  mixer.setPhase('k2', -90);
  expect(mixer.state.channels[1].phase).toBe(270);
  mixer.toggleInvert('k2');
  expect(mixer.state.channels[1].inverted).toBe(true);
  expect(() => mixer.syncPhases()).not.toThrow();
  mixer.reset();
  expect(mixer.state.channels[1]).toMatchObject({ phase: 0, inverted: false });
  expect(mixer.engine.readPeak()).toEqual({ left: 0, right: 0 });
});

it('applyVoicing / setVoicingRoot', () => {
  mixer.reset();
  mixer.applyVoicing({ kind: 'akkord', id: 'dur', root: { note: 0, octave: 4 }, tuning: 'likesvevende' });
  expect(mixer.state.presetId).toBe('akkord:dur');
  expect(mixer.state.channels[2].frequency).toBe(392);
  mixer.setVoicingRoot({ note: 9 });
  expect(mixer.state.channels[0].frequency).toBe(440);
  mixer.applyVoicing({ kind: 'instrument', id: 'floyte' });
  expect(mixer.state.channels[3].waveform).toBe('noise');
  mixer.setLevel('k1', 0.3);
  expect(mixer.state.presetId).toBeNull();
  mixer.reset();
});
