# Bidra til svev

Repo: [Naerverk/svev](https://github.com/Naerverk/svev).
Alle kan foreslå endringer med en fork og en pull request. Bare vedlikeholderne fletter inn og
publiserer. Bidrag gjennomgås når det er kapasitet; det er ingen lovnad om svartid eller om at et
forslag blir tatt inn. Ta gjerne større funksjoner opp i en issue før du begynner. Små rettelser
kan sendes direkte.

## Lokal utvikling

Bruk Node-versjonen i `.nvmrc`, kjør `npm ci` og `npm run dev`.
Hold pull requests små, og beskriv problemet, endringen og hvordan den er kontrollert.
Kjør `npm run check`, `npm test` og `npm run build` før du sender.
Legg til tester for feilrettinger, særlig i de rene funksjonene (`*-core.ts`, `dsp.ts`, `filter.ts`).

## Retningslinjer

- Appene skal fortsatt kjøre helt i nettleseren: ingen server, innlogging, sporing eller
  analyseverktøy. Nye nettverksforespørsler og nye avhengigheter må begrunnes.
- Lyd fra mikrofonen skal aldri forlate nettleseren.
- Teksten i appene er på norsk bokmål. Skriv kort og presist, for elever og lærere.
- Kontrollene skal kunne brukes med tastatur og på berøringsskjerm (minst 44 px).

## KI-verktøy

Prosjektet er utviklet med KI-assistanse, og bidrag laget med KI-verktøy er velkomne. Du er
likevel ansvarlig for det du sender: les gjennom koden, test den, og skriv i pull requesten at
KI er brukt.

Bidrag gis under prosjektets [MIT-lisens](LICENSE). Vær hensynsfull og hold diskusjonen til saken.
