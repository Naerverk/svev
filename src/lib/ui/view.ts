// Visningsinnstillinger for hovedvinduet (tidsvindu og amplitudezoom). Rene funksjoner + lagring.

export interface ViewSettings {
  windowMs: number; // ett av WINDOW_STEPS_MS
  yZoom: number; // ett av Y_ZOOMS
}

export const WINDOW_STEPS_MS = [2, 5, 10, 20, 45, 100, 200] as const;
export const Y_ZOOMS = [0.5, 1, 2, 4] as const;
export const DEFAULT_VIEW: ViewSettings = { windowMs: 45, yZoom: 1 };
export const VIEW_STORAGE_KEY = 'svev.klang.view.v1';

/** Neste/forrige trinn i 1–2–5-rekken. */
export function stepWindow(ms: number, dir: 1 | -1): number {
  const steps = WINDOW_STEPS_MS as readonly number[];
  let i = steps.indexOf(ms);
  if (i < 0) i = steps.findIndex((s) => s >= ms);
  if (i < 0) i = steps.length - 1;
  return steps[Math.min(steps.length - 1, Math.max(0, i + dir))];
}

/** Minste trinn som viser minst 3 perioder av laveste tone (typisk 3–10). Ingen toner → standard. */
export function autoWindowMs(freqs: number[]): number {
  const f = freqs.filter((x) => Number.isFinite(x) && x > 0);
  if (f.length === 0) return DEFAULT_VIEW.windowMs;
  const fmin = Math.min(...f);
  for (const ms of WINDOW_STEPS_MS) if ((ms / 1000) * fmin >= 3) return ms;
  return WINDOW_STEPS_MS[WINDOW_STEPS_MS.length - 1];
}

export function parseView(raw: string | null | undefined): ViewSettings {
  try {
    const d = raw ? JSON.parse(raw) : null;
    const w = (WINDOW_STEPS_MS as readonly number[]).includes(d?.windowMs) ? d.windowMs : DEFAULT_VIEW.windowMs;
    const y = (Y_ZOOMS as readonly number[]).includes(d?.yZoom) ? d.yZoom : DEFAULT_VIEW.yZoom;
    return { windowMs: w, yZoom: y };
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

export function loadView(): ViewSettings {
  try {
    return parseView(typeof localStorage !== 'undefined' ? localStorage.getItem(VIEW_STORAGE_KEY) : null);
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

export function saveView(v: ViewSettings): void {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({ windowMs: v.windowMs, yZoom: v.yZoom }));
  } catch {
    /* ignorer */
  }
}

/** «×½», «×1», «×2», «×4» */
export function formatZoom(z: number): string {
  return z === 0.5 ? '×½' : `×${z}`;
}
