# Personvern

**Kort fortalt:** svev samler ikke inn noe om deg. Lyden behandles bare i nettleseren på din
egen maskin.

## Lokal behandling

- klang lager lyden i nettleseren med Web Audio.
- spor leser mikrofonen bare når du trykker på startknappen og nettleseren har fått tillatelse.
  Lyden går inn i en ringbuffer i minnet (noen sekunder) og blir aldri lagret, lastet opp eller
  sendt noe sted.
- Når klang og spor er koblet, går signalet direkte mellom de to vinduene på din maskin
  (`postMessage`). Det passerer ingen server.
- «Lagre bilde» lager en PNG i nettleseren og laster den ned til din maskin.
- Det finnes ingen innlogging, informasjonskapsler, analyseverktøy, sporing eller reklame.

## Hva som lagres i nettleseren

| Lagring | Innhold |
| --- | --- |
| `localStorage` | Bare innstillinger: `svev.klang.v1`, `svev.klang.view.v1` og `svev.spor.v1` (kanaler, nivåer, visning, filter, valgt inngangsenhet). |
| Informasjonskapsler, IndexedDB, Cache Storage | Ingenting. |

Innstillingene kan slettes ved å tømme nettstedsdata for siden i nettleseren.

## Nettverkstrafikk

Den eneste trafikken er nedlasting av selve appen (HTML, JavaScript, CSS og fonter) fra samme
domene. Fontene ligger i appen; ingenting lastes fra Google eller andre tredjeparter.

## Eksterne lenker

Lenker til kildekoden og til Buy Me a Coffee er vanlige lenker. Ingenting lastes fra disse
tjenestene før du klikker.

## Hosting

Appene serveres som statiske filer fra Cloudflare Pages (svev.naerverk.no). Som alle nettservere kan verten registrere
tekniske data om forespørsler etter appens filer (IP-adresse, tidspunkt, nettleser). Verten får
aldri lyd eller innstillinger.
