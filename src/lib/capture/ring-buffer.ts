// Ringbuffer for lydsampler (mono). Brukes av både mikrofon- og klang-kilden i spor.

export class RingBuffer {
  readonly data: Float32Array<ArrayBuffer>;
  private writeIdx = 0;
  private filled = 0;
  private written = 0;

  constructor(readonly capacity: number) {
    this.data = new Float32Array(capacity);
  }

  /** Antall gyldige sampler i bufferen (≤ capacity). */
  get length(): number {
    return this.filled;
  }

  /** Totalt antall sampler skrevet siden start/clear (for å se om nye data har kommet). */
  get totalWritten(): number {
    return this.written;
  }

  push(chunk: ArrayLike<number>): void {
    const n = chunk.length;
    const start = n > this.capacity ? n - this.capacity : 0;
    for (let i = start; i < n; i++) {
      this.data[this.writeIdx] = chunk[i];
      this.writeIdx = (this.writeIdx + 1) % this.capacity;
    }
    this.filled = Math.min(this.capacity, this.filled + (n - start));
    this.written += n;
  }

  /** Kopierer de siste n samplene (eldste først) inn i out. Returnerer antall kopiert. */
  readLatest(out: Float32Array, n = out.length): number {
    const count = Math.min(n, this.filled, out.length);
    let idx = (this.writeIdx - count + this.capacity) % this.capacity;
    for (let i = 0; i < count; i++) {
      out[i] = this.data[idx];
      idx = (idx + 1) % this.capacity;
    }
    return count;
  }

  clear(): void {
    this.writeIdx = 0;
    this.filled = 0;
    this.written = 0;
  }
}
