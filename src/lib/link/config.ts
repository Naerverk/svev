// Adresser til de to appene. I produksjon ligger de på hver sin origin (settes via
// VITE_KLANG_URL / VITE_SPOR_URL ved bygg); lokalt ligger de på samme origin som /klang/ og /spor/.

const env = (import.meta.env ?? {}) as Partial<ImportMetaEnv>;

function clean(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

export const KLANG_URL: string = clean(env.VITE_KLANG_URL) ?? '../klang/';
export const SPOR_URL: string = clean(env.VITE_SPOR_URL) ?? '../spor/';

function currentHref(): string | undefined {
  return typeof location !== 'undefined' ? location.href : undefined;
}

/** Origin for en (ev. relativ) URL, eller null hvis den ikke kan tolkes. */
export function originOf(url: string, base: string | undefined = currentHref()): string | null {
  try {
    const o = new URL(url, base).origin;
    return o && o !== 'null' ? o : null;
  } catch {
    return null;
  }
}

/** Origins vi godtar meldinger fra: begge app-URL-ene + egen origin. */
export function allowedOrigins(base: string | undefined = currentHref()): string[] {
  const set = new Set<string>();
  for (const u of [KLANG_URL, SPOR_URL]) {
    const o = originOf(u, base);
    if (o) set.add(o);
  }
  if (base) {
    const own = originOf(base);
    if (own) set.add(own);
  }
  return [...set];
}
