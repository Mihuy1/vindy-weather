# Sources: research notes

> Facts checked 2026-11-23 against official docs, plus direct probes of the endpoints. "Probe" means verified by a live request that day. Items marked **Unverified** still need confirming.
> These are facts, not decisions. Which sources ship is decided in the PRD. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Summary

| Source | Coverage | Format | Key | CORS (web direct) | License | Warnings | Radar |
|---|---|---|---|---|---|---|---|
| FMI | Nordics, Baltics and nearby, irregular | WFS 2.0 XML/GML only | No | Yes (`*`) | CC BY 4.0 | Yes (CAP) | Yes (WMS) |
| MET Norway | Global (best in the Nordics) | JSON | No, but identifying User-Agent required | Simple GET only, "under review" | NLOD 2.0 / CC BY 4.0 | Norway only | No (Nowcast is 2 h, Nordics) |
| SMHI (SNOW1g v1) | Irregular shape within lon -18.1…54.2, lat 49.8…75.2 | JSON | No | Yes (`*`) | CC BY 4.0 | Yes (CAP) | Yes |
| NWS | US and territories (PR, GU confirmed) | GeoJSON | No, but User-Agent with contact details required | Yes (`*`) | Public domain / open | Yes | Separate NOAA map services |
| Open-Meteo | Global | JSON | No | Yes (`*`) | CC BY 4.0, **free tier non-commercial** | No | No |
| DWD | Germany-focused stations and models | Raw files (KMZ/XML, GRIB2, HDF5) | No | **No** | CC BY 4.0 | CAP files | RADOLAN files |

## Warnings (probe, 2026-11-26)

| Source | Endpoint | Point query? | Level | Languages | Notes |
|---|---|---|---|---|---|
| FMI | `https://alerts.fmi.fi/cap/feed/atom_en-GB.xml` (also `fi-FI`, `sv-FI`) | No: national Atom feed, about 700 KB, each entry an inline CAP 1.2 alert with `<polygon>` areas (lat,lon pairs) | Colour in the title ("Yellow …"), CAP `severity` | fi, sv, en in every entry | 0–5 days ahead. Includes sea-area wind warnings and traffic weather. `cache-control: no-cache`, `ETag` and `Last-Modified`. Updates carry CAP `references`. CC BY 4.0 |
| SMHI | `https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json` | No: national JSON, about 43 KB, each `warningAreas[].area` a GeoJSON Feature | `warningLevel.code`: `MESSAGE`, yellow, orange, red | sv, en | `MESSAGE` covers notices like months-long water shortage. Own licence terms, below |
| MET Norway | `https://api.met.no/weatherapi/metalerts/2.0/current.json?lat&lon&lang=en` | Yes | `awareness_level` "2; yellow; Moderate", `riskMatrixColor` | no, en | `geographicDomain` land or marine. Same User-Agent rules as Locationforecast. `Expires` about 3 min |
| NWS | `https://api.weather.gov/alerts/active?point=lat,lon` | Yes, and needed: 684 of 708 active alerts had no geometry (zone-based) | `severity` Minor / Moderate / Severe / Extreme, no colours | en | Includes watches, advisories and statements, many marine (Small Craft Advisory was 248 of 708) |

**FMI's feed in detail** (saved response, 2026-11-26): 4 alerts, 705 KB. Each alert has three `<info>` blocks (fi-FI, sv-FI, en-GB) with the same times and areas. The level is a `<parameter>` with `valueName` `color`. Every `<area>` (a municipality, a region such as Ostrobothnia, or a sea area such as The Quark) has its own `areaDesc` and one or more `<polygon>`s, 49 English areas and 10,749 points in all. No `<instruction>` was present. Each `<info>` has an `<eventCode>` such as `trafficWeather` or `seaWind`. Sea-area polygons are coarse near the coast: Hanko (59.8236, 22.9681) and Kaskinen (62.3844, 21.2231) fall inside a sea area's polygon, while Helsinki, Pori, Rauma, Turku and Kotka do not. So the FMI adapter drops every alert whose event code starts with `sea` (`seaWind` and the other sea-area codes): the point-in-polygon check alone would show sea warnings to coastal places on land, which PRD §6 and spec #57 rule out.

**SMHI's feed in detail** (saved response, 2026-11-26): 8 warnings, 43 KB, all `MESSAGE` (risk of water shortage in eight counties), so the yellow and orange test cases are an edited copy (see `packages/core/fixtures/smhi-warnings/README.md`). Each warning area has `approximateStart`, `published`, an `approximateEnd` unless it runs until further notice, `areaName` (only `sv` in practice), `affectedAreas` with English county or sea district names, and a GeoJSON Feature (`Polygon` or `MultiPolygon`, `[lon, lat]`). SMHI's documented events include the marine `WIND_SEA` and `ICE_ACCRETION` (issued for sea districts and Lake Vänern) and `LOW_SEA_LEVEL`, which the adapter drops, and `HIGH_SEALEVEL`, which it keeps because it is about coastal flooding. English warnings page: https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories

**SMHI's terms for warnings and messages** (PDF "Villkor för konsekvensbaserade vädervarningar och meddelanden", in force October 2021, linked from https://www.smhi.se/data/om-smhis-data/villkor-for-anvandning): free use, commercial included, no registration. The information **must not be changed**, and the source must always be named. **The time of delivery must always be shown.** Delivery must be real time: **at most 5 minutes behind SMHI, never more than 10.** Re-users are asked to show the original timestamp and the notice "Tidskillnad mellan denna websida/tjänst och SMHI.se kan förekomma. För varningar i realtid … hänvisas till www.smhi.se". Own warning symbols must use yellow, orange and red for those levels.

## FMI (Finnish Meteorological Institute)
- Edited point forecast: `fmi::forecast::edited::weather::scandinavia::point::*`, edited by meteorologists. HARMONIE, MEPS and ECMWF point queries also exist.
- Hourly forecast for about 9.4 days (probe): after the last forecast hour every value is `NaN`. Without an `endtime` the query returns only 72 hours, and a very late `endtime` returns thousands of `NaN` rows, so ask for a fixed span (Vindy asks for 12 days). Observations available. CAP warnings at alerts.fmi.fi. Radar via WMS.
- **XML/GML only, no JSON.** Point queries use `latlon=` or `place=`. https://en.ilmatieteenlaitos.fi/open-data-manual
- No API key since 2019.
- License CC BY 4.0. https://en.ilmatieteenlaitos.fi/open-data-licence
- `access-control-allow-origin: *` (probe).

### Formats and sizes (probe)
- The same stored query comes in several formats. For the full forecast at one point:

  | Format | Size | Notes |
  |---|---|---|
  | `simple` (`…::point::simple`) | about 2.2 MB | One XML element per parameter per hour. |
  | `multipointcoverage` (`…::point::multipointcoverage`) | about 42 KB | Values as space-separated rows in one block. Includes the place name and time zone. |

- Times are UTC.
- A start time in the past works, so a request can start at the beginning of the current hour.
- `multipointcoverage` doesn't report elevation. The requested coordinates are echoed back as given: the forecast is interpolated to that point, not snapped to a grid point.
- Parsing cost: fast-xml-parser took about 39 ms on the full `simple` response, against about 1 ms for a small hand-written scanner. Relevant because the Cloudflare Workers free plan allows 10 ms of CPU per request.

### SmartSymbol
- FMI's current source symbol is `SmartSymbol`, which replaces the older `WeatherSymbol3`. Code tables: https://www.ilmatieteenlaitos.fi/latauspalvelun-pikaohje and https://github.com/fmidev/opendata-resources/blob/master/symbols/SmartSymbol/README.md
- **Day/night rule:** when the sun is below the horizon, FMI adds 100 to the code. FMI does this itself, so a client must not add it again.
- The code tables list a night version only for some codes (below), but live responses on 2026-11-23 also contained 107, 109, 111, 117, 127, 137, 138, 147, 157 and 158. In practice every code can come with +100.
- Codes (day / night):

  | Day | Night | Meaning |
  |---|---|---|
  | 1 | 101 | Clear |
  | 2 | 102 | Mostly clear |
  | 4 | 104 | Partly cloudy |
  | 6 | 106 | Mostly cloudy |
  | 7 | – | Overcast |
  | 9 | – | Fog |
  | 11 | – | Drizzle |
  | 14 | – | Freezing drizzle |
  | 17 | – | Freezing rain |
  | 21 | 121 | Isolated showers |
  | 24 | 124 | Scattered showers |
  | 27 | – | Showers |
  | 31, 32, 33 | 131, 132, 133 | Partly cloudy, periods of light / moderate / heavy rain |
  | 34, 35, 36 | 134, 135, 136 | Mostly cloudy, periods of light / moderate / heavy rain |
  | 37, 38, 39 | – | Light / moderate / heavy rain |
  | 41, 42, 43 | 141, 142, 143 | Isolated light / moderate / heavy sleet showers |
  | 44, 45, 46 | 144, 145, 146 | Scattered light / moderate / heavy sleet showers |
  | 47, 48, 49 | – (148, see below) | Light / moderate / heavy sleet |
  | 51, 52, 53 | 151, 152, 153 | Isolated light / moderate / heavy snow showers |
  | 54, 55, 56 | 154, 155, 156 | Scattered light / moderate / heavy snow showers |
  | 57, 58, 59 | – | Light / moderate / heavy snowfall |
  | 61, 64 | 161, 164 | Isolated / scattered hail showers |
  | 67 | – | Hail showers |
  | 71, 74 | 171, 174 | Isolated / scattered thundershowers |
  | 77 | – (177, see below) | Thundershowers |

- **Unverified:** whether 148 and 177 occur. The two tables disagree, and neither appeared in the saved responses. Given the codes above, they very likely do.

### Coverage (probe)
- Irregular, not a rectangle. Covered points: Finland, Tallinn, Oslo, Stockholm, Copenhagen, Minsk and northern Germany. Not covered: Berlin, Iceland, Svalbard.
- Riga, Vilnius and an open-sea point between Gotland and Bornholm (55.5, 17.0) are covered (saved responses, 2026-11-23). For the sea point FMI gives an empty country.
- **Unverified:** whether every edge of Sweden and Norway is covered.
- **Out-of-coverage response:** HTTP 400 with an OWS ExceptionReport, exception code `OperationParsingFailed` and the text "No data available" (e.g. New York). FMI uses the same exception code for bad parameters, so only the "No data available" text tells them apart.

### Freshness (probe)
- Response headers: `cache-control: max-age=21600` (6 hours). No `ETag`.
- The edited forecast is updated twice a day, but its first roughly 9 hours come from FMI's nowcast and appear to be regenerated about hourly.
- So the 6-hour header is much longer than how often the start of the forecast changes. Vindy caps every expiry at one hour.
- A `starttime` 25 hours in the past returns FMI's forecast values for those past hours (checked 2026-11-23), which Vindy uses so today's daily row covers the whole day.

### Rate limits (probe)
- From the response headers: 1000 requests per 5 minutes and 50,000 per day. **Unverified:** whether they count per IP.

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

### Locationforecast in practice (probe, 2026-11-23 / 2026-11-24)
- The first interval is the current, already-started hour. Nordic points (Oslo, Tromsø, Helsinki): 53–55 one-hour intervals, then 31 six-hour intervals, followed by one trailing entry containing only `instant` values (no `next_1_hours` or `next_6_hours`), about 9.75 days in all. Elsewhere (New York): 61–65 one-hour intervals, then 26 six-hour intervals, plus one trailing `instant`-only entry. The Nordic forecast is updated hourly.
- `/complete` adds `apparent_air_temperature` globally (present in both Nordic and New York live responses, though **not in MET's data-model docs**), gusts (`wind_speed_of_gust`, Nordic points on one-hour intervals only; absent in New York), percentiles and `probability_of_precipitation` (Nordics only; absent in New York). `next_6_hours` has `air_temperature_max/min` (not used by Vindy, see ADR 0008). Sizes: `/complete` about 90 KB (5.7 KB gzipped) in the Nordics, about 64 KB in New York; `/compact` about 38 KB (2.4 KB).
- Headers: `Expires` about 30 minutes after `Last-Modified`. No `Cache-Control` or `ETag`. **`If-Modified-Since` gets a 304.**
- 5-decimal coordinates returned 200 (rounded), despite the terms saying 403. Vindy rounds anyway. Out-of-range latitude or longitude gets 400. Poles and open sea return forecasts.
- `symbol_code`: 41 base codes (official legend: https://github.com/metno/weathericons `weather/legend.csv`). Sky and shower codes carry `_day`, `_night` or `_polartwilight` suffixes; `_night` and `_polartwilight` mean no daylight and `_day` means daylight. Codes without a suffix (`cloudy`, `fog`, `rain`, `snow`…) say nothing about daylight, so Vindy takes it from `isDaylight`. Every precipitation type has an `…andthunder` variant, all of which map to `thundershowers`. Two codes carry an official typo: `lightssleetshowersandthunder` and `lightssnowshowersandthunder`. No drizzle, freezing or hail codes.

| Base `symbol_code` | Variants | Condition |
|---|---|---|
| `clearsky` | `_day`, `_night`, `_polartwilight` | `clear` |
| `fair` | `_day`, `_night`, `_polartwilight` | `mostly-clear` |
| `partlycloudy` | `_day`, `_night`, `_polartwilight` | `partly-cloudy` |
| `cloudy` | none | `overcast` |
| `fog` | none | `fog` |
| `lightrainshowers` / `rainshowers` / `heavyrainshowers` | `_day`, `_night`, `_polartwilight` | `light-rain-showers` / `rain-showers` / `heavy-rain-showers` |
| `lightsleetshowers` / `sleetshowers` / `heavysleetshowers` | `_day`, `_night`, `_polartwilight` | `light-sleet-showers` / `sleet-showers` / `heavy-sleet-showers` |
| `lightsnowshowers` / `snowshowers` / `heavysnowshowers` | `_day`, `_night`, `_polartwilight` | `light-snow-showers` / `snow-showers` / `heavy-snow-showers` |
| `lightrain` / `rain` / `heavyrain` | none | `light-rain` / `rain` / `heavy-rain` |
| `lightsleet` / `sleet` / `heavysleet` | none | `light-sleet` / `sleet` / `heavy-sleet` |
| `lightsnow` / `snow` / `heavysnow` | none | `light-snow` / `snow` / `heavy-snow` |
| `lightrainshowersandthunder`, `rainshowersandthunder`, `heavyrainshowersandthunder` | `_day`, `_night`, `_polartwilight` | `thundershowers` |
| `lightssleetshowersandthunder` *(sic)*, `sleetshowersandthunder`, `heavysleetshowersandthunder` | `_day`, `_night`, `_polartwilight` | `thundershowers` |
| `lightssnowshowersandthunder` *(sic)*, `snowshowersandthunder`, `heavysnowshowersandthunder` | `_day`, `_night`, `_polartwilight` | `thundershowers` |
| `lightrainandthunder`, `rainandthunder`, `heavyrainandthunder` | none | `thundershowers` |
| `lightsleetandthunder`, `sleetandthunder`, `heavysleetandthunder` | none | `thundershowers` |
| `lightsnowandthunder`, `snowandthunder`, `heavysnowandthunder` | none | `thundershowers` |

## SMHI
- **PMP3g v2 was retired on 31 Mar 2026.** Use **SNOW1g v1**. The docs at opendata.smhi.se/apidocs are out of date. https://opendata.smhi.se/metfcst/snow1gv1/
- Endpoint: `https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/{lon}/lat/{lat}/data.json`. Schema: flat `data` object, time key `time`.
- About 10 days: 79 intervals on 2026-11-24 (56 one-hour, 1 three-hour, 13 six-hour, 9 twelve-hour), 80 on 2026-11-23, 84 earlier, so the count varies.
- **`time` marks the end of an interval** (`intervalParametersStartTime` gives the start; if omitted on a later entry, the previous entry's `time` is the start). The first interval is the current hour. Precipitation (`precipitation_amount_mean`, kg/m² = mm) is the total over the interval; other values are instantaneous. Missing value is `9999`. Cloud cover (`cloud_area_fraction`) is in **oktas** (0–8) and converted to %.
- Weather symbol `symbol_code` (Wsymb2) 1–27, with no day/night version (daylight comes from `isDaylight`). Freezing precipitation and hail appear only in `predominant_precipitation_type_at_surface`.

  | Code | SMHI meaning | Vindy condition |
  |---|---|---|
  | 1 | Clear sky | `clear` |
  | 2 | Nearly clear sky | `mostly-clear` |
  | 3 | Variable cloudiness | `partly-cloudy` |
  | 4 | Halfclear sky | `partly-cloudy` |
  | 5 | Cloudy sky | `mostly-cloudy` |
  | 6 | Overcast | `overcast` |
  | 7 | Fog | `fog` |
  | 8 | Light rain showers | `light-rain-showers` |
  | 9 | Moderate rain showers | `rain-showers` |
  | 10 | Heavy rain showers | `heavy-rain-showers` |
  | 11 | Thunderstorm | `thundershowers` |
  | 12 | Light sleet showers | `light-sleet-showers` |
  | 13 | Moderate sleet showers | `sleet-showers` |
  | 14 | Heavy sleet showers | `heavy-sleet-showers` |
  | 15 | Light snow showers | `light-snow-showers` |
  | 16 | Moderate snow showers | `snow-showers` |
  | 17 | Heavy snow showers | `heavy-snow-showers` |
  | 18 | Light rain | `light-rain` |
  | 19 | Moderate rain | `rain` |
  | 20 | Heavy rain | `heavy-rain` |
  | 21 | Thunder | `thundershowers` |
  | 22 | Light sleet | `light-sleet` |
  | 23 | Moderate sleet | `sleet` |
  | 24 | Heavy sleet | `heavy-sleet` |
  | 25 | Light snowfall | `light-snow` |
  | 26 | Moderate snowfall | `snow` |
  | 27 | Heavy snowfall | `heavy-snow` |

- Area: an irregular shape (`geotype/polygon.json`, about 4,000 corners) covering Scandinavia, Finland, the Baltics, Denmark and northern Germany and Poland. **Out of area answers 404** `Requested point is out of bounds` (checked with Svalbard `78.2232, 15.6267` and New York `40.7128, -74.006`; the docs say 400). 7-decimal coordinates also get 404.
- Headers: `Cache-Control: max-age=3600,public`. `Last-Modified` is just the response time. No `ETag` and no 304. About 65 KB (4.3 KB gzipped).
- Warnings (CAP) and radar are separate APIs.
- License CC BY 4.0. Credit SMHI and note any changes. Impact-based warnings have their own terms. Only documented APIs may be used. **Unverified:** rate limits.

## NWS (api.weather.gov)
- US only, grids of about 2.5 km. Getting a forecast takes two steps: `/points/{lat},{lon}`, then `/gridpoints/...`.
- Hourly and 12-hour-period forecasts, observations, `/alerts/active`. No radar images in this API.
- `/points` (probe, recorded fixtures 2026-11-24): New York, Anchorage, Honolulu, San Juan PR and Guam all resolve. Toronto, Helsinki and the open Atlantic get 404 `InvalidPoint` (`"type": "https://api.weather.gov/problems/InvalidPoint"`, `"title": "Data Unavailable For Requested Point"`). More than 4 decimals gets a 301 to the rounded point. `s-maxage=86400`.
- `/forecast/hourly?units=si` (probe, recorded fixtures 2026-11-24): 156 one-hour entries in `periods` (6.5 days), starting with the current hour, times in the point's local offset. Integer temperature (°C with `?units=si`), probability of precipitation, dewpoint, humidity, wind speed as a **string** ("22 km/h", "0 km/h"; no m/s option), compass wind direction (empty string `""` when wind speed is `0 km/h`, as seen in Anchorage; any other unrecognized value is a parsing failure), `isDaytime` (a fixed day/night split, not the sun; Vindy uses `isDaylight`), `icon` and `shortForecast`. **No precipitation amount, gusts, pressure or cloud cover.** About 163–166 KB. Sends `Cache-Control: public, max-age=3600`, `Expires`, and `Last-Modified` at the top of the hour; **`If-Modified-Since` gets a 304**.
- Icon codes (`/icons`, marked deprecated; dual icon URLs like `.../rain,30/snow,40` use the first code). No intensity in the icon code; `shortForecast` supplies `"Light"` or `"Heavy"` (matched on whole words so `"Slight Chance ..."` stays moderate):

  | NWS icon code | Condition |
  |---|---|
  | `skc`, `wind_skc`, `hot`, `cold` | `clear` |
  | `few`, `wind_few` | `mostly-clear` |
  | `sct`, `wind_sct` | `partly-cloudy` |
  | `bkn`, `wind_bkn` | `mostly-cloudy` |
  | `ovc`, `wind_ovc` | `overcast` |
  | `haze` | `haze` |
  | `fog` | `fog` |
  | `dust` | `dust` |
  | `smoke` | `smoke` |
  | `rain` | `light-rain` / `rain` / `heavy-rain` |
  | `rain_showers`, `rain_showers_hi` | `light-rain-showers` / `rain-showers` / `heavy-rain-showers` |
  | `sleet`, `rain_snow`, `rain_sleet`, `snow_sleet` | `light-sleet` / `sleet` / `heavy-sleet` |
  | `snow` | `light-snow` / `snow` / `heavy-snow` |
  | `blizzard` | `heavy-snow` |
  | `fzra`, `rain_fzra`, `snow_fzra` | `freezing-rain` |
  | `tsra`, `tsra_sct`, `tsra_hi`, `tornado`, `hurricane`, `tropical_storm` | `thundershowers` |
- The raw `/gridpoints/{office}/{x},{y}` has numeric layers with intensity, gusts and precipitation amounts, each with its own interval lengths. Not used, see ADR 0010.
- 82 probe requests all returned 200. Its reliability under load is **unverified**.
- User-Agent with contact details required. API keys are planned. Rate limits are unpublished, and a shared proxy IP hits them more easily.
- "Open data, free to use for any purpose." https://www.weather.gov/documentation/services-web-api

## Open-Meteo
- Global, 1–25 km, blends regional models (MET Nordic, ICON-D2, …). Current, hourly, up to 16 days, 92 past days. No warnings or radar.
- Free tier: 600/min, 5k/h, 10k/day, 300k/month, **counted per IP**. https://open-meteo.com/en/terms
- **Non-commercial only** on the free tier. A free, ad-free app with optional donations qualifies.
- Attribution "Weather data by Open-Meteo.com", linked wherever the data is shown. https://open-meteo.com/en/licence
- Gotcha: a shared proxy concentrates all traffic on one IP. Calling directly from each device is better.
- In practice (probe, 2026-11-23; recorded fixtures, 2026-11-24): `forecast_days` 0–16. **Setting `past_hours` makes it ignore `forecast_days`**, so use `past_hours` with `forecast_hours` (max 384). Vindy asks for `past_hours=25&forecast_hours=264` (289 one-hour intervals, about 17–18 KB JSON per point across Berlin, Tokyo, São Paulo and Sydney, with all 12 requested fields populated and no trailing `null` values in that window). The first hour is the current hour minus `past_hours`. With `timeformat=unixtime` all times are UTC, and `timezone` doesn't affect such a request.
- Values become `null` only at the end, where the models run out (`weather_code` and `precipitation` 1–2 h before the rest). `is_day` is never null.
- `precipitation` and `wind_gusts_10m` cover the preceding hour; other fields are instantaneous.
- No `Cache-Control`, `Expires`, `Last-Modified` or `ETag`, and no 304. Rate-limit headers (`X-RateLimit-*`) are sent.
- WMO codes: 0–3 sky, 45/48 fog, 51–57 drizzle (56–57 freezing), 61–67 rain (66–67 freezing), 71–77 snow, 80–82 rain showers, 85–86 snow showers, 95 thunderstorm, 96/99 with hail (ICON and UKMO only). **No sleet codes.**

### WMO code mapping

| WMO code | Meaning | Condition |
|---|---|---|
| 0 | Clear sky | `clear` |
| 1 | Mainly clear | `mostly-clear` |
| 2 | Partly cloudy | `partly-cloudy` |
| 3 | Overcast | `overcast` |
| 45, 48 | Fog / depositing rime fog | `fog` |
| 51, 53, 55 | Light / moderate / dense drizzle | `drizzle` |
| 56, 57 | Light / dense freezing drizzle | `freezing-drizzle` |
| 61, 63, 65 | Slight / moderate / heavy rain | `light-rain` / `rain` / `heavy-rain` |
| 66, 67 | Light / heavy freezing rain | `freezing-rain` |
| 71, 73, 75 | Slight / moderate / heavy snowfall | `light-snow` / `snow` / `heavy-snow` |
| 77 | Snow grains | `light-snow` |
| 80, 81, 82 | Slight / moderate / violent rain showers | `light-rain-showers` / `rain-showers` / `heavy-rain-showers` |
| 85, 86 | Slight / heavy snow showers | `light-snow-showers` / `heavy-snow-showers` |
| 95, 96, 99 | Thunderstorm / with slight or heavy hail | `thundershowers` |

## DWD (Deutscher Wetterdienst)
- **No official point-forecast JSON API.** Only raw files: MOSMIX (KMZ/XML, nearest station), ICON GRIB2, CAP zips, RADOLAN HDF5. https://opendata.dwd.de/README.txt
- No CORS, so web clients need a backend.
- CC BY 4.0, DWD credited as the source. **Unverified:** exact attribution wording.
- Alternative: **Bright Sky** (https://brightsky.dev/), an unofficial third-party JSON wrapper with weather, alerts and radar. CORS `*`, free for all purposes. **Unverified:** its limits and SLA.

## Daily condition: how others choose one

There is no published standard for turning hourly source symbols into one daily condition.
- **Open-Meteo:** the daily `weather_code` (a WMO code) is the most severe one of the day. https://open-meteo.com/en/docs
- **FMI's website:** shows the source symbol at 15:00.
- **MET Norway:** no daily source symbol. Locationforecast gives source symbols for periods, `next_6_hours` and `next_12_hours`.
- **NWS:** 12-hour day and night periods, with precipitation taking priority.
- **Apple Weather, Google, Yr:** undocumented.

## Geocoding (place search)
- **Nominatim (OSMF):** at most 1 req/s across *all* app users, no autocomplete, identifying UA required. A proxy with caching is recommended. ODbL attribution. https://operations.osmfoundation.org/policies/nominatim/
  - **Used for reverse geocoding the current location** (checked 2026-11-24). Policy: user-triggered lookups by a "moderate" number of users are fine, periodic background lookups and grid queries are not, and the app must be able to switch the service off at OSMF's request without a software update. The policy doesn't cover self-run Nominatim servers. `/reverse` needs `format=jsonv2` (the default is XML); `zoom=10` is city level; `accept-language` defaults to the request header, so set it. The response has `name`, `display_name` and an `address` object whose keys vary with OSM tagging (`city`, `town`, `village`, `municipality`, `county`, `state`, `country`, `country_code`). `country_code` is **lowercase**. No time zone. https://nominatim.org/release-docs/latest/api/Reverse/
  - Open-Meteo has no reverse geocoding: its geocoding API searches by name or id only.
- **Open-Meteo Geocoding:** GeoNames-based, prefix match from 3 characters (works for search-as-you-type), CORS `*`. Same non-commercial terms as the forecast API. Attribution: "Place search by Open-Meteo.com (GeoNames)" (GeoNames data is CC BY 4.0). https://open-meteo.com/en/docs/geocoding-api
  - In practice (probe and recorded fixtures, 2026-11-24): sends `cache-control: public, max-age=86400` with no `Expires`, `Last-Modified`, or `ETag`. 1-character queries always return empty; zero-match responses omit the `results` key (`{"generationtime_ms": ...}`). Results include non-populated GeoNames feature codes (for example glaciers `GLCR`, islands `ISL`, airports `AIRP`), and some territories such as Svalbard (`country_code: "SJ"`) omit the `country` name field while still providing `country_code`, `admin1`, and `timezone`.
  - **Unverified:** whether autocomplete use is explicitly allowed.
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

- Only RainViewer covers all four v1 countries with a national source from one source, but it's blurry at city scale and its terms have tightened twice in about a year. Keep it behind an adapter.
- Sharp radar is easy in Finland (FMI WMS) and the US (IEM tiles). Sweden and Norway at high resolution need an offline tiling job, which can't run on Workers.
