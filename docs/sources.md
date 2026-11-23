# Sources: research notes

> Facts checked 2026-11-23 against official docs, plus direct probes of the endpoints. "Probe" means verified by a live request that day. Items marked **Unverified** still need confirming.
> These are facts, not decisions. Which sources ship is decided in the PRD. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Summary

| Source | Coverage | Format | Key | CORS (web direct) | License | Warnings | Radar |
|---|---|---|---|---|---|---|---|
| FMI | Scandinavia and nearby | WFS 2.0 XML/GML only | No | Yes (`*`) | CC BY 4.0 | Yes (CAP) | Yes (WMS) |
| MET Norway | Global (best in the Nordics) | JSON | No, but identifying User-Agent required | Simple GET only, "under review" | NLOD 2.0 / CC BY 4.0 | Norway only | No (Nowcast is 2 h, Nordics) |
| SMHI (SNOW1g v1) | About lon -18…54, lat 50…75 | JSON | No | Yes (`*`) | CC BY 4.0 | Yes (CAP) | Yes |
| NWS | US only | GeoJSON | No, but User-Agent with contact details required | Yes (`*`) | Public domain / open | Yes | Separate NOAA map services |
| Open-Meteo | Global | JSON | No | Yes (`*`) | CC BY 4.0, **free tier non-commercial** | No | No |
| DWD | Germany-focused stations and models | Raw files (KMZ/XML, GRIB2, HDF5) | No | **No** | CC BY 4.0 | CAP files | RADOLAN files |

## FMI (Finnish Meteorological Institute)
- Edited point forecast: `fmi::forecast::edited::weather::scandinavia::point::*`. Out-of-area queries (e.g. New York) return an ExceptionReport. HARMONIE, MEPS and ECMWF point queries also exist.
- About 10 days of hourly forecast. Observations available. CAP warnings at alerts.fmi.fi. Radar via WMS.
- **XML/GML only, no JSON.** Point queries use `latlon=` or `place=`. https://en.ilmatieteenlaitos.fi/open-data-manual
- No API key since 2019. **Unverified:** current rate limits.
- License CC BY 4.0. https://en.ilmatieteenlaitos.fi/open-data-licence
- Gotcha: verbose XML is costly to parse on mobile, so converting it to JSON on a proxy helps.

## MET Norway (api.met.no)
- Locationforecast 2.0 is global with 9 days, JSON `/compact` or `/complete`, optional `altitude`.
- Nowcast 2.0: NO/SE/FI/DK only, 2 h ahead, updated every 5 min. MetAlerts: Norway only.
- **Terms of service** (https://api.met.no/doc/TermsOfService):
  - A unique identifying User-Agent is mandatory, otherwise 403.
  - Global limit of 20 req/s **across all installs combined**.
  - Must honour `Expires` / `If-Modified-Since`.
  - Coordinates at most 4 decimals (more gets 403).
  - Don't re-request faster than every 30 min (Nordics) or 3 h (elsewhere).
  - **Browsers and mobile apps "should not contact the API directly"; a caching proxy is recommended.**
- Attribution "Data from MET Norway". The app must not look like Yr/NRK/MET. https://api.met.no/doc/License

## SMHI
- **PMP3g v2 was retired on 31 Mar 2026.** Use **SNOW1g v1**. The docs at opendata.smhi.se/apidocs are stale. https://opendata.smhi.se/metfcst/snow1gv1/
- Endpoint: `/api/category/snow1g/version/1/geotype/point/lon/{lon}/lat/{lat}/data.json`. Schema: flat `data` object, time key `time`.
- About 10 days (84 steps). Area covers Helsinki and Berlin. `Cache-Control: max-age=3600`.
- Warnings (CAP) and radar are separate APIs.
- License CC BY 4.0. Credit SMHI and note any changes. Impact-based warnings have their own terms. Only documented APIs may be used. **Unverified:** rate limits.

## NWS (api.weather.gov)
- US only, grids of about 2.5 km. Getting a forecast takes two steps: `/points/{lat},{lon}`, then `/gridpoints/...`.
- Hourly and 12-hour-period forecasts (about 7 days, **unverified**), observations, `/alerts/active`. No radar images in this API.
- User-Agent with contact details required. API keys are planned. Rate limits are unpublished, and a shared proxy IP hits them more easily.
- "Open data, free to use for any purpose." https://www.weather.gov/documentation/services-web-api

## Open-Meteo
- Global, 1–25 km, blends regional models (MET Nordic, ICON-D2, …). Current, hourly, up to 16 days, 92 past days. No warnings or radar.
- Free tier: 600/min, 5k/h, 10k/day, 300k/month, **counted per IP**. https://open-meteo.com/en/terms
- **Non-commercial only** on the free tier. A free, ad-free app with optional donations qualifies.
- Attribution "Weather data by Open-Meteo.com", linked wherever the data is shown. https://open-meteo.com/en/licence
- Gotcha: a shared proxy concentrates all traffic on one IP. Calling directly from each device is better.

## DWD (Deutscher Wetterdienst)
- **No official point-forecast JSON API.** Only raw files: MOSMIX (KMZ/XML, nearest station), ICON GRIB2, CAP zips, RADOLAN HDF5. https://opendata.dwd.de/README.txt
- No CORS, so web clients need a backend.
- CC BY 4.0, DWD credited as the source. **Unverified:** exact attribution wording.
- Alternative: **Bright Sky** (https://brightsky.dev/), an unofficial third-party JSON wrapper with weather, alerts and radar. CORS `*`, free for all purposes. **Unverified:** its limits and SLA.

## Geocoding (location search)
- **Nominatim (OSMF):** at most 1 req/s across *all* app users, no autocomplete, identifying UA required. A proxy with caching is recommended. ODbL attribution. https://operations.osmfoundation.org/policies/nominatim/
- **Open-Meteo Geocoding:** GeoNames-based, prefix match from 3 characters (works for search-as-you-type), CORS `*`. Same non-commercial terms as the forecast API. **Unverified:** whether autocomplete use is explicitly allowed. https://open-meteo.com/en/docs/geocoding-api
- **Not verified:** Photon (komoot, OSM-based, autocomplete) and the free on-device geocoders from Apple (CLGeocoder/MapKit) and Android.

## Rain radar (for the post-v1 radar map)

> Checked 2026-11-23 with live requests. Target: MapLibre GL JS, current rain plus a loop of about the last 30 minutes.

| Source | Coverage | Steps / history | Format | CORS | Terms |
|---|---|---|---|---|---|
| RainViewer | Global | 10 min / 2 h | XYZ PNG tiles, **max zoom 7** on free tier | `*`, no key | **"Personal and educational use only"**, link attribution. Free tier cut on 2026-01-01 (no nowcast, one color scheme). https://www.rainviewer.com/api/transition-faq.html |
| FMI WMS | Finland | 5 min / 7 days | WMS 1.3.0, works in EPSG:3857 (`{bbox-epsg-3857}` source). Layers `Radar:suomi_dbz_eureffin`, `suomi_rr_eureffin` | `*` | CC BY 4.0. **Unverified:** WMS rate limits |
| SMHI | Sweden | 5 min / about 24 h | Single-frame PNG/GeoTIFF in SWEREF99, HDF5. **No tiles** | `*` | CC BY 4.0 |
| MET Norway Radar 2.0 | Nordics / Norway | 10 min / 3 h+ | RGB PNG, Lambert projection, no transparency. **Not usable as an overlay** | `*`, User-Agent required | NLOD / CC BY |
| NOAA ImageServer | USA | about 2 h | ArcGIS `exportImage`, EPSG:3857 | Allowed (echoes Origin) | Public domain |
| Iowa Environmental Mesonet | Contiguous US | 5 min, archived | **XYZ tiles**: `ridge::USCOMP-N0Q-YYYYMMDDHHMI` | `*`, no key | No published terms, "All rights reserved" ISU. **Unverified:** usage policy |
| EUMETNET OPERA (MeteoGate) | Europe, about 170 radars | 24 h rolling cache | ODIM HDF5. Needs a decode + reproject + tile pipeline | n/a | CC BY 4.0. **Unverified:** current endpoint |
| DWD WMS | Germany | 5 min / about 3 days, plus nowcast | WMS layer `Niederschlagsradar` | `*` | © DWD |

- Only RainViewer covers all four launch countries from one source, but it's blurry at city scale and its terms have tightened twice in about a year. Keep it behind an adapter.
- Sharp radar is easy in Finland (FMI WMS) and the US (IEM tiles). Sweden and Norway at high resolution need an offline tiling job, which can't run on Workers.
