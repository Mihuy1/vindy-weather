# A portable backend that every source goes through

Every forecast, warning and place search goes through our own Hono backend, and it runs both in the self-hosted deployment (main) and the Cloudflare deployment. That's because MET Norway's terms ask for a caching proxy with an identifying User-Agent, FMI only returns XML, and the operator wants to run it on an old laptop or on Cloudflare's free plan. The backend uses only the `Cache`, `Store` and `Scheduler` interfaces, never Cloudflare APIs directly.

## Considered Options

- **Letting the browser call some sources directly (Open-Meteo, NWS, SMHI):** Open-Meteo and NWS limit requests per IP address, but at a handful of users one shared IP is nowhere near those limits. Direct calls would mean two code paths for no benefit. Revisit if usage grows: their adapters also run in the browser.
- **Cloudflare only:** simpler, but tied to Cloudflare, and the free plan's 10 ms CPU limit per request may be too tight for converting FMI's XML.
