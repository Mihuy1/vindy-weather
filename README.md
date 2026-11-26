# Vindy Weather

A free, ad-free weather app. You choose which official weather service your forecast comes from: FMI, SMHI, MET Norway, NWS, or Open-Meteo for places in a country with no national source.

It's one installable web app for iOS, Android and desktop, with a backend you can run on your own machine or on Cloudflare's free plan.

- Terms: [GLOSSARY.md](GLOSSARY.md)
- What it is and isn't: [docs/PRD.md](docs/PRD.md)
- How it's built: [docs/architecture.md](docs/architecture.md)
- Running your own copy: [docs/self-hosting.md](docs/self-hosting.md)

Status: early development. The FMI forecast route (`GET /api/forecast`) works; the other sources and the web app are still to come.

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
