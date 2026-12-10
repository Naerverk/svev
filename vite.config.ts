/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { licenseData, renderThirdPartyLicenses } from './scripts/third-party-licenses.ts'

const root = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Appene i repoet. Hver har `<app>/index.html` som inngang; startsiden er `index.html`. */
const APPS = ['klang', 'spor'] as const

/**
 * Base-sti for bygget.
 * - Standard './': relative stier, så samme dist/ virker både på rot-domene
 *   og under en understi (f.eks. GitHub Pages prosjekt-side /<repo>/).
 * - Sett BASE_PATH (f.eks. '/svev/' eller '/') for absolutte stier.
 *   Vi sørger for avsluttende skråstrek.
 */
function resolveBase(): string {
  const raw = process.env.BASE_PATH?.trim()
  if (!raw) return './'
  if (raw === '.' || raw === './') return './'
  return raw.endsWith('/') ? raw : `${raw}/`
}

/** Versjonen fra package.json, vises i «Om svev». */
const version: string = JSON.parse(readFileSync(root('./package.json'), 'utf8')).version

/**
 * Lisenser for svev og all tredjepartskode som følger med: `tredjepartslisenser.txt` (ren tekst) og
 * `lisenser.json` (vises i «Om svev») ved siden av hver side, så de kan hentes relativt. Serveres
 * også av utviklingsserveren.
 */
function licenses(): Plugin {
  const files = {
    'tredjepartslisenser.txt': { type: 'text/plain; charset=utf-8', body: renderThirdPartyLicenses },
    'lisenser.json': { type: 'application/json; charset=utf-8', body: () => JSON.stringify(licenseData()) },
  }
  return {
    name: 'svev-lisenser',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0].split('/').pop() as keyof typeof files | undefined
        const f = name ? files[name] : undefined
        if (!f) return next()
        res.setHeader('Content-Type', f.type)
        res.end(f.body())
      })
    },
    generateBundle() {
      for (const [name, f] of Object.entries(files)) {
        const source = f.body()
        for (const dir of ['', ...APPS.map((a) => `${a}/`)]) this.emitFile({ type: 'asset', fileName: `${dir}${name}`, source })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  root: root('./'),
  base: resolveBase(),
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [svelte({ configFile: root('./svelte.config.js') }), licenses()],
  build: {
    outDir: root('./dist'),
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        main: root('./index.html'),
        ...Object.fromEntries(APPS.map((a) => [a, root(`./${a}/index.html`)])),
      },
    },
  },
  test: {
    // Dekker også *.svelte.test.ts (runes kompileres av svelte-pluginen).
    include: ['src/**/*.{test,spec}.{ts,js}'],
    environment: 'node',
    passWithNoTests: true,
  },
})
