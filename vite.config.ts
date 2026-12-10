/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { renderThirdPartyLicenses } from './scripts/third-party-licenses.ts'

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
 * Lisenstekster for all tredjepartskode som følger med appen: `tredjepartslisenser.txt` ved siden av
 * hver app-side (så «Om svev» kan lenke relativt), og serveres også av utviklingsserveren.
 */
function thirdPartyLicenses(): Plugin {
  const FILE = 'tredjepartslisenser.txt'
  return {
    name: 'svev-tredjepartslisenser',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.split('?')[0].endsWith(`/${FILE}`)) return next()
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(renderThirdPartyLicenses())
      })
    },
    generateBundle() {
      const source = renderThirdPartyLicenses()
      for (const dir of ['', ...APPS.map((a) => `${a}/`)]) {
        this.emitFile({ type: 'asset', fileName: `${dir}${FILE}`, source })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  root: root('./'),
  base: resolveBase(),
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [svelte({ configFile: root('./svelte.config.js') }), thirdPartyLicenses()],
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
