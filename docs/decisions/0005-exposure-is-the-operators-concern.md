# 0005: Network exposure is up to whoever runs a copy

- Status: Accepted (2026-11-23)

## Decision
- The app serves plain HTTP inside its container and ships **no built-in tunnel or exposure setup**. HTTPS and how the app is reached are up to whoever runs it, and [self-hosting.md](../self-hosting.md) gives recipes.
- The author's setup is private **Tailscale `serve`**.
- A **`CONTACT` setting is required** for the User-Agent that MET Norway and NWS ask for, and the server refuses to start without it. The code never contains anyone's contact details.

## Consequences
- Anyone can run their own copy and choose how it's reached: Tailscale, Funnel, Cloudflare Tunnel, Caddy or Workers.
- Public instances get no rate limiting in v1.
