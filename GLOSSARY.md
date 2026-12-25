# Vindy Weather

A free, ad-free weather app where the user chooses which weather service each forecast comes from.

## Language

### Sources

**Source**:
A weather service that Vindy Weather can get forecasts from, such as FMI or Open-Meteo.
_Avoid_: provider, API, service, data provider

**Official source**:
A source whose forecasts come from a government weather service, such as FMI, SMHI, MET Norway or NWS, whether Vindy Weather gets them from the service itself or through a wrapper. The app labels it "Official · _Country_", or "Official · _Country_ via _Wrapper_" when it comes through a wrapper.
_Avoid_: government service, national institute, met office

**Wrapper**:
A third-party service that passes on one government weather service's own data without blending it with others, such as Bright Sky for DWD. A source reached through a wrapper is still an official source.
_Avoid_: proxy, mirror, unofficial API

**Aggregator**:
A source that blends weather models from several services. It is the default source only for places in a country with no national source, and the user can choose it for any place. The app labels it "Aggregator".
_Avoid_: fallback, third-party source

**National source**:
The official source responsible for a particular country, such as FMI for Finland. Some countries have none.
_Avoid_: home source, country source

**Country with a national source**:
The phrase to use when the rules depend on whether a place's country has a national source.
_Avoid_: launch area, supported country, fallback area, rest of world

**Coverage**:
The area where a source provides forecasts. A source **covers** a place when the place is inside its coverage.
_Avoid_: supported area, region

**Attribution**:
The credit and link that a source's license requires wherever its data is shown.
_Avoid_: credits, copyright line

### Places

**Place**:
An entry in the user's list, with a name, coordinates, country, time zone and place source.
_Avoid_: location, saved location, city

**Current location**:
The place whose coordinates come from the user's device, only with the user's permission.
_Avoid_: my location, GPS place

**Coordinates**:
A latitude and longitude point.
_Avoid_: location, position, latlon

**Default source**:
The source a place gets automatically when it's added: its national source if there is one, otherwise an aggregator.
_Avoid_: fallback source, built-in default

**Place source**:
The source a place currently uses. It starts as the default source, and the user can switch it to any source that covers the place.
_Avoid_: chosen source, selected source, current source, preferred source

**Place navigation**:
How the user moves between places on a larger screen: place tabs or the place sidebar. On a phone, places are swipeable pages instead.
_Avoid_: layout setting, navigation mode, desktop mode

**Place tabs**:
The row of places across the top of a larger screen, one tab per place. The default place navigation.
_Avoid_: tab bar, top bar, place bar

**Place sidebar**:
The list of places down the left side of a larger screen, each with its condition and temperature.
_Avoid_: sidebar menu, place list, drawer

### Weather

**Forecast**:
Everything one source says about one place's weather at a given moment: the current conditions, the hourly forecast and the daily forecast.
_Avoid_: weather data, report

**Current conditions**:
The place source's forecast for the current hour.
_Avoid_: now, current weather, observations

**Hourly forecast**:
The forecast in one-hour forecast intervals, covering the next 24 hours and tomorrow (up to about 48 hours ahead).
_Avoid_: hourlies

**Daily forecast**:
The forecast day by day, for up to 10 days, or fewer if the source provides less.
_Avoid_: long-range, 10-day

**Day sheet**:
The sheet opened from a day in the daily forecast — a bottom sheet on phones and a centred modal on larger screens — showing that day's forecast summary, forecast intervals and day highlights, with a calendar day switcher to step between days.
_Avoid_: day detail, day modal, day popup, expanded day

**Forecast interval**:
The stretch of time a source gives one set of values for: one hour early in the forecast, and 3, 6 or 12 hours further out. An amount such as precipitation is the total over the whole interval.
_Avoid_: step, period, time slot

**Precipitation chance**:
The likelihood, in percent, that at least the source's threshold of precipitation (such as 0.1 mm) falls at the place during a forecast interval. It says nothing about how much falls or for how long.
_Avoid_: PoP, probability, chance of rain

**Precipitation range**:
The low and high precipitation amount a source expects for a forecast interval, such as 0.2–1.4 mm.
_Avoid_: interval, uncertainty, spread

**Observation**:
A reading measured at a weather station, as opposed to a forecast.
_Avoid_: current conditions

**Warning**:
An official notice about dangerous weather from the government weather service of the place's country, or, for a country without one, from the neighbouring country's service that issues warnings for it (MeteoSwiss for Liechtenstein, for example). It comes from that service even when the service isn't the country's national source.
_Avoid_: alert, advisory, notice

**Warning area**:
The part of a country or territory that a warning applies to. A place can be in several warning areas at once, including where they share a boundary.

**Warning level**:
How serious a warning is, on one scale for every source: yellow, orange or red.
_Avoid_: severity, awareness level, colour

**Source symbol**:
A source's own code describing the weather, such as FMI's `31` or MET Norway's `lightrainshowers_day`.
_Avoid_: weather code, icon

**Condition**:
One of Vindy Weather's own weather states, such as light rain showers, each shown with one icon in a day and a night version. Every source symbol maps to one condition.
_Avoid_: weather code, icon, symbol, night condition

**Daylight**:
Whether the sun is up at the place during a given hour of the forecast. It decides whether a condition is shown with its day or night icon.
_Avoid_: day/night variant, night symbol, is-day

**Daily condition**:
The one condition that stands for a whole day in the daily forecast.
_Avoid_: daily symbol, day icon, summary condition

**Forecast summary**:
A short text describing the next 24 hours or a single day of a place's forecast, written by Vindy Weather from the place source's own numbers by one fixed rule, the same for every source.
_Avoid_: narrative, outlook, description, AI summary

**Sky**:
One stretch of similar cloud cover, haze, fog, dust or smoke in a forecast summary, such as "sunny" or "cloudy". A summary counts the sky at its start as the first one.
_Avoid_: sky run, sky condition

**Sky change**:
The move from one sky to the next in a forecast summary. Four skies have three sky changes between them.
_Avoid_: weather change

**Unit system**:
Metric or imperial. It decides the units for temperature, precipitation and pressure, and the default wind speed unit.
_Avoid_: units setting, measurement system

**Wind speed unit**:
The unit wind is shown in, chosen separately from the unit system because countries that use the same unit system still show wind differently.
_Avoid_: wind unit setting

### Language

**UI language**:
The language Vindy Weather shows its own text in, and the language it asks sources for when they can give warnings or place names in it. It follows the browser unless the user picks one in settings.
_Avoid_: locale, app language, display language

### Radar

**Radar source**:
The service that supplies radar frames for a place: an official radar when one covers the place, otherwise a global radar composite. Chosen automatically from the place's country, independently of the place source.
_Avoid_: radar provider, radar API

**Radar map**:
The map showing where it's precipitating, drawn from the place's radar source — shown compact on the place page and expandable to fullscreen.
_Avoid_: rain map (fine in the app's own text, not in docs)

**Radar frame**:
One radar image at one moment.
_Avoid_: tile set, snapshot

**Radar loop**:
The observed radar frames from about the last hour up to the latest, played in order.
_Avoid_: animation, timeline

### Freshness

**Cached forecast**:
The last forecast kept for a place, used until its expiry and shown when offline.
_Avoid_: old data, saved forecast

**Expiry**:
The time a forecast should be refreshed: the time the source says, but never more than one hour after it was fetched.
_Avoid_: stale, TTL

### Running Vindy Weather

**Instance**:
One running copy of Vindy Weather.
_Avoid_: server, install, host

**Operator**:
The person who runs an instance and decides how it's reached.
_Avoid_: host, admin, owner

**User**:
A person using the app. The same person can also be an operator, but the two roles are kept separate.
_Avoid_: customer, visitor

**Deployment**:
One way of running an instance. There are two: the **self-hosted deployment** on the operator's own machine and the **Cloudflare deployment**.
_Avoid_: target, platform, environment, runtime

**Platform**:
A kind of device the app runs on: iOS, Android or desktop.
_Avoid_: target
