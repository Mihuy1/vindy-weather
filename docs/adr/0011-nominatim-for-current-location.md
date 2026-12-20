# Nominatim names the current location

> The planned [reverse lookup change](../architecture.md#reverse-route) in #149 revises rounding and name selection.

The current location needs a name and a country (the country picks its default source), but the device gives only coordinates, and Open-Meteo's geocoding can't look up a place from coordinates. The backend's `/api/reverse` route asks OpenStreetMap's Nominatim, with coordinates rounded to about 1 km and cached for 30 days. The time zone comes from the device. Nominatim is a second geocoding service next to Open-Meteo, chosen because it's free and its policy allows user-triggered lookups through a caching proxy.

## Considered Options

- **Country borders bundled in core:** no network and no third party, but a few hundred KB of map data and no place name, so the current location would just say "Current location".
- **BigDataCloud's free client-side API:** the browser would call a third party directly, which breaks [ADR 0002](0002-portable-backend-all-sources-proxied.md).
- **A bundled time zone lookup** (e.g. `tz-lookup`): more correct than the device's time zone when the device hasn't caught up, but rarely matters for the place the device is in. Can be added later.

## Consequences

- The public Nominatim server can block an instance or ask it to stop. `NOMINATIM_URL` lets the operator switch to their own server or turn the route off, and the app then hides "Use my location".
