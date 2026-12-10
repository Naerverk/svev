// Delte typer for svev·spor (oscilloskop). Ingen Web Audio her.

export type SourceId = 'mic' | 'klang';
export const SOURCE_IDS: readonly SourceId[] = ['mic', 'klang'];

export type Edge = 'rising' | 'falling';
export type View = 'tid' | 'spekter';
/** Kildevalg i UI: «Mikrofon», «klang» eller «Begge». */
export type SourceMode = 'mic' | 'klang' | 'begge';

export interface ScopeSource {
  id: SourceId;
  /** 0 hvis ukjent ennå. */
  readonly sampleRate: number;
  /** Mikrofon: startet. klang: har mottatt sampler det siste sekundet. */
  readonly active: boolean;
  /** Kopierer de siste n samplene (eldste først) inn i out. Returnerer antall kopiert. */
  readLatest(out: Float32Array, n?: number): number;
  readonly totalWritten: number;
  /**
   * Tillegg til kontrakten: estimert tidspunkt (ms, `performance.now()`-tidslinje) for den siste
   * samplen i bufferen. NaN hvis ukjent. Brukes for å legge to kilder med ulike klokker i samme
   * tidsvindu («Begge»).
   */
  readonly latestTime: number;
}

export interface Measurement {
  /** Hz, null når signalet ikke er periodisk (stillhet/støy). */
  frequency: number | null;
  /** Sekunder, null når ukjent. */
  period: number | null;
  /** Topp–topp i full skala-enheter (1 = full skala). */
  vpp: number;
  /** RMS i dBFS (sinus med topp 1 ≈ −3 dBFS). −Infinity ved stillhet. */
  rmsDbfs: number;
  /** Toppnivå i dBFS. −Infinity ved stillhet. */
  peakDbfs: number;
  /** 0–1: hvor tydelig perioden er (brukes av tuneren). null når frekvensen er ukjent. */
  clarity?: number | null;
}

export interface AutosetResult {
  /** Sekunder, null når ingen periode ble funnet. */
  period: number | null;
  timePerDiv: number;
  gain: number;
  /** I råe signalenheter (før gain), dvs. samme enhet som `trigger.level`. */
  triggerLevel: number;
  /** Uendret fra input, unntatt når gain treffer grensen. */
  yPerDiv: number;
}

export interface CursorReadout {
  /** |t2 − t1| i sekunder. */
  dt: number;
  /** 1/Δt i Hz, null når Δt = 0. */
  frequency: number | null;
  /** |v2 − v1| i skjermenheter (full skala per rute × ruter). */
  dv: number;
}

/**
 * Triggerjustert ramme for tegning. Tegn sample i ved x = (i − start) / count · bredde
 * for i fra floor(start) til ceil(start + count). NaN-verdier = ingen data (bryt linjen).
 */
export interface Frame {
  /** Bakenforliggende buffer (kan være lengre enn det som trengs – gjenbruk den som `out`). */
  data: Float32Array;
  /** Indeks (kan være brøk) i data for venstre skjermkant. */
  start: number;
  /** Antall sampler over 10 ruter (= 10 · timePerDiv · sampleRate, kan være brøk). */
  count: number;
  sampleRate: number;
  /** true når rammen er låst til en triggerflanke (for denne eller, ved «Begge», triggerkilden). */
  triggered: boolean;
}
