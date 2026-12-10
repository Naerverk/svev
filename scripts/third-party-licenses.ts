// Lager lisensoversikten for all tredjepartskode som følger med i dist/ (tredjepartslisenser.txt).
// Går gjennom kjøretidsavhengighetene i package.json. Bygget feiler hvis en pakke mangler
// lisensfil.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Utviklingsavhengigheter som likevel havner i appen. Bare Sveltes kjøretid kompileres inn;
// avhengighetene til Svelte (kompilatoren) gjør det ikke, så de følges ikke.
const EXTRA = ['svelte']
const NO_RECURSE = new Set(['svelte'])

function findPackageDir(name: string, fromDir: string): string {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dir === dirname(dir)) throw new Error(`[lisenser] fant ikke pakken ${name}`)
  }
}

function licenseText(dir: string, name: string): string {
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f))
  if (!file) throw new Error(`[lisenser] ingen lisensfil for ${name} (${dir})`)
  return readFileSync(join(dir, file), 'utf8').trim()
}

interface LicenseEntry {
  key: string
  license: string
  text: string
}

export function collectThirdPartyLicenses(): LicenseEntry[] {
  const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const seen = new Map<string, LicenseEntry>()
  const queue: [string, string][] = [...Object.keys(own.dependencies ?? {}), ...EXTRA].map((name) => [name, root])
  while (queue.length) {
    const [name, from] = queue.shift()!
    if (name.startsWith('@types/')) continue
    const dir = findPackageDir(name, from)
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const key = `${pkg.name}@${pkg.version}`
    if (seen.has(key)) continue
    seen.set(key, { key, license: pkg.license ?? 'se teksten', text: licenseText(dir, key) })
    if (NO_RECURSE.has(name)) continue
    for (const dep of Object.keys(pkg.dependencies ?? {})) queue.push([dep, dir])
  }
  return [...seen.values()].sort((a, b) => a.key.localeCompare(b.key))
}

export function renderThirdPartyLicenses(): string {
  const header = [
    'svev – tredjepartsprogramvare',
    '',
    'svev er selv MIT-lisensiert (se LICENSE i kildekoden: https://github.com/Naerverk/svev).',
    'Appene inneholder følgende tredjepartspakker:',
    '- Svelte (kjøretiden kompileres inn i appen)',
    '- Fontene Inter, JetBrains Mono og Space Grotesk (SIL Open Font License 1.1), via fontsource (variable, latinsk tegnsett)',
    '',
  ]
  const body = collectThirdPartyLicenses().map(
    (e) => `${'='.repeat(78)}\n${e.key} – ${e.license}\n${'='.repeat(78)}\n\n${e.text}\n`,
  )
  return `${header.join('\n')}\n${body.join('\n')}`
}
