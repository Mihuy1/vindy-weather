# Vindy Weather

A simple, self-hostable weather app. Each place starts with its national source when available (FMI, SMHI, MET Norway, NWS, DWD via Bright Sky or Met Éireann). Everywhere else, it starts with Open-Meteo. You can choose Open-Meteo for any place.

It's one installable web app for iOS, Android and desktop, with a backend you can run on your own machine or on Cloudflare.

<p align="center">
  <img src="docs/screenshots/desktop-light.png" alt="Desktop layout with place tabs: Helsinki forecast from FMI with current conditions, two warnings, the 48-hour chart and the 10-day list" width="49%">
  <img src="docs/screenshots/desktop-dark.png" alt="Desktop layout in dark mode with the place sidebar, showing official sources including Met Éireann and a warning pill on Helsinki" width="49%">
</p>

<p align="center">
  <img src="docs/screenshots/mobile-light.png" alt="Phone layout: Helsinki forecast with current conditions, warnings and hourly forecast" width="32%">
  <img src="docs/screenshots/mobile-dark.png" alt="Phone layout in dark mode" width="32%">
  <img src="docs/screenshots/mobile-radar.png" alt="Fullscreen radar map showing observed precipitation over Helsinki from FMI with playback controls and intensity legend" width="32%">
</p>

- Terms: [GLOSSARY.md](GLOSSARY.md)
- What it is and isn't: [docs/PRD.md](docs/PRD.md)
- How it's built: [docs/architecture.md](docs/architecture.md)
- Running your own copy: [docs/self-hosting.md](docs/self-hosting.md)

Status: all seven sources give forecasts, and FMI, SMHI, MET Norway, NWS, DWD (via Bright Sky), Met Éireann and Keskkonnaagentuur (Estonia, via MeteoAlarm) give official warnings. The web app comes in English, Finnish, Swedish and Norwegian Bokmål, with a phone layout of swipeable places, a larger-screen layout with place tabs or a place sidebar, a 48-hour chart, expandable days, and a radar map with a radar loop (FMI radar in Finland, LibreWXR elsewhere). Push notifications for warnings and choosable forecast layouts come next ([PRD §7](docs/PRD.md#7-next-planned)).

## Development

Needs Node 24 or later and pnpm (`npm install -g pnpm`).

```sh
pnpm install
cp .env.example .env                     # set CONTACT
pnpm dev                                 # web app on http://localhost:5173, API on :8787
pnpm test
pnpm lint
pnpm typecheck
pnpm bench                               # parser speed, run after changing a parser
pnpm --filter @vindy/api worker:dev      # run the Cloudflare Worker locally
pnpm --filter @vindy/api worker:check    # dry-run the Cloudflare Worker bundle, without boundary files
pnpm --filter @vindy/api boundaries:prepare   # fetch pinned boundary files for pnpm dev and pnpm start
pnpm --filter @vindy/api boundaries:check     # same warning lookups on Node and the Worker, run after pnpm build
```

License: [MIT](LICENSE)
