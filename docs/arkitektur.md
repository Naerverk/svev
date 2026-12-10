# Arkitektur

svev består av to statiske nettapper som deler kode: **klang** (signalgenerator) og **spor**
(oscilloskop). Alt kjører i nettleseren med Web Audio. Det finnes ingen server.

```
src/
  apps/klang/   App.svelte + main.ts (eneste sted som importerer mixer-storen)
  apps/spor/    App.svelte + main.ts (eneste sted som importerer spor-storen)
  lib/audio/    lydmotor for klang, typer og rene matte-funksjoner
  lib/state/    klangs tilstand: ren kjerne (mixer-core.ts) + runes-store (mixer.svelte.ts)
  lib/capture/  AudioWorklet som henter mono-blokker, RingBuffer
  lib/link/     koblingen klang ↔ spor (postMessage)
  lib/scope/    spors logikk: kilder, filter, trigger, måling, FFT, tuner
  lib/ui/       presentasjonskomponenter, designtokens og fonter
```

Mønsteret er det samme i begge appene: en **ren kjerne** (`*-core.ts`, vanlige funksjoner som
muterer et tilstandsobjekt og testes direkte) og en **store** med Svelte 5-runes som kaller
kjernen, lagrer i `localStorage` og styrer lyden. Komponentene i `lib/ui/` får bare props og
callbacks. Canvas tegnes i egne `requestAnimationFrame`-løkker som leser data direkte, aldri via
Svelte-reaktivitet per bilde.

## klang

**Lydgraf** (`lib/audio/engine.ts`):

```
kanal: OscillatorNode (PeriodicWave, 256 harmoniske) | støybuffer | naiv worklet
       → fade-gain → nivå-gain (negativ ved invertering) → kanal-AnalyserNode
                                                          ↘
sumBus → sumAnalyser → master-gain → limiter (DynamicsCompressor) → høyttaler-gain → høyttaler
   ↘ (opptak til spor, før master)
```

- Alle endringer går via `setTargetAtTime(…, 0.01)`, så det ikke klikker.
- **Fase:** alle kanaler regnes mot en felles fasereferanse `t0`. «Synk fase» starter alle
  oscillatorene på nytt samtidig (30 ms fram i tid). Etter en frekvensendring låses fasen på nytt
  når brukeren har sluppet (150 ms).
- **Naiv bølgeform** (`naive-osc.worklet.ts`) regner samplene rett fra fasen uten
  båndbegrensning, så aliasing blir hørbar og synlig. Den er faselåst til samme `t0`.
- **Høyttaler av** («Bare til spor») demper bare utgangen. spor får signalet fra `sumBus`, før
  master, og påvirkes ikke av master-nivå eller høyttaler.
- **Forhåndsvalg, akkorder og instrumenter** er rene funksjoner i `mixer-core.ts`. Ren stemming
  bruker heltallsforhold fra grunntonen; instrumenter er sett av deltoner (faktor og nivå).

## Koblingen klang ↔ spor

`lib/link/` bruker `window.open` og `postMessage`. Appene ligger på samme domene, men koblingen
virker også om de ligger på hver sin origin.

- Den ene appen åpner den andre (`Start spor` / `Start klang`). Den som blir åpnet, ser
  `window.opener` og sender `hello`; den andre svarer `hello-ack`.
- Begge sider godtar bare meldinger fra kjente origins (`VITE_KLANG_URL`, `VITE_SPOR_URL` og sin
  egen) og fra motpartens vindu. Etter håndtrykket sendes det aldri med `targetOrigin '*'`.
- `ping` hvert sekund; frakoblet etter 3 s uten meldinger.
- klang sender summen som `Float32Array`-blokker på 1024 sampler (overført, ikke kopiert) og en
  kort infotekst. spor teller tapte blokker.

Alle meldinger har `svev: 1` og `type`: `hello`, `hello-ack`, `ping`, `samples`, `info`, `bye`.

## spor

- **Kilder** (`sources.ts`): mikrofon (`getUserMedia` uten ekkokansellering, støydemping og
  automatisk nivå) og klang (fra koblingen). Begge fyller en ringbuffer på noen sekunder.
- **Filter** (`filter.ts`): lavpass/høypass per kilde, Butterworth-biquad (RBJ) med 12 eller 24
  dB/oktav. Filteret brukes når samplene kommer inn, så alt annet ser det filtrerte signalet.
- **Trigger** med hysterese og brøkdels-sample-posisjon; **AUTO** finner perioden med
  autokorrelasjon og velger tid/rute, gain og triggernivå.
- **Måling** (`dsp.ts`): grunnfrekvens med McLeods metode (NSDF via FFT) og en oktavvakt som
  kontrollerer mot spekteret; topp–topp, RMS og toppnivå.
- **Tuner** (`note.ts`): frekvens → nærmeste tone (norske navn, B = B♭, H = B) og avvik i cent,
  med valgbar A4 og hysterese.
- **Spekter**: radix-2 FFT (16384 punkter) med Hann-vindu, valgfritt effektgjennomsnitt («Snitt»),
  overtonemarkører og referansekurver (`harmonics.ts`).

## Lagring

Bare innstillinger lagres, i nettleserens `localStorage`:

| Nøkkel | Innhold |
|---|---|
| `svev.klang.v1` | kanaler, master, valgt forhåndsvalg/akkord/instrument |
| `svev.klang.view.v1` | tidsvindu, Y-zoom, skjulte spor |
| `svev.spor.v1` | kilder, gain, tid/rute, trigger, filter, visning, tunerens A4, snitt i spekteret |

Nye felt legges alltid til som valgfrie, så gamle lagrede data kan lastes. Ugyldige verdier
erstattes med standardverdier.

## Bygg

`vite.config.ts` bygger startsiden og begge appene til én `dist/` (`/`, `/klang/`, `/spor/`), som
publiseres til svev.naerverk.no. Bygget legger også ved `tredjepartslisenser.txt`
(`scripts/third-party-licenses.ts`) ved siden av hver side.
