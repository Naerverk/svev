# svev

[![Laget med KI](https://img.shields.io/badge/laget%20med-KI-8A2BE2)](#ki-assistert-utvikling)
[![Svelte](https://img.shields.io/badge/Svelte%205-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![Lisens: MIT](https://img.shields.io/badge/lisens-MIT-yellow)](LICENSE)

> [!NOTE]
> **KI-assistert.** Koden og dokumentasjonen i dette repoet er i hovedsak skrevet med
> KI-verktøyet Claude Code (Anthropic), styrt, gjennomgått og testet av et menneske. Les mer under
> [KI-assistert utvikling](#ki-assistert-utvikling).

**svev** er små nettapper for å lære om lydbølger i klasserommet. Alt kjører i nettleseren:
ingen server, ingen innlogging, ingen sporing. svev er et [nærverk](https://naerverk.no)-prosjekt.

- **svev·klang** – signalgenerator med fire kanaler og master. Bølgeformer, svevning, fase og
  invertering, akkorder (også med ren stemming), instrumentklanger og aliasing.
- **svev·spor** – oscilloskop i eget vindu. Viser lyd fra mikrofonen og/eller fra klang, med
  trigger, AUTO, filter, måleverdier, tuner, markører og spekter.

Appene kan kobles sammen: trykk **Start spor** i klang (eller **Start klang** i spor), så sender
klang signalet sitt direkte til spor-vinduet.

Bruk appene på [svev.naerverk.no](https://svev.naerverk.no):
[klang](https://svev.naerverk.no/klang/) og [spor](https://svev.naerverk.no/spor/).

Laget for Chrome og Edge på Mac og PC. Safari skal også fungere.

## Funksjoner

**klang**
- Fire kanaler med sinus, firkant, sagtann, trekant og støy, nivå, mute/solo, fase og invertering.
- Naiv (ikke båndbegrenset) bølgeform som viser aliasing.
- Forhåndsvalg (svevning, oktav, firkant som sum av sinuser, hørselstest, aliasing), akkorder og
  instrumentklanger på valgfri grunntone.
- Live-visning av summen og hver kanal, beregnet eller målt.
- «Bare til spor»: lyden går til spor uten å spilles i høyttaleren.

**spor**
- Kilde: mikrofon, klang eller begge, med egen gain og lavpass/høypass per kilde.
- Trigger, AUTO, HOLD, tid/rute og Y-skala som på et oscilloskop.
- Måleverdier: frekvens, periode, topp–topp, nivå og **tuner** (tone og avvik i cent).
- Spekter (FFT) med overtonemarkører, måle-markører og «Lagre bilde».

## Kom i gang

Krever Node.js 20.19 eller nyere (se `.nvmrc`).

```sh
npm ci
npm run dev
```

Åpne <http://localhost:5173/klang/> og <http://localhost:5173/spor/>.

| Script | Hva |
|---|---|
| `npm run dev` | Utviklingsserver |
| `npm run build` | Startside og begge apper i `dist/` (`/`, `/klang/`, `/spor/`) |
| `npm run preview` | Server `dist/` lokalt |
| `npm run check` | Typesjekk |
| `npm test` | Tester (Vitest) |

Arkitekturen er beskrevet i [docs/arkitektur.md](docs/arkitektur.md).

## Konfigurasjon

Verdiene bakes inn ved bygging og er ikke hemmelige. Se `.env.example`.

| Variabel | Beskrivelse |
|---|---|
| `VITE_KLANG_URL`, `VITE_SPOR_URL` | Adressene appene bruker for å finne hverandre. Tom = `../klang/` og `../spor/` (samme domene, standard). Trengs bare hvis appene ligger på hvert sitt domene. |
| `BASE_PATH` | Base-sti, f.eks. `/` eller `/svev/`. Skallvariabel, ikke `.env`. Standard er relative stier. |

## Publisering

Startsiden og appene publiseres som ett Cloudflare Pages-prosjekt, `svev`, av
`.github/workflows/deploy-cloudflare.yml`. Produksjon er <https://svev.naerverk.no>.

- push til `main` → testes og publiseres til produksjon
- pull request fra samme repo → forhåndsvisning (PR-er fra forks testes, men publiseres ikke)

Nødvendige secrets i GitHub: `CLOUDFLARE_API_TOKEN` (Cloudflare Pages · Edit) og
`CLOUDFLARE_ACCOUNT_ID`. Uten dem hoppes publiseringen over. Prosjektet opprettes én gang med
`npx wrangler pages project create svev --production-branch main`, og domenet kobles under
*Custom domains* i Cloudflare.

`public/_headers` lar nettleseren beholde filene i `/assets/` i ett år (navnene har
innholdshash). `dist/` er statiske filer og kan også serveres av andre verter med HTTPS
(mikrofonen krever HTTPS eller `localhost`).

## Personvern og sikkerhet

Mikrofonlyden forlater aldri nettleseren, og bare innstillinger lagres (i `localStorage`). Se
[PRIVACY.md](PRIVACY.md) og [SECURITY.md](SECURITY.md).

## KI-assistert utvikling

svev er utviklet med KI-assistanse. Ideen, kravene og de pedagogiske valgene er menneskelige; det
meste av koden, testene og dokumentasjonen er skrevet av Claude Code etter instruksjoner, og
deretter gjennomgått, prøvd i nettleseren og justert. Commits med KI-bidrag er merket med
`Co-Authored-By`.

Det betyr at koden kan ha feil som ikke er oppdaget. Den har automatiske tester for logikken
(lydmatte, tilstand, filter, måling, kobling), men bruk vanlig skjønn, og meld gjerne fra om feil.
Se [CONTRIBUTING.md](CONTRIBUTING.md) om bidrag laget med KI.

## Lisens

[MIT](LICENSE). Lisensene for tredjepartskode som følger med appene (Svelte og fontene Inter,
JetBrains Mono og Space Grotesk under SIL OFL 1.1) samles ved bygging i
`dist/tredjepartslisenser.txt`.

## Kontakt

[jens@naerverk.no](mailto:jens@naerverk.no), eller lag en issue her på GitHub.

## Støtt prosjektet

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?logo=buymeacoffee&logoColor=black)](https://www.buymeacoffee.com/jenslien)
