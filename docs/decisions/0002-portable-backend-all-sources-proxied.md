# 0002: A portable backend, self-hosted first, with every source going through it

- Status: Accepted (2026-11-23)

## Context
- MET Norway's terms say apps shouldn't call it directly and ask for a caching proxy with an identifying User-Agent.
- FMI only returns XML.
- Open-Meteo and NWS limit requests per IP address, but with a handful of users that doesn't matter.
- The author wants to be able to run it on Cloudflare's free plan **or** on an old laptop.

## Decision
- **Every forecast, warnings and search request goes through our backend.** Only radar tiles (after v1) are loaded directly by the browser.
- The backend is a **runtime-agnostic Hono app**. It only uses small `Cache`, `Store` and `Scheduler` interfaces, and has two entry points: Node (`node.ts`) and Cloudflare Worker (`worker.ts`).
- **Main deployment: Docker Compose on the author's laptop**, storing data in SQLite. Cloudflare Workers is a supported alternative that CI builds.

## Consequences
- One code path for every source, caching for all of them, and the browser only talks to our own API.
- No 10 ms CPU limit when self-hosted, which removes the FMI XML risk.
- A few hundred lines of interface implementations for each runtime.
- If the app ever has many users, Open-Meteo and NWS can be switched to direct calls from the browser, because their adapters run there too.
