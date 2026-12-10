# Sikkerhet

svev er statiske nettsider uten server, innlogging eller lagring utenfor nettleseren. De viktigste
sikkerhetsegenskapene er:

- **Mikrofon:** brukes bare etter et klikk og nettleserens egen tillatelse, og lyden forlater
  aldri nettleseren. Mikrofonen krever HTTPS (eller `localhost`).
- **Koblingen klang ↔ spor:** begge sider godtar bare meldinger fra kjente origins
  (`VITE_KLANG_URL`, `VITE_SPOR_URL` og sin egen) og fra vinduet de er koblet til. Etter
  håndtrykket sendes det aldri med `targetOrigin '*'`. Se `src/lib/link/`.
- **Ingen tredjeparter:** fontene og all kode ligger i appen.

## Rapportere en sårbarhet

Rapporter sårbarheter privat via **Report a vulnerability** under
[Security](https://github.com/Naerverk/svev/security), eller på e-post til
[jens@naerverk.no](mailto:jens@naerverk.no), ikke som en åpen issue.
