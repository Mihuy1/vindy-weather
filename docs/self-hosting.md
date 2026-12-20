# Self-hosting

> The project ships an app that serves plain HTTP inside its container. **How it's exposed is up to the operator.** These are recipes, not part of the product.

## Requirements

- Any machine that stays on, such as an old laptop or a Raspberry Pi. Turn off sleep when the lid is closed.
- Docker with Docker Compose.
- **HTTPS in front of it.** Installing the app to the home screen, offline support, current location and push notifications only work over HTTPS.

## Run

```sh
cp .env.example .env     # set CONTACT (required) — see below
docker compose up -d
```

- `CONTACT` is **required**. MET Norway and NWS need a User-Agent header with the contact details of the operator of that instance, so use your own email address or a URL. The server refuses to start without it.
- The build downloads the [boundary files](boundary-tiles.md#packaging) pinned in the version you're building, including the Irish counties and MeteoAlarm warning regions, and checks them. It stops if one is missing or damaged. The running container doesn't need GitHub.
- Data (the cache, plus push subscriptions after v1) is stored in a single SQLite file in the mounted `./data` folder. Back it up by copying that file.

To update, or to roll back to an earlier version, check out the version you want and rebuild:

```sh
git checkout <version>
docker compose up -d --build
```

For a clean build, move any `.tar` files from `packages/core/boundary-cache/` to a backup folder outside the checkout, then run `docker compose build --no-cache` before starting the container. Docker copies that folder from the host even when layer caching is disabled. With an empty archive cache, the build downloads and verifies each pinned GitHub Release again.

## Exposing it

| Goal | Recipe | Cost |
|---|---|---|
| Only my own devices | **Tailscale `serve`**: install Tailscale on the server and your phone, run `tailscale serve --bg <port>`, then open `https://<machine>.<tailnet>.ts.net` | $0 |
| Public link, no domain | **Tailscale Funnel**: `tailscale funnel --bg <port>` | $0 |
| Public link, own domain | **Cloudflare Tunnel** (named tunnel) | about €10/yr for a domain |
| Behind your own reverse proxy | **Caddy** with automatic HTTPS, with ports forwarded on your router | domain + your time |

The free Cloudflare "quick tunnel" address changes every time it restarts, which breaks an installed app, so don't use it here.

## Alternative: Cloudflare Workers

The same app also deploys as a single Cloudflare Worker, with no machine needed. See [architecture.md](architecture.md#deployment). Set `CONTACT` as a Worker variable or secret.

```sh
pnpm build                                                  # build the web app assets
pnpm --filter @vindy/api exec wrangler secret put CONTACT   # once (or set as a Worker variable)
pnpm --filter @vindy/api exec wrangler deploy               # deploy or update the Worker
```

Run `pnpm build` before every deploy. `wrangler deploy` then adds the pinned boundary files to the built web app and stops if one is missing or damaged. Verified downloads are kept in `packages/core/boundary-cache/`. For a clean build, delete the `.tar` files there first. To roll back, check out the earlier version and run `pnpm install`, `pnpm build` and the deploy command again.
