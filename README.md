# Vindy Weather

A simple, self-hostable weather app. You choose which official weather service your forecast comes from: FMI, SMHI, MET Norway, NWS, DWD (via Bright Sky), or Open-Meteo for places in a country with no national source.

It's one installable web app for iOS, Android and desktop, with a backend you can run on your own machine or on Cloudflare.

<p align="center">
  <img src="docs/screenshots/desktop-light.png" alt="Desktop layout with place tabs: Helsinki forecast from FMI with current conditions, two warnings, the 48-hour chart and the 10-day list" width="49%">
  <img src="docs/screenshots/desktop-dark.png" alt="Desktop layout in dark mode with the place sidebar, showing a warning pill on Helsinki" width="49%">
</p>

<p align="center">
  <img src="docs/screenshots/mobile-light.png" alt="Phone layout: Helsinki forecast with current conditions, warnings and hourly forecast" width="32%">
  <img src="docs/screenshots/mobile-dark.png" alt="Phone layout in dark mode" width="32%">
</p>

- Terms: [GLOSSARY.md](GLOSSARY.md)
- What it is and isn't: [docs/PRD.md](docs/PRD.md)
- How it's built: [docs/architecture.md](docs/architecture.md)
- Running your own copy: [docs/self-hosting.md](docs/self-hosting.md)

Status: all six sources give forecasts, and FMI, SMHI, MET Norway, NWS and DWD (via Bright Sky) also give official warnings. The web app has a phone layout with swipeable places and a larger-screen layout with place tabs or a place sidebar, a 48-hour chart and expandable days. Push notifications for warnings and the radar map come next ([PRD §7](docs/PRD.md)).

## Development

Needs Node 24 or later and pnpm (`npm install -g pnpm`).

```sh
pnpm install
cp .env.example .env   # set CONTACT
pnpm dev               # web app on http://localhost:5173, API on :8787
pnpm test
pnpm typecheck
pnpm bench             # parser speed, run after changing a parser
```

License: [MIT](LICENSE)
