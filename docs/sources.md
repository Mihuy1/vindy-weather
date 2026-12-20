# Sources: research notes

> Facts checked 2026-11-23 against official docs, plus direct probes of the endpoints. DWD, Keskkonnaagentuur and MeteoAlarm checked 2026-11-28, DWD's attribution wording and Bright Sky's limits 2026-12-09, and MeteoAlarm's endpoints, the 38-country Europe audit and boundary licences 2026-12-12. Met Éireann's warnings feed, licence wording and Tailte Éireann's county boundaries were checked 2026-12-13, with the pinned Tailte Éireann source retrieved and checked 2026-12-20. MeteoAlarm's region shapes, feed sizes and Atom feed were checked 2026-12-16, with the pinned MeteoAlarm region sources and OpenStreetMap small-state outlines retrieved and checked 2026-12-20. "Probe" means verified by a live request that day. Items marked **Unverified** still need confirming.
> These are facts, not decisions. Which sources ship is decided in the PRD. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Summary

| Source | Coverage | Format | Key | CORS (web direct) | License | Warnings | Radar |
|---|---|---|---|---|---|---|---|
| FMI | Nordics, Baltics and nearby, irregular | WFS 2.0 XML/GML only | No | Yes (`*`) | CC BY 4.0 | Yes (CAP) | Yes (WMS) |
| MET Norway | Global (best in the Nordics) | JSON | No, but identifying User-Agent required | Simple GET only, "under review" | NLOD 2.0 / CC BY 4.0 | Norway only | No (Nowcast is 2 h, Nordics) |
| SMHI (SNOW1g v1) | Irregular shape within lon -18.1…54.2, lat 49.8…75.2 | JSON | No | Yes (`*`) | CC BY 4.0 | Yes (CAP) | Yes |
| NWS | US and territories (PR, GU confirmed) | GeoJSON | No, but User-Agent with contact details required | Yes (`*`) | Public domain / open | Yes | Separate NOAA map services |
| Open-Meteo | Global | JSON | No | Yes (`*`) | CC BY 4.0, **free tier non-commercial** | No | No |
| DWD via Bright Sky | Germany (MOSMIX stations worldwide, sparse outside Germany) | JSON (wrapper of DWD open data) | No | Yes (`*`) | DWD terms (CC BY 4.0) | Yes (point query, Germany) | Yes (DWD WMS, `*`) |
| DWD direct | Germany-focused stations and models | Raw files (KMZ/XML, GRIB2, HDF5) | No | **No** (opendata.dwd.de) | CC BY 4.0 | JSON and CAP files | WMS, RADOLAN files |
| Keskkonnaagentuur | Estonia | XML, national text forecast only | No | **No** | Attribution and link required, commercial use not stated | Via MeteoAlarm | Yes (WMS and tiles, `*`) |
| Met Éireann | Ireland (Republic, 26 counties) | XML (`locationforecast`), JSON (`warning_IRELAND.json`, county FIPS codes only) | No | **No** (forecasts), Yes (`*`, warnings) | Met Éireann Custom Open Data Licence (CC BY 4.0 + show warnings unchanged) | Yes (national feed) | No (HDF5) |
| MeteoAlarm | 39 European countries, not Russia | JSON / Atom (CAP 1.2) | No (feeds) | **No** (feeds) | CC BY 4.0 plus redistribution rules | Yes (warnings only) | No |

## Country coverage (2026-11-28)

Which sources serve which countries. Facts only; the default source per country is decided in the PRD.

| Country | Official forecast | Easiest usable path | Warnings |
|---|---|---|---|
| Finland | FMI | FMI | FMI CAP feed |
| Sweden | SMHI | SMHI | SMHI JSON |
| Norway | MET Norway | MET Norway | MET MetAlerts |
| United States | NWS | NWS | NWS alerts |
| Estonia | Keskkonnaagentuur: national text only; per-place service blocked to scripted clients | FMI (Tallinn covered) or MET Norway, both official but foreign; Open-Meteo | MeteoAlarm (Keskkonnaagentuur's own warnings, polygons) |
| Germany | DWD: MOSMIX files, no CORS | **Bright Sky** (wrapper of DWD) | Bright Sky `/alerts` (DWD's warnings, point query) |
| Ireland | Met Éireann `locationforecast` XML | Met Éireann | Met Éireann `warning_IRELAND.json` (counties by FIPS code, matched with Tailte Éireann's county boundaries) |
| Russia | No usable official API | Open-Meteo or MET Norway (both global) | None (not in MeteoAlarm) |

## Warnings (probe, 2026-11-26)

| Source | Endpoint | Point query? | Level | Languages | Notes |
|---|---|---|---|---|---|
| FMI | `https://alerts.fmi.fi/cap/feed/atom_en-GB.xml` (also `fi-FI`, `sv-FI`) | No: national Atom feed, about 700 KB, each entry an inline CAP 1.2 alert with `<polygon>` areas (lat,lon pairs) | Colour in the title ("Yellow …"), CAP `severity` | fi, sv, en in every entry | 0–5 days ahead. Includes sea-area wind warnings and traffic weather. `cache-control: no-cache`, `ETag` and `Last-Modified`. Updates carry CAP `references`. CC BY 4.0 |
| SMHI | `https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json` | No: national JSON, about 43 KB, each `warningAreas[].area` a GeoJSON Feature | `warningLevel.code`: `MESSAGE`, yellow, orange, red | sv, en | `MESSAGE` covers notices like months-long water shortage. Own licence terms, below |
| MET Norway | `https://api.met.no/weatherapi/metalerts/2.0/current.json?lat&lon&lang=en` (or `lang=no`; `nb` and `nn` are HTTP 400) | Yes | `awareness_level` "2; yellow; Moderate", `riskMatrixColor` | no, en | `geographicDomain` land or marine. Same User-Agent rules as Locationforecast. `Expires` about 3 min |
| NWS | `https://api.weather.gov/alerts/active?point=lat,lon` | Yes, and needed: 684 of 708 active alerts had no geometry (zone-based) | `severity` Minor / Moderate / Severe / Extreme, no colours | en | Includes watches, advisories and statements, many marine (Small Craft Advisory was 248 of 708) |
| DWD via Bright Sky (probe, 2026-11-28) | `https://api.brightsky.dev/alerts?lat&lon` | Yes: returns the municipality warn cell (`location.warn_cell_id`, name, district, state) and its alerts | `severity` minor / moderate / severe / extreme (DWD levels 1–4) | de, en (`headline_*`, `description_*`, `instruction_*`, `event_*`) | Germany only. About 1 KB per alert. CORS `*`. Taken from DWD's CAP `COMMUNEUNION_DWD_STAT` files |
| Met Éireann (probe, 2026-12-13) | `https://www.met.ie/Open_Data/json/warning_IRELAND.json` | No: national JSON list, `[]` when nothing is in force; counties only, as FIPS codes, no polygons | `level` Yellow / Orange / Red (either case) | en | Land warnings only. `Cache-Control: public, max-age=60`, `ETag`, `Last-Modified`. Details below |
| MeteoAlarm (probe, 2026-11-28; Atom 2026-12-16) | Used: Atom `https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-{country}`, colour in the entry title, no description. Also `…/api/v1/warnings/feeds-{country}` (undocumented JSON) | No: national feed. Estonia has polygons; Germany only region codes; France mostly region codes | `awareness_level` "2; yellow; Moderate", "3; orange; Severe", "4; red; Extreme"; "1; green; Minor" is an all-clear | The national service's language plus en-GB (et/en, fr/en; Germany 8 languages) | No CORS, no conditional requests. Keeps ended warnings in the feed. Estonia 235 KB, France 530 KB, Germany 8.8 MB. Terms below |

**FMI's feed in detail** (saved response, 2026-11-26): 4 alerts, 705 KB. Each alert has three `<info>` blocks (fi-FI, sv-FI, en-GB) with the same times and areas. The level is a `<parameter>` with `valueName` `color`. Every `<area>` (a municipality, a region such as Ostrobothnia, or a sea area such as The Quark) has its own `areaDesc` and one or more `<polygon>`s, 49 English areas and 10,749 points in all. No `<instruction>` was present. Each `<info>` has an `<eventCode>` such as `trafficWeather` or `seaWind`. Sea-area polygons are coarse near the coast: Hanko (59.8236, 22.9681) and Kaskinen (62.3844, 21.2231) fall inside a sea area's polygon, while Helsinki, Pori, Rauma, Turku and Kotka do not. So the FMI adapter drops every alert whose event code starts with `sea` (`seaWind` and the other sea-area codes): the point-in-polygon check alone would show sea warnings to coastal places on land, which PRD §6 and spec #57 rule out.

**SMHI's feed in detail** (saved response, 2026-11-26): 8 warnings, 43 KB, all `MESSAGE` (risk of water shortage in eight counties), so the yellow and orange test cases are an edited copy (see `packages/core/fixtures/smhi-warnings/README.md`). Each warning area has `approximateStart`, `published`, an `approximateEnd` unless it runs until further notice, `areaName` (only `sv` in practice), `affectedAreas` with English county or sea district names, and a GeoJSON Feature (`Polygon` or `MultiPolygon`, `[lon, lat]`). SMHI's documented events include the marine `WIND_SEA` and `ICE_ACCRETION` (issued for sea districts and Lake Vänern) and `LOW_SEA_LEVEL`, which the adapter drops, and `HIGH_SEALEVEL`, which it keeps because it is about coastal flooding. English warnings page: https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories

**SMHI's terms for warnings and messages** (PDF "Villkor för konsekvensbaserade vädervarningar och meddelanden", in force October 2021, linked from https://www.smhi.se/data/om-smhis-data/villkor-for-anvandning): free use, commercial included, no registration. The information **must not be changed**, and the source must always be named. **The time of delivery must always be shown.** Delivery must be real time: **at most 5 minutes behind SMHI, never more than 10.** Re-users are asked to show the original timestamp and the notice "Tidskillnad mellan denna websida/tjänst och SMHI.se kan förekomma. För varningar i realtid som publiceras av deltagande nationella vädertjänsterna hänvisas vänligen till www.smhi.se." Own warning symbols must use yellow, orange and red for those levels.

**Met Éireann's warnings feed in detail** (probe and saved responses, 2026-12-13; feed documentation *Met Éireann Warning description*, revised 11 June 2020, https://www.met.ie/Open_Data/Warnings/Met_Eireann_Warning_description_June2020.pdf):
- `warning_IRELAND.json` "contains all valid warnings" and is "updated every 60 seconds when any updates are applied or expired warnings removed". Per-county files `warning_EI16.json` etc. also exist. Met Éireann's note says Gale and Small Craft (sea-area) warnings "are not available in the RSS/CAP/JSON feeds at present". The same warnings come as CAP XML through `https://www.met.ie/warningsxml/rss.xml`.
- Each entry: `id` (a small number), `capId` (CAP identifier, ending in a kind such as `_Weather` or `_Blight`), `type` (documented as Rain, Wind, snow-ice, low-temperature, high-temperature, fog, Thunderstorm, Advisory; seen as `"yellow; Moderate"` in 2024–2025), `severity`, `certainty`, `level` (documented Yellow/Orange/Red; the documented example uses `"yellow"`, live captures `"Yellow"`), `issued`, `updated`, `onset`, `expiry` (ISO with an offset, `+01:00` or `-00:00`), `headline` ("Rain warning for Cork, Kerry", "Rain warning for Ireland"), `description`, `regions` (FIPS codes, or `EMMA_ID` for sea areas `EI805`–`EI825`) and `status` (`Warning` or `Advisory`).
- Seen in the Internet Archive's captures: a nationwide potato blight notice with `"type": "Blight"` and `"status": "Warning"` (2021-09-27), a "Blight Advisory" with a `_Blight` `capId` and `"status": "Warning"` (2024-05-03), and a weather advisory with `"status": "Advisory"` (2024-11-17). None of these is a weather warning. No capture had HTML in `description`; the Storm Éowyn capture (2025-01-24) has "•" bullets written as text and runs of two spaces where line breaks were.
- FIPS codes for the 26 counties (from the documentation): Carlow `EI01`, Cavan `EI02`, Clare `EI03`, Cork `EI04`, Donegal `EI06`, Dublin `EI07`, Galway `EI10`, Kerry `EI11`, Kildare `EI12`, Kilkenny `EI13`, Leitrim `EI14`, Laois `EI15`, Limerick `EI16`, Longford `EI18`, Louth `EI19`, Mayo `EI20`, Meath `EI21`, Monaghan `EI22`, Offaly `EI23`, Roscommon `EI24`, Sligo `EI25`, Tipperary `EI26`, Waterford `EI27`, Westmeath `EI29`, Wexford `EI30`, Wicklow `EI31`.
- data.gov.ie lists the warnings feed under the **Met Éireann Custom Open Data Licence**.

**Met Éireann's licence and attribution** (https://www.met.ie/about-us/specialised-services/open-data and the *Met Éireann Custom Open Data Licence Notice* of 22 May 2018, checked 2026-12-13): the custom licence "is the same as the Creative Commons Attribution 4.0 International (CC BY 4.0), but with an additional requirement to concurrently display our Weather Warnings with web content you generate based on this data". Anyone who publishes the data "must also publish or broadcast Met Éireann's latest valid Weather Warnings without any material change or modification. Weather Warnings must be kept up to date and expired warnings must be removed. Material change may not be made to the following warnings characteristics: Time of issue, onset, and expiration; Geographical area; Description; Severity; Certainty; Event; Headline". The feed documentation adds: "The headline and description must not be altered." Data and derivatives must carry five statements:
- Copyright statement: "Copyright Met Éireann"
- Source: "www.met.ie"
- Licence statement: "This data is published under a Creative Commons Attribution 4.0 International (CC BY 4.0)." with https://creativecommons.org/licenses/by/4.0/
- Disclaimer: "Met Éireann does not accept any liability whatsoever for any error or omission in the data, their availability, or for any loss or damage arising from their use."
- "Where applicable, an indication if the material has been modified" (the example reads "This material has been modified from the original"). Warnings are shown unchanged, so they carry no modification note.

**Tailte Éireann's county boundaries** (retrieved 2026-12-20): *Counties – National Statutory Boundaries – 2019 – Generalised 20m*, https://data-osi.opendata.arcgis.com/datasets/7ef9c5102d61424295e98505a00251ea_0, 26 features (one per traditional county, `ENGLISH` names such as `DONEGAL`), matching Met Éireann's 26 FIPS codes one to one. Keyless GeoJSON through the ArcGIS FeatureServer `https://services-eu1.arcgis.com/FH5XCsx8rYXqnjF5/arcgis/rest/services/Counties___OSi_National_Statutory_Boundaries___Generalised_20m/FeatureServer/0/query?where=1%3D1&outFields=ENGLISH&outSR=4326&geometryPrecision=6&f=geojson` (2,945,119 bytes, 132,686 positions including closing points, 8,089 components and no holes). The [Irish boundary release](boundary-tiles.md#irish-counties) retains every coordinate at the six decimal places requested from ArcGIS. Tailte Éireann’s 20 m generalisation still applies. Licence: "Tailte Éireann content published as open data is licenced under a Creative Commons Attribution 4.0 International (CC BY 4.0) licence", credited "© Tailte Éireann", with this disclaimer: "All boundary and topographical data made available as open data by Tailte Éireann that is generalised resulting in reduction and simplification of features which may affect accuracies and should be used for reference purposes only. The result of this process is that boundaries shown may not be in accordance with the Boundary Survey (Ireland) Act(s). All data is used at your own risk and Tailte Éireann is in no way liable for any errors or inaccuracies in the data made available or for the consequences of any actions taken on the basis of the information provided."

**Warning languages** (probe, 2026-12-12):
- **FMI:** the `en-GB` feed already holds every alert's `fi-FI`, `sv-FI` and `en-GB` `<info>`, so one fetch gives all three. `event`, `headline`, `description`, `instruction`, `web` and `areaDesc` differ by language; polygons, colour, event code and times don't. The English `areaDesc` often keeps the Finnish name (20 of 35 sampled areas, such as "Varsinais-Suomi", which Swedish gives as "Egentliga Finland").
- **SMHI:** `event`, `warningLevel`, `eventDescription`, `descriptions[].title`, `descriptions[].text` and `affectedAreas[]` are `{sv, en}` pairs. County `areaName`s are Swedish only. The Swedish warnings page is https://www.smhi.se/vader/prognoser-och-varningar/varningar-och-meddelanden.
- **MET Norway:** `lang` is `no` or `en` only. `title`, `area`, `description`, `instruction`, `consequences`, `eventAwarenessName` and the awareness texts change with it; `riskMatrixColor` and `awareness_level` stay English, and `web` is the same Norwegian link either way (confirmed in the saved Kristiansand `lang=no` / `lang=en` land warnings).
- **Met Éireann:** English only, and its licence forbids changing the text. **MeteoAlarm:** the per-country Atom feed Vindy reads is English only (the per-country JSON carries the national language too, such as Estonia's `et-EE`). **DWD via Bright Sky:** `_de` and `_en` fields, with the area always the German `location.name`. **NWS:** English only.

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
- **No official point-forecast JSON API.** opendata.dwd.de has only raw files: MOSMIX (KMZ/XML per station), ICON GRIB2, CAP zips, RADOLAN HDF5. https://opendata.dwd.de/README.txt
- No CORS on opendata.dwd.de (probe), so web clients need a backend.
- Climate data is priced separately; forecasts and warnings are open.

### Terms and attribution (checked 2026-12-09)
- opendata.dwd.de's README points to the legal notice as its terms of use: https://www.dwd.de/EN/service/legal_notice/legal_notice.html (German: "Rechtliche Hinweise", https://www.dwd.de/DE/service/rechtliche_hinweise/rechtliche_hinweise_node.html, which https://www.dwd.de/copyright redirects to). All open spatial data, including "any location-related weather and climate information", may be re-used under **CC BY 4.0** "providing the source is acknowledged". Bright Sky's docs link https://www.dwd.de/EN/service/copyright/copyright_artikel.html, which now answers 404.
- The rules for the source note (§ 7 DWD-Gesetz), https://www.dwd.de/EN/service/legal_notice/templates_dwd_as_source.html (German: "Vorgaben für die Gestaltung des DWD-Quellenvermerks", https://www.dwd.de/DE/service/rechtliche_hinweise/vorlagen_quellenangabe.html):
  - Data used without alteration, also as an extract or in another format: the source note in text form is **"Source: Deutscher Wetterdienst"** ("Quelle: Deutscher Wetterdienst"), or the DWD logo (at least 127 × 34 px at 72 dpi), placed immediately next to the information.
  - Altered or processed data: DWD expects at least a mention in a central list of sources or the imprint, with an alteration note such as **"Based on data from Deutscher Wetterdienst"** followed by what was done ("… , averaged over individual values", "… , own elements added"; German "Datenbasis: Deutscher Wetterdienst, …").
  - A changed official DWD warning must not carry the DWD source note.
  - The source note may link to DWD's web pages.
- Vindy Weather converts units, takes the condition from Bright Sky's calculated `icon` and calculates the daily forecast, so its footer and attributions screen say "Based on data from Deutscher Wetterdienst", linked to the legal notice (which names CC BY 4.0), next to the forecast.

### MOSMIX (probe, 2026-11-28)
- DWD's statistically post-processed forecast for about 5,650 stations worldwide (dense in Germany), 240 hours ahead in one-hour steps, about 40 parameters.
- `MOSMIX_L`: 4 runs a day (03, 09, 15, 21 UTC, published about an hour later). Single-station file `https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/{id}/kml/MOSMIX_L_LATEST_{id}.kmz`, about 18 KB (Munich 10865: 247 time steps). `MOSMIX_S`: hourly runs, all stations only (`MOSMIX_S_LATEST_240.kmz`, 35 MB, 627 MB unzipped).
- KML: one `Placemark` per station (`kml:name` station id, `kml:Point/coordinates` "lon,lat,elev"), each parameter a `dwd:Forecast` with space-separated values in `ForecastTimeSteps` order, `-` for missing. Units: temperatures in K, wind in m/s, precipitation in kg/m² (mm), cloud cover %, pressure Pa. `ww` is the WMO present-weather code. Element list: `https://opendata.dwd.de/weather/lib/MetElementDefinition.xml`.
- Headers: `ETag` and `Last-Modified`, `If-None-Match` gets a 304. No `Cache-Control`.
- Station list: `https://www.dwd.de/DE/leistungen/met_verfahren_mosmix/mosmix_stationskatalog.cfg?view=nasPublication&nn=16102`. Its coordinates can differ from the KML's (Munich: 48.10, 11.32 in the list, 48.17, 11.53 in the KML), so use the KML's. No nearest-station lookup: you compute it yourself.

### Bright Sky (wrapper, probe, 2026-11-28)
- `https://api.brightsky.dev/`, a free, open-source (MIT) JSON wrapper of DWD's open data, run by an individual, not DWD. "Free-to-use for all purposes, no API key required", and "the DWD's Terms of Use apply to all data you retrieve". Spec: `https://api.brightsky.dev/openapi.json`. CORS `*`. No cache headers.
- `/weather?lat&lon&date&last_date` returns hourly records from the nearest sources: for past and current hours, station **observations** (`observation_type: "current"`), then MOSMIX forecasts. Berlin: 8 observation hours, then 243 forecast hours through 2026-12-08 (MOSMIX_L's 240 hours). Querying with the forecast source's `source_id` (from `/sources?lat&lon` or the `sources` list) returns forecast hours only (245 for Berlin-Alexanderplatz). Observation records can carry `fallback_source_ids`, values filled in from another station.
- Covers anywhere with a MOSMIX station nearby: Paris used Le Bourget, 14 km away. Each source lists its `distance` in metres.
- Fields: `temperature`, `dew_point`, `pressure_msl`, `relative_humidity`, `cloud_cover` and `visibility` are at `timestamp`. `precipitation`, `wind_speed`, `wind_direction`, `wind_gust_speed`, `sunshine` and `solar` cover **the preceding hour**, so a record's interval ends at `timestamp`. `precipitation_probability` (more than 0.1 mm in the preceding hour) only in forecasts. Default units are `dwd` (°C, km/h, hPa); `units=si` gives K, m/s and Pa. Precipitation is always mm.
- `condition` (`dry`, `fog`, `rain`, `sleet`, `snow`, `hail`, `thunderstorm`) and `icon` are **calculated by Bright Sky**, not DWD symbols (`brightsky/enhancements.py`). `icon` order: `fog` and `thunderstorm` from `condition`; then the precipitation type if more than 0.5 mm fell in the hour; then `wind` if mean wind is over 10.8 m/s; then `cloudy` from 80 % cloud cover, `partly-cloudy-day/night` from 25 %, else `clear-day/night`. A missing cloud cover counts as 0. No intensity and no mostly-clear or mostly-cloudy. DWD's own `ww` code is not passed on.

  | Bright Sky `icon` | Condition |
  |---|---|
  | `clear-day`, `clear-night` | `clear` |
  | `partly-cloudy-day`, `partly-cloudy-night` | `partly-cloudy` |
  | `cloudy` | `overcast` |
  | `fog` | `fog` |
  | `rain` | `rain` |
  | `sleet` | `sleet` |
  | `snow` | `snow` |
  | `hail` | `hail-showers` |
  | `thunderstorm` | `thundershowers` |
  | `wind` | from the same record's `cloud_cover`, with Bright Sky's own thresholds: 80 % or more `overcast`, 25 % or more `partly-cloudy`, else `clear` |

- `/alerts?lat&lon`: DWD's warnings for the place's municipality, see the Warnings table and "Bright Sky's alerts in practice" below. Also has `/radar` (DWD's RV composite, 1 km, 5 min, the last 6 hours plus a 2-hour nowcast, polar stereographic grid, so it needs reprojecting).

### Bright Sky in practice (probe, 2026-12-09)
- `/sources?lat&lon` lists every source within 50 km (`max_dist`), nearest first, of every `observation_type` (`historical`, `current`, `synop`, `forecast`): 67 KB for Berlin, 10 KB for Helgoland. **It keeps forecast sources that stopped long ago**: Helgoland's nearest forecast source (id 52760, 966 m) has `first_record` and `last_record` 2021-04-19, and `/weather` for it answers 404; the running one (id 2607, 1.4 km) is next. So the adapter skips forecast sources whose `last_record` has passed.
- No source within reach (the open Atlantic at 30, −40, or 0, −140) answers 404 `{"detail":"No sources match your criteria"}`.
- Forecast records had `relative_humidity: null` throughout (Berlin and Helgoland), so DWD via Bright Sky has no humidity. MOSMIX's first record is from the run's start (15:00 UTC for the 15 UTC run), not earlier, so today's past hours are partly missing.
- Bright Sky's docs call source ids "a technical artifact" and suggest lat/lon or station ids instead; a lat/lon `/weather` query mixes in observations, so the adapter still uses the forecast source's id and caches it for 24 hours only.
- **Rate limits, availability and terms** (checked 2026-12-09):
  - Neither https://brightsky.dev/ nor the API docs (https://brightsky.dev/docs/, `openapi.json` v2.2.12) publish a rate limit, an availability target or an SLA. The terms are one paragraph on the homepage: "Bright Sky is free-to-use for all purposes. As it solely provides an additional method to access the DWD's meteorological data, the DWD's Terms of Use apply to all data you retrieve through the API." The homepage says it is built and maintained in the author's spare time, funded by sponsors, and handles "more than two million requests per day".
  - The public instance's configuration is published: https://github.com/jdemaeyer/brightsky-infrastructure/blob/master/ratelimit.yml sets Traefik's rate limit to an average of 10 requests a second with a burst of 50 (defaults of `BRIGHTSKY_RATELIMIT_AVERAGE` and `BRIGHTSKY_RATELIMIT_BURST`, burst raised 2024-02-16). The maintainer confirmed "a rate limit of 10 requests per second (with a burst size of 50)" in https://github.com/jdemaeyer/brightsky/issues/162 (2024), then disabled it temporarily over spurious 429s; whether it is on today isn't published. No requests answered 429 during these probes, and responses carry no rate-limit headers.
  - Outages happen and are handled by one person: https://github.com/jdemaeyer/brightsky/issues/188 (2026) records worker hang-ups leaving data stale, a restart cron job as a stopgap, a database move that took the service down, and a temporary rollback because the server was "approaching its capacity limits at the 60 reqs/sec we currently serve".
  - One instance's DWD forecast costs one `/weather` request an hour per place (the expiry), plus one `/sources` request a day, far under 10 a second.

### Bright Sky's alerts in practice (probe, 2026-12-09)
- `/alerts` with no coordinates lists all of Germany's current alerts (77, 188 KB), each with its `warn_cell_ids`; `/alerts?warn_cell_id=` gives a cell's municipality. Those were all `status: "actual"`, `category: "met"`, `response_type: "prepare"` (Bright Sky's OpenAPI spec also lists `allclear`, CAP's `AllClear`, as well as `none` and `monitor`), and `severity` minor, moderate or severe (none extreme). 4 of 77 had `expires: null`. `alert_id` is the CAP identifier (`2.49.0.0.276.0.DWD.PVW.…`) in `/alerts?lat&lon`, but a number in the list without coordinates.
- `/alerts?lat&lon` for a place with no warnings answers `{"alerts":[],"location":{…}}`; for a place outside Germany (Paris, the open Atlantic) it answers 404 `{"detail":"Requested position is not covered by the DWD"}`. No cache headers.
- DWD's English text says its own level ("There is a risk of heavy snowfall (level 3 of 4)"). `event_en` is lowercase ("wind gusts", "heavy snowfall"). Vindy maps minor (level 1) to yellow, moderate (2) to orange, and severe (3) and extreme (4) both to red.
- Bright Sky passes on no link per alert. DWD's English warnings page is https://www.dwd.de/EN/weather/warnings/warnings_node.html.
- **Credit in the warning sheet:** Vindy shows DWD's warning unchanged: DWD's own English fields verbatim (an extract, which DWD's rules count as unaltered), times in the place's time zone and the level as a colour. So the warning may carry DWD's source note, and the rules for unaltered data ask for it next to the information: the sheet shows "Source: Deutscher Wetterdienst" under the warning, beside the badge naming DWD and Bright Sky and the link to DWD's warnings page. The footer's "Based on data from Deutscher Wetterdienst" is the alteration note for the forecast, not the warning.

### DWD app backend (unofficial, probe)
- `https://app-prod-ws.warnwetter.de/v30/stationOverviewExtended?stationIds={id}`: the DWD app's JSON, documented by the volunteer project https://dwd.api.bund.dev (not by DWD). No key. **No CORS.** Hourly arrays from `start` (epoch ms) every `timeStep` ms: 241 steps for Munich. Values are **tenths** (`temperature` −5 = −0.5 °C, `humidity` 850 = 85 %, `surfacePressure` 10318 = 1031.8 hPa); `icon` is a DWD app code. DWD gives no terms for third-party use. Not used: Bright Sky is the documented path.

### DWD warnings and radar (probe)
- `https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json`: JSONP (`warnWetter.loadWarnings({...});`), CORS `*`, 328 KB, keyed by region, `level` 1–4. The municipality version has SVG paths in screen coordinates, not lat/lon. CAP 1.2 zips under `https://opendata.dwd.de/weather/alerts/cap/`, no CORS.
- WMS `https://maps.dwd.de/geoserver/dwd/wms`, CORS `*`, layer `dwd:Niederschlagsradar` and others, 5-minute frames for about the last 3 days, access constraints https://www.dwd.de/copyright, no fees.

## Met Éireann (probe, 2026-12-13)

- **Endpoint:** `https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast?lat={lat}&long={lon}` (note `long`, not `lon`). Keyless XML in MET Norway's legacy `weatherapi-0.4.xsd` format. No CORS headers.
- **Horizon and intervals:** about 9.6 days (~105 KB for Dublin): 1-hour intervals for the first ~79 hours (HARMONIE + early ECMWF), then 3-hour intervals, then 6-hour intervals out to ~10 days.
- **Structure:** `<product class="pointData">` holds alternating `<time datatype="forecast" from="..." to="...">` elements: an instant (`from == to`) with `<temperature>`, `<dewpointTemperature>`, `<windSpeed mps>`, `<windDirection deg>`, `<windGust mps>`, `<humidity value>`, `<pressure value>` and `<cloudiness percent>`, followed by the preceding interval (`from < to`, where `interval.to === instant.from`) with `<precipitation value minvalue maxvalue probability>` and `<symbol id="..." number="..."/>`.
- **Out of coverage:** an out-of-coverage point (such as New York) returns HTTP 200 with a 227-byte `<weatherdata ...><meta/><product class="pointData"/></weatherdata>` (self-closing empty `<product>`).
- **Caching:** sends no `Cache-Control`, `Expires` or `Last-Modified` headers. `<meta><model nextrun="..."/>` can be in the past and is ignored; Vindy uses the standard 1-hour expiry.
- **Daylight quirk (probe, 2026-12-13):** live `locationforecast` responses emit base codes `1`–`50` even at night (e.g. `PartlyCloud` at 23:00Z and `LightRainSun` at 00:00Z–06:00Z in December), with zero `100+` / `Dark_` symbols across 9.6 days. The adapter therefore sets `isDaylight: false` for explicit `100+` / `Dark_` night variants and falls back to `isDaylight(coordinates, time)` for base codes `1`–`50`.
- **Source symbols (`metno/weather_symbol` codes):** 41 base codes (`1`–`15`, `20`–`34`, `40`–`50`) plus 21 `100+` / `Dark_` night variants (`101`–`103`, `105`–`108`, `120`–`121`, `124`–`129`, `140`–`145`). Code `0` (`Error`) and any other number fail parsing.

  | Code | `id` | `100+` / `Dark_` | Vindy `Condition` |
  |---|---|---|---|
  | 1 | `Sun` | 101 `Dark_Sun` | `clear` |
  | 2 | `LightCloud` | 102 `Dark_LightCloud` | `mostly-clear` |
  | 3 | `PartlyCloud` | 103 `Dark_PartlyCloud` | `partly-cloudy` |
  | 4 | `Cloud` | — | `overcast` |
  | 5 | `LightRainSun` | 105 `Dark_LightRainSun` | `rain-showers` |
  | 6 | `LightRainThunderSun` | 106 `Dark_LightRainThunderSun` | `thundershowers` |
  | 7 | `SleetSun` | 107 `Dark_SleetSun` | `sleet-showers` |
  | 8 | `SnowSun` | 108 `Dark_SnowSun` | `snow-showers` |
  | 9 | `LightRain` | — | `rain` |
  | 10 | `Rain` | — | `heavy-rain` |
  | 11 | `RainThunder` | — | `thundershowers` |
  | 12 | `Sleet` | — | `sleet` |
  | 13 | `Snow` | — | `snow` |
  | 14 | `SnowThunder` | — | `thundershowers` |
  | 15 | `Fog` | — | `fog` |
  | 20 | `SleetSunThunder` | 120 `Dark_SleetSunThunder` | `thundershowers` |
  | 21 | `SnowSunThunder` | 121 `Dark_SnowSunThunder` | `thundershowers` |
  | 22 | `LightRainThunder` | — | `thundershowers` |
  | 23 | `SleetThunder` | — | `thundershowers` |
  | 24 | `DrizzleThunderSun` | 124 `Dark_DrizzleThunderSun` | `thundershowers` |
  | 25 | `RainThunderSun` | 125 `Dark_RainThunderSun` | `thundershowers` |
  | 26 | `LightSleetThunderSun` | 126 `Dark_LightSleetThunderSun` | `thundershowers` |
  | 27 | `HeavySleetThunderSun` | 127 `Dark_HeavySleetThunderSun` | `thundershowers` |
  | 28 | `LightSnowThunderSun` | 128 `Dark_LightSnowThunderSun` | `thundershowers` |
  | 29 | `HeavySnowThunderSun` | 129 `Dark_HeavySnowThunderSun` | `thundershowers` |
  | 30 | `DrizzleThunder` | — | `thundershowers` |
  | 31 | `LightSleetThunder` | — | `thundershowers` |
  | 32 | `HeavySleetThunder` | — | `thundershowers` |
  | 33 | `LightSnowThunder` | — | `thundershowers` |
  | 34 | `HeavySnowThunder` | — | `thundershowers` |
  | 40 | `DrizzleSun` | 140 `Dark_DrizzleSun` | `light-rain-showers` |
  | 41 | `RainSun` | 141 `Dark_RainSun` | `heavy-rain-showers` |
  | 42 | `LightSleetSun` | 142 `Dark_LightSleetSun` | `light-sleet-showers` |
  | 43 | `HeavySleetSun` | 143 `Dark_HeavySleetSun` | `heavy-sleet-showers` |
  | 44 | `LightSnowSun` | 144 `Dark_LightSnowSun` | `light-snow-showers` |
  | 45 | `HeavySnowSun` | 145 `Dark_HeavySnowSun` | `heavy-snow-showers` |
  | 46 | `Drizzle` | — | `light-rain` |
  | 47 | `LightSleet` | — | `light-sleet` |
  | 48 | `HeavySleet` | — | `heavy-sleet` |
  | 49 | `LightSnow` | — | `light-snow` |
  | 50 | `HeavySnow` | — | `heavy-snow` |

- **Licence and attribution:** Met Éireann Custom Open Data Licence (CC BY 4.0 + concurrent display of unaltered weather warnings; full five statements in the Warnings section above). Forecasts show the compact footer `"Copyright Met Éireann · Source met.ie · Modified from the original"` linked to `https://www.met.ie/about-us/specialised-services/open-data`; warnings carry `"Copyright Met Éireann · Source met.ie"` without a modification note; the Attributions screen carries the copyright/source link, CC BY 4.0 link, Custom Open Data Licence link, modification note and no-liability disclaimer.

## Keskkonnaagentuur (Estonian Environment Agency, probe, 2026-11-28)
- **National text forecast only.** `https://www.ilmateenistus.ee/ilma_andmed/xml/forecast.php` (`?lang=eng`, `?lang=rus`): 4 days split into day and night, with min and max temperature, a `phenomenon` label and prose, plus 6 fixed places and some wind stations. No lat/lon query, no hours, no precipitation amount. About 8 KB, `max-age=60`, no `ETag` or 304. **No CORS.** Docs: https://www.ilmateenistus.ee/teenused/ilmainfo/eesti-prognoos-xml/
- The website's per-place forecast uses `https://ilmmicroservice.envir.ee/api/forecasts/modelForecastByLocation?locationId={id}&lang=et` (plus `&coordinates=lat;lon`), read as plain JSON. Every scripted request got `ENHANCE_YOUR_CALM` or an empty reply (9 attempts, plain and with browser headers). **Unverified:** its format and terms. Place ids come from `https://www.ilmateenistus.ee/wp-json/emhi/locationAutocomplete?location={name}` (Estonia only).
- Terms (Estonian, on the XML page): the published data may be reused if Keskkonnaagentuur is named as the source with a link to www.ilmateenistus.ee. Commercial use isn't mentioned.
- Warnings: `…/xml/hoiatus.php` was empty while MeteoAlarm had 6 active Estonian warnings, so MeteoAlarm is the usable path.
- Radar: WMS `https://ilmgs.envir.ee/geoserver/ilm/wms` (layer `cmp_cap`, EPSG:3857 available) and tiles `https://tiles.envir.ee/tm/tms/1.0.0/ilmateenistus-radar@LEST/{z}/{x}/{y}.png` (Estonian grid, JPEG), both CORS `*`.
- FMI covers Tallinn (see FMI coverage) and MET Norway covers all of Estonia.

## MeteoAlarm (EUMETNET, probe, 2026-11-28)
- Official warnings from 39 European national services in one CAP 1.2 format, run for EUMETNET by GeoSphere Austria. No key. Countries: andorra, austria, belgium, bosnia-herzegovina, bulgaria, croatia, cyprus, czechia, denmark, estonia, finland, france, germany, greece, hungary, iceland, ireland, israel, italy, latvia, lithuania, luxembourg, malta, moldova, montenegro, netherlands, norway, poland, portugal, republic-of-north-macedonia, romania, serbia, slovakia, slovenia, spain, sweden, switzerland, ukraine, united-kingdom. Not Russia (404).
- JSON per country: `https://feeds.meteoalarm.org/api/v1/warnings/feeds-{country}`, `{"warnings":[{"alert":{…, "info":[…]}, "uuid"}]}`, one `info` per language with `event`, `headline`, `description`, `instruction`, `onset`, `expires`, `senderName`, `web`, `parameter` (`awareness_level`, `awareness_type`) and `area` (`polygon` or `geocode`). Not in MeteoAlarm's documentation, see [MeteoAlarm's endpoints](#meteoalarms-endpoints-probe-2026-12-12). The documented Atom feed (`/feeds/meteoalarm-legacy-atom-{country}`) leaves out levels and types.
- The feed also holds warnings that have ended (an Estonian one that expired 2026-11-22 was still listed on 2026-11-28) and `1; green` all-clear messages (70 of 98 Estonian `info` blocks). Filter on `expires` and level.
- `awareness_type`: 1 Wind, 2 snow-ice, 3 Thunderstorm, 4 Fog, 5 high-temperature, 6 low-temperature, 7 coastalevent, 8 forest-fire, 9 avalanches, 10 Rain, 12 flooding, 13 rain-flood, 14 Marine-Hazard, 15 Drought. Estonia's sea-area warnings ("Northern Baltic Sea") are type 1 Wind, so marine warnings can't be dropped by type alone. Parse level and type by the leading number; letter case varies by country.
- Areas: nine countries are verified to send inline polygons: Estonia, United Kingdom, Luxembourg, Switzerland (which also covers Liechtenstein), Slovenia, Latvia, Ukraine, Andorra and Iceland (which also sends an `EMMA_ID` on each area, probe 2026-12-16). Cyprus sends one `EMMA_ID` (`CY001`, the whole island). Malta's feed was empty (`{"warnings":[]}`) on 2026-12-12 and 2026-12-16, so its geometry is **Unverified**. The remaining countries send only region codes (`EMMA_ID`, `NUTS2`, `NUTS3`, `FIPS` for Ireland, `CISORP` for Czechia), with Germany sending `EMMA_ID` + `WARNCELLID` and France mostly `NUTS3`. Language is `en-GB` in most feeds, except Switzerland and Bosnia and Herzegovina which use `en`. Rapid back-to-back requests to `feeds.meteoalarm.org` intermittently returned HTTP 500.
- Region shapes: `MeteoAlarm_Geocodes_2026_11_13.json` (31.5 MB GeoJSON, 2,019 `EMMA_ID` polygons across 30 countries) and `MeteoAlarm_Geocodes-Aliases_2026_11_13.csv` (1,811 rows mapping `NUTS2`, `NUTS3`, `FIPS`, `CISORP` and `WARNCELL` to `EMMA_ID`) live in https://gitlab.com/meteoalarm-pm-group/documents. The repo has no `LICENSE` file and the GeoJSON has no licence metadata, but the shapes are under the same licence and rules as the warnings (terms equivalent to CC BY 4.0 plus the redistribution rules below), verified 2026-12-16. Each feature has only `code`, `country`, `name` and `type` (`EMMA_ID`); no field marks sea areas, but `XX8nn` codes are marine or coastal-water areas (145 features), except Austria's `AT801`–`AT804`, which are districts on land. Names are sometimes garbled (every Portuguese feature is named "Portugal"). Every alias target exists in the GeoJSON, and all 95,575 geocodes in 15 live feeds resolved to a feature (probe 2026-12-16). Before [ADR 0020](adr/0020-preserve-warning-area-boundaries.md) (an estimate that no longer applies): simplified to a 100 m tolerance, the land-only shapes of the countries without inline polygons are about 0.9–1.2 MB gzipped. MeteoAlarm published new versions 2025-08-12, 2025-10-06, 2026-02-20, 2026-07-31 and 2026-11-13. Eurostat GISCO NUTS (`ref-nuts-2024`, checked 2026-12-12) is not usable: its `metadata.xml` restricts public downloads to non-commercial use under EuroGeographics IP, and NUTS does not cover `EMMA_ID`, `FIPS` or `CISORP`.
- Headers: `cache-control: max-age=0, private, must-revalidate`, no `ETag` or `Last-Modified`, no 304. No CORS.
- Vindy pins 1,388 land regions for the 24 countries whose feeds send region codes (2,624 components, 59 regions with 83 holes in all, such as Graz in Graz-Umgebung, kept as holes, plus 19 reviewed self-intersecting components in 17 regions preserved unchanged under even-odd containment) and 588 aliases from the 2026-11-13 release (retrieved 2026-12-20), plus the OpenStreetMap outlines of Monaco, San Marino and Vatican City (ODbL, retrieved 2026-12-20), added to the regions that cover them (see the issuing services below). The CSV includes both `WARNCELL` and `WARNCELLID`. Only the code and alias tables ship in core; the source-precision geometry lives in the pinned `meteoalarm-regions` [boundary tiles](boundary-tiles.md#meteoalarm-regions). The Attributions screen credits the boundaries to EUMETNET – MeteoAlarm (CC BY 4.0) and the small states' outlines to OpenStreetMap contributors (ODbL). Regenerate with `pnpm --filter @vindy/core generate:meteoalarm`.
- Newer APIs: MeteoGate `https://api.meteogate.eu/warnings/` (OGC EDR, no key, CORS `*`, needs a `datetime` window under 24 hours, pages of 100, documented 10-minute delay). MeteoAlarm's own EDR API and MQTT need a token for approved re-users.
- **Terms** (https://meteoalarm.org/en/terms-and-conditions, last updated 2024-03-15, text from `https://cms-visualization.meteoalarm.org/api/v1/content-pages/terms-and-conditions?locale=en`): terms equivalent to CC BY 4.0, plus:
  - Modified information must be redistributed together with the unmodified original.
  - Information for one country must show the name of that country's national service. Information spanning several countries must show "EUMETNET – MeteoAlarm".
  - The time of issue must be included.
  - Internet applications must link to www.meteoalarm.org.
  - Delivery must be real time: **on average under 5 minutes behind MeteoAlarm, never more than 10.**
  - Redistributors must publish: "Time delays between this website and the www.meteoalarm.org website are possible. For the most up-to-date awareness information as published by the participating National Meteorological and Hydrological Services, please refer to www.meteoalarm.org."

### Estonia's feed in practice (saved responses, 2026-12-12 JSON and 2026-12-16 Atom)
- English county areas are "Hiiu county", "Harju county" and so on, with one to five polygons each (islands and coast). The sea, lake and port areas are "Western Gulf of Finland", "Eastern Gulf of Finland", "Northern Baltic Sea", "Northern Gulf of Riga", "Moonsund", "Lake Peipus" and "Port of Tallinn". Haapsalu (58.9431, 23.5414) lies inside Moonsund's polygon.
- `event` is Keskkonnaagentuur's own name with its own level, such as "Snow Level 1" or "Glazed ice Level 1" on a yellow warning, while the Atom title uses MeteoAlarm's type ("Yellow Snow-ice Warning issued for Estonia - Hiiu county"). The JSON's `instruction` was always the link `https://www.rescue.ee/en`, and its `web` Keskkonnaagentuur's warnings page, not meteoalarm.org.
- JSON (2026-12-12): 89 alerts, 392 KB, each with an `et-EE` and an `en-GB` `info`. 77 were `Update`s carrying `references`; none of the alerts they referenced was still in the feed. Every alert had `status` `Actual`; there was no `Cancel`.
- Atom (2026-12-16, `Content-Type: application/atom+xml; charset=utf-8`, `Cache-Control: max-age=0, private, must-revalidate`, no `ETag` or `Last-Modified`): 133 KB, 61 entries for 14 warnings, 41 of them sea, lake or port entries. **One entry per polygon:** an area with five polygons, such as Harju county, comes as five entries with the same `cap:identifier` and `cap:areaDesc`, each linking `https://meteoalarm.org?polygon={uuid},{info},{area},{polygon}`. Every entry was `Actual`, an `Alert` or `Update`, and yellow. Entries that had ended that morning or the day before were still listed. Orange, red, green, `Cancel` and non-`Actual` entries are covered by editing the saved response in the tests.

### MeteoAlarm's endpoints (probe, 2026-12-12)
- **The per-country JSON is not a documented API.** `https://feeds.meteoalarm.org/` lists only the per-country Atom feeds (`/feeds/meteoalarm-legacy-atom-{country}`, with WebSub) and links to the API portal `https://api.meteoalarm.org/`. The portal lists MeteoGate's public OGC EDR and MQTT (WIS2) access, MeteoAlarm's direct EDR and MQTT APIs (token, "for re-users with high customer reach"), a Metadata API v0.1, the Hub API for member services, and the Atom feeds. `/api/v1/warnings/feeds-{country}` appears nowhere; `/api/v1` and `/api/v1/warnings` answer 404. The data's licence (CC BY 4.0 plus the terms above) is the same whichever way it is fetched.
- Each Atom entry links its warning's CAP XML at `https://feeds.meteoalarm.org/api/v1/warnings/feeds-{country}/{uuid}` (`type="application/cap+xml"`), so the per-country JSON is the collection behind links MeteoAlarm publishes, but nothing promises it stays.
- The Atom feed has one entry per polygon and only non-green warnings (12 entries for Estonia against 89 alerts in the JSON). The level is only in the entry title ("Yellow Snow-ice Warning issued for Estonia - Hiiu county"). It answered 406 to `Accept: application/atom+xml` and once 500, and 200 to `Accept: */*`.
- MeteoGate is documented and free, but 10 minutes behind, which breaks MeteoAlarm's 5-minute average. The token APIs need an application. So Vindy used the per-country JSON at first, and moved to the Atom feed in [ADR 0017](adr/0017-meteoalarm-warnings-from-atom-without-full-text.md), after the probe below.

### MeteoAlarm feed sizes and the Atom feed (probe, 2026-12-16)
- Per-country JSON sizes: Netherlands **27.6 MB** (12,382 alerts, of which 12,373 were ended green all-clears for flooding and coastal events that each last about 17 minutes, sent about 1,150 times per region in 6 days), Switzerland **12.2 MB** (312 alerts, each in 5 languages with its polygon repeated per language; polygon text is 84% of the feed), Germany 7.7 MB, Poland 2.4 MB, Spain 1.7 MB, Israel 5.4 MB, Italy 492 KB, Austria 342 KB, France 105 KB.
- `JSON.parse` alone (Node, local machine, median of 5): Netherlands 50.5 ms, Germany 16.7 ms, Switzerland 10.7 ms, Spain 4.1 ms, Poland 3.3 ms, against the Cloudflare free plan's 10 ms of CPU per request.
- Atom feed: Netherlands 36 KB with 18 entries for its 9 current warnings, each warning twice for the same area (once with `cap:geocode` `EMMA_ID`, once with `cap:polygon`), English only. Switzerland 990 B with 0 entries (no warning in force). Israel 185 KB with 72 entries, polygons only, **including warnings that had ended the day before**, so the Atom feed is not always limited to current warnings.
- Each Atom entry carries `cap:event`, `cap:sent`, `cap:onset`, `cap:expires`, `cap:severity`, `cap:certainty`, `cap:urgency`, `cap:message_type`, `cap:status`, `cap:identifier`, `cap:areaDesc` and either `cap:geocode` or `cap:polygon`, plus a link for its area (`https://meteoalarm.org?geocode=EMMA_ID:NL810` or `https://meteoalarm.org?polygon={uuid},…`), a related link for the country (`https://meteoalarm.org?region=NL`) and its CAP XML link. No description, instruction or `awareness_level`. The title starts with the colour ("Yellow Wind Warning issued for The Netherlands - IJsselmeer"). `cap:severity` does not follow the colour everywhere: Israel sent `Minor` on 60 yellow entries. The feed's `<rights>` reads "Licensed under terms equivalent to CC BY 4.0".
- Saved Atom feeds (2026-12-16): France (Météo-France) has 18 entries using `NUTS3`, including `FR813` for Hérault. All nine Dutch (KNMI) pairs are sea areas. Vindy drops both entries of each marine pair and prefers the polygon for land pairs.
- CAP XML per warning: 5.6 KB (Netherlands, 2 languages) to 39 KB (Switzerland, 5 languages), still served after the warning ended.
- Israel (`israel`) sends inline polygons, with sea areas named "Sea - Center", "Sea - North" and "Sea - South".
- Polygon-country Atom feed probe (2026-12-16): `united-kingdom` (992 B), `luxembourg` (988 B), `switzerland` (989 B), `andorra` (985 B) and `iceland` (985 B) had 0 entries (no sea areas observed). `slovenia` (3.8 KB) had 1 polygon entry (`Slovenia / North-East`, no sea areas). `latvia` (210 KB, 69–72 entries) sent inline polygons for land municipalities and cities, and geocode-only entries (`EMMA_ID` `LV801`–`LV804`, no polygons) for its four sea areas (`Central Baltic East`, `Gulf of Riga East`, `Gulf of Riga West`, `Southern Gulf of Riga`), which the geocode sea rule already drops. `ukraine` (350 KB, 98 polygon entries across 13 warnings) sent land oblasts, `Carpathians mountain` and `Autonomous Republic of Crimea`, plus two marine polygon warnings (`Wave height warning` and `Wind warning`) for Black Sea areas (`Open sea of Crimean area of Black sea`, `Open sea of Northwestern area of Black sea`, `Eastern/Western/Southern Crimean area`, `Karkinitsky gulf`, `Dniester estuary`, `Danube Delta`, `Zmiinyi Island`), dropped by Ukraine's `isLand` rule. `israel` (185 KB, 72 polygon entries, saved fixture) had 18 `"Sea - …"` entries (dropped by `isLand`) and 54 land entries, 49 of which had already ended (excluded before resolving current warning areas).

### MeteoAlarm issuing services (probe, 2026-12-16)
Each name is the one the service uses for itself in English, checked against its own site and the `senderName` of a CAP warning MeteoAlarm serves for it (or its English site where the feed was empty). Every feed slug below answered HTTP 200 with an Atom feed whose `<id>` names the country. The polygon-feed countries, Estonia, France and the Netherlands list the names and links in `METEOALARM_COUNTRIES`, from their own sections above.

| Country | Feed slug | Issuing service (link) | Note |
|---|---|---|---|
| Estonia (EE) | `estonia` | Keskkonnaagentuur (ilmateenistus.ee) | Inline polygons; sea, lake and port areas dropped by `isLand` |
| United Kingdom (GB) | `united-kingdom` | Met Office (metoffice.gov.uk) | Inline polygons; feed empty |
| Luxembourg (LU) | `luxembourg` | MeteoLux (meteolux.lu) | Inline polygons; feed empty |
| Switzerland (CH), Liechtenstein (LI) | `switzerland` | MeteoSwiss (meteoswiss.admin.ch) | Inline polygons; feed empty |
| Slovenia (SI) | `slovenia` | Slovenian Environment Agency (meteo.arso.gov.si) | Inline polygons |
| Latvia (LV) | `latvia` | Latvian Environment, Geology and Meteorology Centre (videscentrs.lvgmc.lv) | Inline polygons; sea areas geocode-only (`LV801`–`LV804`) |
| Ukraine (UA) | `ukraine` | Ukrainian Hydrometeorological Center (meteo.gov.ua) | Inline polygons; marine areas dropped by `isLand` |
| Andorra (AD) | `andorra` | Servei Meteorològic Nacional (meteo.ad) | Inline polygons; feed empty |
| Iceland (IS) | `iceland` | Icelandic Meteorological Office (en.vedur.is) | Inline polygons; feed empty |
| Israel (IL) | `israel` | Israel Meteorological Service (ims.gov.il) | Inline polygons; "Sea - …" areas dropped by `isLand` |
| France (FR), Monaco (MC) | `france` | Météo-France (meteofrance.com) | Mostly `NUTS3`; Monaco is covered by the Alpes-Maritimes warnings |
| Netherlands (NL) | `netherlands` | KNMI (knmi.nl) | Each area twice, once with `EMMA_ID` and once with a polygon |
| Austria (AT) | `austria` | GeoSphere Austria (geosphere.at) | `senderName` "GeoSphere Austria" |
| Belgium (BE) | `belgium` | Royal Meteorological Institute of Belgium (meteo.be) | Site: "Royal Meteorological Institute", short RMI; feed empty |
| Bosnia and Herzegovina (BA) | `bosnia-herzegovina` | Federal Hydrometeorological Institute and Republic Hydrometeorological Service of Republika Srpska (fhmzbih.gov.ba) | Two services send to one feed: identifiers `2.49.0.0.70.0.BA…` from the Federation's institute, `2.49.0.0.70.1.BA…` from Republika Srpska's service; the entry names both and links the Federation's |
| Bulgaria (BG) | `bulgaria` | National Institute of Meteorology and Hydrology (meteo.bg) | Feed empty; the English name is **Unverified** on the site, which gave none to the probe |
| Croatia (HR) | `croatia` | Croatian Meteorological and Hydrological Service (meteo.hr) | Site title "DHMZ - Croatian Meteorological and Hydrological Service" |
| Cyprus (CY) | `cyprus` | Department of Meteorology (dom.org.cy) | Feed empty; the site names itself Department of Meteorology |
| Czechia (CZ) | `czechia` | Czech Hydrometeorological Institute (chmi.cz) | Feed empty; the site's English page says CHMI |
| Denmark (DK) | `denmark` | DMI (dmi.dk) | Feed empty; site title "DMI" |
| Greece (GR) | `greece` | Hellenic National Meteorological Service (emy.gr) | `senderName` "Hnms Forecaster"; the site's logo reads Hellenic National Meteorological Service |
| Hungary (HU) | `hungary` | HungaroMet (met.hu) | `senderName` "Hungarian Meteorologial Service"; the site uses HungaroMet |
| Italy (IT), San Marino (SM), Vatican City (VA) | `italy` | Italian Air Force National Meteorological Service (meteoam.it) | `senderName` "Italian Air Force National Meteorological Service" |
| Lithuania (LT) | `lithuania` | Lithuanian Hydrometeorological Service (meteo.lt) | `senderName` adds "under the Ministry of Environment" |
| Malta (MT) | `malta` | Malta International Airport MetOffice (maltairport.com/weather) | Feed empty again; site title "Malta International Airport - MetOffice" |
| Moldova (MD) | `moldova` | Meteorology and Environmental Monitoring Authority (meteo.md) | The English name its site uses; feed empty |
| Montenegro (ME) | `montenegro` | Institute of Hydrometeorology and Seismology (meteo.co.me) | `senderName` only in Montenegrin |
| North Macedonia (MK) | `republic-of-north-macedonia` | National Hydrometeorological Service (uhmr.gov.mk) | `senderName` "National Hydrometeorological Service - Republic of Macedonia" |
| Poland (PL) | `poland` | Institute of Meteorology and Water Management – National Research Institute (imgw.pl) | English site name; `senderName` "IMGW-PIB, Meteorological Forecast Centre" |
| Portugal (PT) | `portugal` | IPMA (ipma.pt) | English site: "Portuguese Institute for Sea and Atmosphere", IPMA throughout |
| Romania (RO) | `romania` | National Meteorological Administration (meteoromania.ro) | Feed empty; the site names itself Administrația Națională de Meteorologie, so the English name is **Unverified** |
| Serbia (RS) | `serbia` | Republic Hydrometeorological Service of Serbia (hidmet.gov.rs) | `senderName` "RHMS Serbia" |
| Slovakia (SK) | `slovakia` | Slovak Hydrometeorological Institute (shmu.sk) | `senderName` "Slovak Hydrometeorological Institute" |
| Spain (ES) | `spain` | AEMET (aemet.es) | `senderName` "AEMET. State Meteorological Agency" |

- Feeds on 2026-12-16 (bytes, entries): Poland 600 KB, 373; Slovakia 199 KB, 131; Spain 140 KB, 90; Croatia 50 KB, 32; Lithuania 49 KB, 31; Portugal 44 KB, 28; Italy 26 KB, 17; Greece 24 KB, 15; Austria 19 KB, 12; Bosnia and Herzegovina 12 KB, 7; Serbia 12 KB, 7; Hungary 9 KB, 5; Montenegro 6 KB, 3; North Macedonia 4 KB, 2. Belgium, Bulgaria, Cyprus, Czechia, Denmark, Malta, Moldova and Romania had 0 entries. All of them sent region codes only (`EMMA_ID`, plus `NUTS3` for Croatia and North Macedonia and `NUTS2` for Hungary), and every code resolved to the bundled shapes or a sea area.
- Sea areas seen: Spain's "Costa - …" (`ES845`–`ES850`), Croatia's coastal sea regions (`HR802`–`HR806`) and Lithuania's "South Eastern Baltic, Curonian Lagoon" (`LT801`), all `XX8nn` and dropped. Austria's feed had no `AT801`–`AT804` entry.
- Saved Atom feeds in `packages/core/fixtures/meteoalarm/`: Austria (12 Styrian, Upper Austrian, Lower Austrian and Salzburg districts, all ended by the time of recording), Estonia, France, Israel, Italy (17 regional entries, including two for Emilia-Romagna, `IT008`, used for San Marino), the Netherlands and Switzerland (described above).
- MeteoAlarm's region shapes have none for Monaco or San Marino, and neither lies inside a French or Italian region shape; Vatican City lies inside Lazio. Their OpenStreetMap outlines (relations 1124039, 54624 and 36989, ODbL) are added to Alpes-Maritimes (`FR029`), Emilia-Romagna (`IT008`) and Lazio (`IT012`). San Marino goes with Emilia-Romagna, whose regional civil protection signed a protocol with San Marino on weather and hydrological risk in 2019, according to an Emilia-Romagna regional act (the protocol itself is **Unverified**).
- Ukraine (`ukraine`, 350 KB, 98 polygon entries): each entry's `cap:areaDesc` lists several areas joined by commas, and its marine warnings list "Danube Delta, Dniester estuary, Eastern Crimean area, Karkinitsky gulf, Open sea of Crimean area of Black sea, Open sea of Northwestern area of Black sea, Southern Crimean area, Western Crimean area, Zmiinyi Island". Ukraine's land rule now names the Danube Delta and Zmiinyi Island too, so a marine warning for only those two areas is dropped as well.

## Europe audit (probe, 2026-12-12)

Live-probed survey of the 38 European countries not already covered above (Finland, Sweden, Norway, Germany, Estonia, France and Russia are in the sections above).

### Official forecast candidates

Very few remaining European countries have a free, keyless, open-licensed point forecast with hourly and daily data and source symbols.

**Strongest keyless candidates:**
- **Ireland — Met Éireann:** `https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast?lat={lat}&long={lon}` (keyless XML in MET Norway's legacy `weatherapi-0.4.xsd` format, no CORS). About 9.6 days (1 h → 3 h → 6 h forecast intervals) with MET.no-style `<symbol>` source symbols, temperature, precipitation, wind/gusts, humidity and pressure. CC BY 4.0 + custom live-forecast terms that require displaying Met Éireann warnings alongside forecasts.
- **Lithuania — LHMT:** `https://api.meteo.lt/v1/places/{place-code}/forecasts/long-term` (keyless JSON, no CORS, 180 req/min). About 6.9 days (1 h → 3 h → 6 h forecast intervals) with 19 documented `conditionCode` source symbols. Queries by place code rather than coordinates (`/places` lists 2,444 places with coordinates). **CC BY-SA 4.0** (ShareAlike caveat).
- **Spain — AEMET:** keyless municipality XML at `https://www.aemet.es/xml/municipios_h/localidad_h_{ine}.xml` (48 h hourly) and `https://www.aemet.es/xml/municipios/localidad_{ine}.xml` (7 d daily), ISO-8859-15, no CORS, with `<estado_cielo>` source symbols, keyed by 5-digit INE municipality code. OpenData JSON (`/opendata/api/prediccion/especifica/municipio/{horaria|diaria}/{ine}`) also exists behind a free JWT key. Commercial reuse and redistribution are explicitly permitted under Spanish Law 18/2015 with AEMET attribution.

**Keyless with notable limits:**
- **Austria — GeoSphere Austria:** `https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/nwp-v2-1h-1km?lat_lon={lat},{lon}&parameters=2t,2r,tp,sy,tcc,10fg&format=json` (keyless JSON, CORS `*`, CC BY 4.0, 5 req/s & 240 req/h) with `sy` source symbols (1–30), but **only 61 hours (~2.5 days)**.
- **Denmark — DMI:** OGC EDR `https://opendataapi.dmi.dk/v1/forecastedr/collections/harmonie_dini_sf/position` (keyless CoverageJSON/GeoJSON, CC BY 4.0), but **only ~60 hours**, **no source symbols** (raw physical fields only), and aggressive HTTP 429 rate limits.
- **Luxembourg — MeteoLux (ANA):** `https://metapi.ana.lu/api/v1/metapp/weather?lat={lat}&long={lon}&langcode=en` (keyless JSON, CC0 1.0 Public Domain) with `icon.id`, but **6-hourly forecast intervals** (~5.5 d) returning temperature and wind ranges rather than hourly values.
- **Iceland — Veðurstofa Íslands (IMO):** legacy `https://xmlweather.vedur.is/?op_w=xml&type=forec&lang=en&view=xml&ids={station_id}` (keyless XML, ~9.7 d, 1 h → 3 h → 6 h, English `<W>` text, CC BY 4.0 / IMO terms), but **station-ID only** (no coordinate query).
- **Croatia — DHMZ:** `https://meteo.hr/7d_graf_i_simboli.xml` (keyless XML, Open Licence – Republic of Croatia, 7 d in 1 h / 3 h / 6 h intervals with `simbol` codes), but a **single 6.65 MB national file** for 323 named places with no coordinates inside.

**Undocumented portal JSONs (terms unverified or restricted):**
- **Portugal — IPMA:** documented `/open-data/forecast/meteorology/cities/daily/{id}.json` is 5-day daily only and `api.ipma.pt` `#legal` restricts use to non-profit; undocumented `/public-data/forecast/aggregate/{id}.json` (CORS `*`) gives 71×1 h + 24×3 h + 10×24 h.
- **Slovenia — ARSO:** undocumented SPA JSON (`vreme.arso.gov.si/api/1.0/locations/?lat&lon` → `location/?location=`), 33 h hourly + 6 d 3-hourly + 11 d daily; commercial terms **Unverified**.
- **Latvia — LVĢMC:** official `data.gov.lv` is 71 MB bulk CSVs (CC0); undocumented `videscentrs.lvgmc.lv/data/weather_forecast_for_location_hourly?punkts={id}` returns 10 d JSON (terms **Unverified**).
- **Greece — HNMS / EMY:** undocumented `api.emy.gr/api/microstep/cities/{id}/forecasts` (CORS `*`), 3-hourly over 4 days with SVG symbol names; commercial/redistribution terms **Unverified**.

### Direct keyless warnings (no MeteoAlarm needed)
- **Austria — GeoSphere:** `https://warnungen.zamg.at/wsapp/api/getWarningsForCoords?lat={lat}&lon={lon}&lang=en` (keyless GeoJSON point query, CORS `*`, CC BY 4.0, English).
- **Iceland — IMO:** `https://api.vedur.is/cap/` (keyless CAP JSON/XML/RSS with polygons, CC BY 4.0; `en-GB` **Unverified** while 0 warnings active).
- **Slovakia — SHMÚ:** `https://opendata.shmu.sk/meteorology/weather/alerts/cap/{YYYYMMDD}/{HHMM}/` (keyless CAP 1.2 XML, `sk` + `en-GB`, inline polygons — whereas MeteoAlarm strips them to `EMMA_ID`).
- **Romania — ANM:** `https://opendata.geo.meteoromania.ro/data/warnings/current.geojson` and CAP Atom feed (keyless, CORS `*`, CC BY 4.0, inline polygons, Romanian only).

### 38-country summary

| Country | Official forecast | Direct warnings | MeteoAlarm (`feeds-{slug}`) | Keyless map-ready radar |
|---|---|---|---|---|
| **Denmark (DK)** | DMI EDR (~60 h, no source symbols, CC BY 4.0) | None | `denmark` (`EMMA_ID` only, `en-GB`) | No (HDF5) |
| **Iceland (IS)** | IMO legacy XML (~9.7 d, station-ID only, CC BY 4.0) | Keyless CAP (`api.vedur.is/cap/`, polygons) | `iceland` (0 active, **Unverified**) | No |
| **Ireland (IE)** | **Met Éireann XML** (~9.6 d, keyless, symbols, CC BY 4.0 + must show warnings) | Keyless RSS/CAP/JSON (geocodes only) | `ireland` (`FIPS` only, `en-GB`) | No (HDF5) |
| **United Kingdom (GB)** | Met Office DataHub (key required, 360 req/d cap, no shared keys) | NSWWS (key, polygons) / RSS (text) | `united-kingdom` (**inline polygons**, `en-GB`) | No (S3 HDF5) |
| **Netherlands (NL)** | KNMI (key required, raw GRIB2/NetCDF, CC BY 4.0) | File API (key required) | `netherlands` (mostly `EMMA_ID`, `en-GB`) | No (WMS 403) |
| **Belgium (BE)** | KMI/IRM (raw GRIB only, CC BY 4.0) | CAP XML dir (`NUTS2` only) | `belgium` (`EMMA_ID`/`NUTS2` only, `en-GB`) | No (WMS 403) |
| **Luxembourg (LU)** | MeteoLux JSON (~5.5 d **6-hourly** ranges, keyless, CC0) | Keyless JSON (region enum) | `luxembourg` (**inline polygons**, `en-GB`) | No (static JPG) |
| **Switzerland (CH)** | MeteoSwiss STAC (bulk 30 MB CSV/param, keyless, CC BY 4.0) | None | `switzerland` (**inline polygons**, ~12 MB, `en`) | No (HDF5) |
| **Austria (AT)** | GeoSphere JSON (**61 h**, keyless, symbols, CC BY 4.0) | **Keyless point query** (`warnungen.zamg.at`, EN, CC BY 4.0) | `austria` (`EMMA_ID` only, `en-GB`) | No (NC/GeoJSON) |
| **Spain (ES)** | **AEMET XML** (keyless, 48 h + 7 d, INE code, commercial OK) / JSON (free key) | OpenData CAP (free key) | `spain` (`EMMA_ID` only, `en-GB`) | No (static PNG) |
| **Portugal (PT)** | IPMA JSON (daily doc / hourly undoc; `#legal` says non-profit) | Keyless JSON (PT only, area codes) | `portugal` (`EMMA_ID` only, `en-GB`) | No (static PNG) |
| **Italy (IT)** | ItaliaMeteo MeteoHub (GRIB2, CC BY 4.0) / MeteoAM (paid) | DPC GitHub JSON (IT only, CC BY 4.0) | `italy` (`EMMA_ID` only, `en-GB`) | **Yes** (DPC WMTS, CC BY-SA, no CORS) |
| **Malta (MT)** | None (`maltametoffice.com` & `data.gov.mt` 403) | None (403) | `malta` (0 active, **Unverified**) | No (**Unverified**) |
| **Cyprus (CY)** | None (raw WRF 3 h `.txt` without symbols, CC BY 4.0) | None | `cyprus` (0 active, **Unverified**) | No (PNG/HDF5) |
| **Latvia (LV)** | LVĢMC (71 MB CSVs CC0; undoc portal JSON 10 d) | CSV/JSON (empty on probe) | `latvia` (**inline polygons**, `en-GB`) | No (paid) |
| **Lithuania (LT)** | **LHMT JSON** (~6.9 d, keyless, place-code, **CC BY-SA 4.0**) | None (404) | `lithuania` (`EMMA_ID` only, `en-GB`) | No |
| **Poland (PL)** | IMGW-PIB (raw COSMO GRIB only) | Keyless JSON/XML (`teryt`, PL only) | `poland` (`EMMA_ID` only, `en-GB`) | No (HDF5) |
| **Czechia (CZ)** | ČHMÚ (raw ALADIN GRIB + text JSON, CC BY 4.0) | CAP XML dir (geocodes only, `en-GB`) | `czechia` (`CISORP`+`EMMA_ID` only, `en-GB`) | Partial (fixed PNG) |
| **Slovakia (SK)** | SHMÚ (raw ALADIN GRIB, CC BY 4.0) | **Keyless CAP XML** (**polygons**, `en-GB`) | `slovakia` (`EMMA_ID` only, `en-GB`) | No (HDF5) |
| **Hungary (HU)** | HungaroMet (raw NetCDF grids + text XML) | Zipped XML (micro-region codes) | `hungary` (`NUTS2` only, `en-GB`) | No (PNG/NC) |
| **Romania (RO)** | ANM (raw ALARO-4 GRIB1, CC BY 4.0) | Keyless GeoJSON/CAP (**polygons**, RO only) | `romania` (`NUTS3` only, `en-GB`) | No (GeoZarr/H5) |
| **Bulgaria (BG)** | NIMH (HTML tables only) | None | `bulgaria` (`NUTS3` only, `en-GB`) | No |
| **Slovenia (SI)** | ARSO (undoc SPA JSON, 11 d; terms **Unverified**) | Keyless CAP XML (**polygons**, `en-GB`) | `slovenia` (**inline polygons**, `en-GB`) | No WMS (503) |
| **Croatia (HR)** | DHMZ (6.65 MB 323-place XML, 7 d, no coords, Open Licence) | CAP XML (geocodes only, `en`) | `croatia` (`EMMA_ID`+`NUTS3` only, `en-GB`) | No (PNG/GIF) |
| **Greece (GR)** | HNMS/EMY (undoc portal JSON, 3 h / 4 d; terms **Unverified**) | Keyless JSON CAP (`EMMA_ID`, CORS `*`) | `greece` (`EMMA_ID` only, `en-GB`) | **Yes** (EMY WMS 1.3.0, CORS `*`) |
| **Serbia (RS)** | RHMZ (HTML only) | None | `serbia` (`EMMA_ID` only, `en-GB`) | No (PNG/GIF) |
| **Bosnia & Herz. (BA)** | FHMZ XML (18 places, 4 d AM/PM text only) | None | `bosnia-herzegovina` (`EMMA_ID` only, `en`) | No |
| **Montenegro (ME)** | ZHMS (HTML/SVG only) | None | `montenegro` (`EMMA_ID` only, `en-GB`) | No |
| **North Macedonia (MK)** | UHMR (HTML only) | None | `republic-of-north-macedonia` (`NUTS3` only, `en-GB`) | No (static JPG) |
| **Albania (AL)** | IGJEO (HTML/PDF only, CC BY 4.0) | None | Not in MeteoAlarm (404) | No |
| **Ukraine (UA)** | Ukrhydrometcenter (HTML/app only) | None | `ukraine` (**inline polygons**, `en-GB`) | No (destroyed) |
| **Belarus (BY)** | Belhydromet (forecast 401; obs-only public) | None (401) | Not in MeteoAlarm (404) | No |
| **Moldova (MD)** | SHS (HTML only) | None | `moldova` (`EMMA_ID` only, `en-GB`) | No |
| **Kosovo (XK)** | IHMK (HTML only) | None | Not in MeteoAlarm (404) | No |
| **Andorra (AD)** | SMNA (`/en/json` requires manual approval + fixed IP) | None | `andorra` (**inline polygons**, `en-GB`) | No |
| **Liechtenstein (LI)** | Covered by MeteoSwiss STAC CSVs (CC BY) | None | Via `switzerland` (**inline polygons**, `en`) | No (HDF5) |
| **Monaco (MC)** | Covered by Météo-France (key + GRIB2, Etalab 2.0) | Keyed (`DPVigilance` 401) | No own slug (404); `france` uses `NUTS3` | No (key/BUFR) |
| **San Marino (SM)** | None official (`meteo.sm` is private/paid obs-only) | None | No own slug (404); `italy` uses `EMMA_ID` | Via Italy DPC WMTS |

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
  - **Current location naming probe (2026-12-20)** — Compared 20 public points (11 in Finland) at 2, 3, 4 and 5 decimal places with `zoom=18`, `layer=address`, `format=jsonv2` and `accept-language=fi,en`. Used the first available `neighbourhood`, `quarter` or `suburb` with the settlement name. At five decimals, 17 points had a local name and three had only the settlement under this rule (Suomenlinna, Dublin Spire and Cork English Market). Of those 17, two decimals reproduced 7 labels, three reproduced 15 and four reproduced all 17. Three decimals changed Tulli to Tammela near Tampere station and lost South Bank at London Waterloo. The [Vallikallio point](https://www.openstreetmap.org/node/2275522067) returned Mäkkylänmetsä at two decimals and Vallikallio at three through five. At `zoom=10` even five decimals returned only Espoo. This small urban sample measures agreement with a more precise lookup. A returned label can still be an administrative name such as “Manhattan Community Board 5”. Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
  - Open-Meteo has no reverse geocoding: its geocoding API searches by name or id only.
  - **Languages (probe, 2026-12-12):** `accept-language` takes a list. With `fi`, Stockholm is "Tukholma"; with `sv`, Helsinki is "Helsingfors". A name missing in the first language falls back to the place's local one (Helsinki with `nb` gave the region "Uusimaa"), so the app sends English last: `nb,no,en`.
- **Open-Meteo Geocoding:** GeoNames-based, prefix match from 3 characters (works for search-as-you-type), CORS `*`. Same non-commercial terms as the forecast API. Attribution: "Place search by Open-Meteo.com (GeoNames)" (GeoNames data is CC BY 4.0). https://open-meteo.com/en/docs/geocoding-api
  - **Languages (probe, 2026-12-12):** `language=fi|sv|nb|no` all answer, and any unknown value also returns 200. Names translate where GeoNames has them: Stockholm is "Tukholma" in `fi`, Helsinki "Helsingfors" in `sv`, Tromsø "Tromssa" in `fi`. `nb` has few names and `no` finds more (Göteborg came back under `no` but not `nb` or `en`), so the app sends `no` for Bokmål. Gaps fall back unevenly: Stockholm with `no` gave the English "Stockholm County" with "Sverige". Matching works on local names in any language ("Tukholma" finds Stockholm under `en`).
  - **Get by id (probe and recorded fixtures, 2026-12-12):** `https://geocoding-api.open-meteo.com/v1/get?id={id}&language={lang}` returns a single place object (not wrapped in `results`) with the same fields and `cache-control: public, max-age=86400`. `language` behaves as for search (Prague `3067696` answers `"Praha"` for `fi` and `no`, `"Prag"` for `sv`, `"Prague"` for `en`). An unknown id answers HTTP 400 `{"error":true,"reason":"Location ID not found."}`, and a non-Int32 id answers HTTP 400 with a type error.
  - In practice (probe and recorded fixtures, 2026-11-24): sends `cache-control: public, max-age=86400` with no `Expires`, `Last-Modified`, or `ETag`. 1-character queries always return empty; zero-match responses omit the `results` key (`{"generationtime_ms": ...}`). Results include non-populated GeoNames feature codes (for example glaciers `GLCR`, islands `ISL`, airports `AIRP`), and some territories such as Svalbard (`country_code: "SJ"`) omit the `country` name field while still providing `country_code`, `admin1`, and `timezone`.
  - **Unverified:** whether autocomplete use is explicitly allowed.
- **Not verified:** Photon (komoot, OSM-based, autocomplete) and the free on-device geocoders from Apple (CLGeocoder/MapKit) and Android.

## Rain radar (for the post-v1 radar map)

> Checked 2026-11-23 with live requests; LibreWXR and RainViewer re-probed 2026-12-15. Target: MapLibre GL JS, observed radar loop of about the last hour.

| Source | Coverage | Steps / history | Format | CORS | Terms |
|---|---|---|---|---|---|
| LibreWXR | Global (EUMETNET OPERA in Europe, NOAA MRMS in US, ECCC, JMA, etc. + satellite/ECMWF where no ground radar exists) | 10 min / 2 h past (+ 1 h nowcast, unused) | RainViewer-v2-compatible XYZ PNG tiles (`api.librewxr.net/public/weather-maps.json`), high zoom (verified zoom 10+) | `*`, no key | **CC BY 4.0** (commercial OK with attribution; CC BY-SA 4.0 caveat on Italian DPC tiles). FOSS (AGPL-3.0 self-hostable). Public instance is best-effort with no SLA |
| RainViewer | Global | 10 min / 2 h | XYZ PNG tiles, **max zoom 7** on free tier | `*`, no key | **"Personal and educational use only"**, link attribution. Free tier cut on 2026-01-01 (no nowcast, Universal Blue only, 100 req/min/IP). https://www.rainviewer.com/api/transition-faq.html |
| FMI WMS | Finland | 5 min / 7 days | WMS 1.3.0, works in EPSG:3857 (`{bbox-epsg-3857}` source). Layers `Radar:suomi_dbz_eureffin`, `suomi_rr_eureffin` | `*` | CC BY 4.0. **Unverified:** WMS rate limits |
| SMHI | Sweden | 5 min / about 24 h | Single-frame PNG/GeoTIFF in SWEREF99, HDF5. **No tiles** | `*` | CC BY 4.0 |
| MET Norway Radar 2.0 | Nordics / Norway | 10 min / 3 h+ | RGB PNG, Lambert projection, no transparency. **Not usable as an overlay** | `*`, User-Agent required | NLOD / CC BY |
| NOAA ImageServer | USA | about 2 h | ArcGIS `exportImage`, EPSG:3857 | Allowed (echoes Origin) | Public domain |
| Iowa Environmental Mesonet | Contiguous US | 5 min, archived | **XYZ tiles**: `ridge::USCOMP-N0Q-YYYYMMDDHHMI` | `*`, no key | No published terms, "All rights reserved" ISU. **Unverified:** usage policy |
| EUMETNET OPERA (MeteoGate) | Europe, about 170 radars | 24 h rolling cache | ODIM HDF5. Needs a decode + reproject + tile pipeline | n/a | CC BY 4.0. **Unverified:** current endpoint |
| DWD WMS | Germany | 5 min / about 3 days, plus nowcast | WMS layer `Niederschlagsradar` | `*` | © DWD |
| Italy DPC WMTS | Italy (and San Marino) | 5 min | WMTS/TMS/WMS (`radar-geowebcache.protezionecivile.it`, layers `radar:vmi`, `radar:sri`, `EPSG:900913`) | **No** (needs backend proxy) | CC BY-SA 4.0 |
| Greece EMY WMS | Greece | **Unverified** | WMS 1.3.0 (`api.emy.gr/api/cms/layer`, layers `radar:radar_cmax`, `radar:radar_sri`, `EPSG:3857`) | `*` | **Unverified** (website terms require HNMS/EMY attribution) |

- **LibreWXR** (`api.librewxr.net`, probe 2026-12-15) returns `version: "2.0"` JSON with 12 past frames (2 h, 10-min steps) and 6 nowcast frames, `access-control-allow-origin: *` and `cache-control: public, max-age=300` on tiles, behind Cloudflare. Tiles at zoom 8 and zoom 10 returned HTTP 200. Chosen as the global fallback radar source behind an adapter ([ADR 0016](adr/0016-hybrid-radar-sources-and-direct-tile-loading.md)).
- Sharp 5-minute direct radar is easy in Finland (FMI WMS `Radar:suomi_rr_eureffin`, 500 m), Germany (DWD WMS `dwd:Niederschlagsradar`, 1 km) and the US (NOAA ImageServer). Sweden and Norway at high resolution directly from SMHI/MET Norway would need an offline tiling job, which can't run on Workers, so they use LibreWXR (which composites EUMETNET OPERA).
