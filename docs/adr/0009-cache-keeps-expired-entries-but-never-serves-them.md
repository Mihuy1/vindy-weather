# The backend cache keeps expired entries for conditional requests, but never serves them

MET Norway's terms ask clients to honour `If-Modified-Since`, and MET and NWS both answer it with 304. So the backend cache keeps an entry for 24 hours after its expiry, along with the source's `Last-Modified`. `fetchForecast` takes that previous version. On a 304 the adapter returns the previous forecast with a new expiry; sources without conditional requests (FMI, SMHI, Open-Meteo) ignore it. An expired entry is never returned on its own: when a source fails, the route still answers 502, and showing an old forecast labelled "updated X ago" is left to the app's own cached forecast. Requests for the same entry that arrive while a fetch is in flight wait for that fetch, rather than sending their own.

## Considered Options

- **Deleting entries at expiry:** every refresh downloads the whole forecast again, against MET's terms.
- **Serving an expired forecast when the source fails:** hides outages from the app and makes `expiresAt` meaningless.

## Consequences

- Adapters gain an optional previous-version argument, even those whose source can't use it.
- On the Cloudflare deployment the cache uses the Cache API, which Cloudflare documents as working on custom domains. Whether it works on `*.workers.dev` is unverified. If it doesn't, the Worker runs without a cache, and KV (1,000 writes a day on the free plan) is the fallback.
