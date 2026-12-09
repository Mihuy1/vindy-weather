# Warnings: national feeds are cached whole and filtered by point in core

FMI and SMHI publish warnings only as one feed for the whole country, about 700 KB of CAP XML from FMI and 43 KB of JSON from SMHI, each area with its own polygon. MET Norway and NWS answer for a single point. So warnings adapters come in two kinds. A **feed adapter** (FMI, SMHI) fetches the national feed once, parses it into the common warning format, and caches that whole parsed list under one key per source, shared by every place. Each `/api/warnings` request then runs a point-in-polygon check in core. A **point adapter** (MET Norway `metalerts/2.0/current.json?lat&lon`, NWS `/alerts/active?point=`) asks the source about the place's rounded coordinates and caches the answer per point. NWS has to be a point adapter: most of its alerts have no geometry, because they are issued for forecast zones that only NWS resolves.

Freshness uses one constant, `WARNINGS_MAX_AGE`, set to 10 minutes. It measures how long ago the backend fetched the warnings from the source (`fetchedAt`), not how old a cache entry is, so the server cache and the browser together never show warnings more than 10 minutes behind the source. SMHI's terms for warnings ask for at most 5 minutes and never more than 10. We chose 10, and changing the constant is all it takes to tighten it.

## Considered Options

- **Parse the national feed on every request:** simpler, but parsing about 700 KB of FMI XML per request would blow the Cloudflare free plan's 10 ms CPU budget, and every place would refetch the same feed.
- **Use point queries everywhere:** FMI and SMHI have none.
- **Ask MET and NWS for their national feeds too, for one code path:** NWS's feed is zone-based without geometry, and MET's point query is what its terms expect from a caching proxy.

## Consequences

- MeteoAlarm or DWD later will be feed adapters and reuse the same point-in-polygon code.
- The FMI feed parser gets a `pnpm bench` case. Before warnings merge, the parse and the point filter are checked once on a deployed Cloudflare Worker, because local `wrangler dev` doesn't enforce CPU limits.

## Update 2026-12-09: DWD is a point adapter

DWD's warnings come through Bright Sky's `/alerts?lat&lon`, which answers for the municipality a point is in (see [ADR 0004](0004-source-policy.md)'s update on wrappers). So DWD is a point adapter, cached per point like MET Norway and NWS, not a feed adapter as the consequences above expected.
