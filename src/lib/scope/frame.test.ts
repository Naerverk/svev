import { describe, expect, it } from 'vitest';
import { alignedFrame, TRIGGER_DIV, triggeredFrame } from './frame';
import { createKlangSource, SampleClock } from './sources';

const SR = 48000;

function feedSine(push: (b: Float32Array) => void, freq: number, seconds: number, amp = 0.5, dc = 0, block = 1024) {
  const total = Math.ceil((seconds * SR) / block) * block;
  for (let o = 0; o < total; o += block) {
    const b = new Float32Array(block);
    for (let i = 0; i < block; i++) b[i] = dc + amp * Math.sin((2 * Math.PI * freq * (o + i)) / SR);
    push(b);
  }
}

/** Verdi i rammen ved skjermposisjon x (ruter) med lineær interpolasjon. */
function valueAt(f: { data: Float32Array; start: number; count: number }, div: number): number {
  const p = f.start + (div / 10) * f.count;
  const i = Math.floor(p);
  return f.data[i] + (f.data[i + 1] - f.data[i]) * (p - i);
}

describe('triggeredFrame', () => {
  it('låser triggerpunktet ved TRIGGER_DIV med subsample-presisjon', () => {
    const src = createKlangSource({ now: () => 0 });
    feedSine((b) => src.push(b, SR), 441, 0.5);
    for (const edge of ['rising', 'falling'] as const) {
      for (const level of [0, 0.25]) {
        const r = triggeredFrame(src, 1e-3, { level, edge })!;
        expect(r.frame.triggered).toBe(true);
        expect(r.frame.count).toBeCloseTo(480);
        expect(valueAt(r.frame, TRIGGER_DIV)).toBeCloseTo(level, 2);
        const before = valueAt(r.frame, TRIGGER_DIV - 0.05);
        expect(edge === 'rising' ? before < level : before > level).toBe(true);
        // hele skjermen har data
        expect(r.frame.start).toBeGreaterThanOrEqual(0);
        expect(Number.isNaN(r.frame.data[Math.ceil(r.frame.start + r.frame.count)])).toBe(false);
      }
    }
  });
  it('frittløpende når nivået ikke krysses, og når trigger = null', () => {
    const src = createKlangSource();
    feedSine((b) => src.push(b, SR), 441, 0.2, 0.1);
    const r = triggeredFrame(src, 1e-3, { level: 0.5, edge: 'rising' })!;
    expect(r.frame.triggered).toBe(false);
    expect(r.frame.start + r.frame.count).toBeCloseTo(r.frame.data.length - 1, 0);
    expect(triggeredFrame(src, 1e-3, null)!.frame.triggered).toBe(false);
  });
  it('DC-forskjøvet firkant trigges på nivået', () => {
    const src = createKlangSource();
    const b = new Float32Array(48000);
    for (let i = 0; i < b.length; i++) b[i] = 0.3 + ((i % 96) < 48 ? 0.4 : -0.4);
    src.push(b, SR);
    const r = triggeredFrame(src, 5e-4, { level: 0.3, edge: 'rising' })!;
    expect(r.frame.triggered).toBe(true);
    expect(valueAt(r.frame, TRIGGER_DIV + 0.1)).toBeCloseTo(0.7, 5);
  });
  it('lite data: NaN foran, null uten data, gjenbruker out', () => {
    const src = createKlangSource();
    expect(triggeredFrame(src, 1e-3, { level: 0, edge: 'rising' })).toBeNull();
    src.push(new Float32Array(100), SR);
    const out = new Float32Array(100000);
    const r = triggeredFrame(src, 1e-3, { level: 0, edge: 'rising' }, out)!;
    expect(r.frame.data).toBe(out);
    expect(Number.isNaN(r.frame.data[0])).toBe(true);
    expect(r.frame.triggered).toBe(false);
  });
  it('lang tid/rute (100 ms) fungerer', () => {
    const src = createKlangSource();
    feedSine((b) => src.push(b, SR), 5, 3);
    const r = triggeredFrame(src, 0.1, { level: 0, edge: 'rising' })!;
    expect(r.frame.count).toBeCloseTo(48000);
    expect(r.frame.triggered).toBe(true);
  });
});

describe('alignedFrame («Begge»)', () => {
  it('viser den andre kilden for samme tidsvindu', () => {
    // to kilder med samme innhold og felles klokke → identiske rammer
    let t = 0;
    const a = createKlangSource({ now: () => t });
    const b = createKlangSource({ now: () => t });
    feedSine(
      (blk) => {
        t += (blk.length / SR) * 1000;
        a.push(blk, SR);
        b.push(blk.slice(), SR);
      },
      300,
      0.5,
    );
    const r = triggeredFrame(a, 1e-3, { level: 0, edge: 'rising' })!;
    const f = alignedFrame(b, 1e-3, r.anchor)!;
    expect(f.triggered).toBe(true);
    for (const d of [0, 1, 5, 9.9]) expect(valueAt(f, d)).toBeCloseTo(valueAt(r.frame, d), 3);
  });
  it('ulik samplerate og forsinkelse kompenseres via klokkeanslag', () => {
    let t = 0;
    const a = createKlangSource({ now: () => t });
    const b = createKlangSource({ now: () => t });
    const SR2 = 44100;
    // a: 48 kHz, b: 44,1 kHz samme 200 Hz-signal; blokker leveres i takt med tiden
    let na = 0;
    let nb = 0;
    for (let step = 0; step < 400; step++) {
      t += 1; // 1 ms
      const wantA = Math.floor((t / 1000) * SR) - na;
      const wantB = Math.floor((t / 1000) * SR2) - nb;
      const ba = new Float32Array(wantA).map((_, i) => Math.sin((2 * Math.PI * 200 * (na + i)) / SR));
      const bb = new Float32Array(wantB).map((_, i) => Math.sin((2 * Math.PI * 200 * (nb + i)) / SR2));
      na += wantA;
      nb += wantB;
      a.push(ba, SR);
      b.push(bb, SR2);
    }
    const r = triggeredFrame(a, 1e-3, { level: 0, edge: 'rising' })!;
    const f = alignedFrame(b, 1e-3, r.anchor)!;
    expect(f.sampleRate).toBe(SR2);
    // innenfor ~1 ms klokkeoppløsning: verdien ved triggerpunktet er nær 0 og stigende
    const v = valueAt(f, TRIGGER_DIV);
    expect(Math.abs(v)).toBeLessThan(0.5);
  });
  it('uten tidsinformasjon: nyeste vindu', () => {
    const b = createKlangSource();
    b.push(new Float32Array(4800), SR);
    const f = alignedFrame(b, 1e-3, { time: NaN, triggered: false })!;
    expect(f.start + f.count).toBeCloseTo(f.data.length - 1, 0);
    expect(alignedFrame(createKlangSource(), 1e-3, { time: 0, triggered: false })).toBeNull();
  });
});

describe('SampleClock', () => {
  it('følger tidligste ankomst og ignorerer jitter', () => {
    const c = new SampleClock();
    expect(Number.isNaN(c.timeOf(0))).toBe(true);
    c.update(1000, 1000, 1000); // offset 0
    c.update(2000, 1000, 2050); // 50 ms forsinket blokk
    expect(c.timeOf(2000)).toBeLessThan(2001);
    c.update(3000, 1000, 2999); // raskere → nytt minimum
    expect(c.timeOf(3000)).toBeCloseTo(2999);
  });
});
