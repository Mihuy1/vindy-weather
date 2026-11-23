# PRD: Vindy Weather

> Status: **Agreed** (grilling session, 2026-11-23). Change this document before changing scope.

## 1. Problem

Weather apps that let you pick a *good* source either:

- put the good sources behind a paywall,
- exist only on iOS or only on Android, or
- are on both but still paywall some providers, and have no website.

Meanwhile, many national weather services publish high-quality forecasts as free, open data.

## 2. Product in one sentence

A free, ad-free, simple weather app that installs on iOS, Android and desktop and lets you choose which official weather service your forecast comes from.

## 3. Principles

1. **Free, forever.** No paywall, no "pro" tier, no locked providers. An optional donation link is allowed later, but donating unlocks nothing.
2. **No ads, no tracking.** No analytics of any kind. Crash reporting, if ever added, must be anonymous and opt-in.
3. **Simple.** One job: show the forecast for your places from the source you trust.
4. **One app everywhere.** A single installable web app (PWA) that works well on iOS, Android and desktop.
5. **Your choice of source.** The user decides where the forecast comes from.
6. **Show what the source says.** Fields appear only when the chosen source provides them. Nothing is estimated or filled in.
7. **Open source and self-hostable.** MIT licensed. Runs on your own machine or on Cloudflare's free plan.
8. **$0 to run.** No app store fees, no paid hosting, no paid domain.

## 4. Audience and goal for v1

- **v1 is built for the author's own daily use**, but kept ready to go public: every source's terms respected, attribution shown, nothing personal hard-coded.
- **Launch area:** the Nordics (Finland, Sweden, Norway) and the US. Everywhere else works through the fallback source.
- Name: **Vindy Weather**. The code lives in a private GitHub repo until the app goes public.

## 5. Source policy

- **Government weather services are the core of the app.** v1 sources: **FMI** (Finland), **SMHI** (Sweden), **MET Norway**, **NWS** (US).
- **Free open aggregators are allowed only to fill coverage gaps**, and the app labels them as aggregators. v1: **Open-Meteo**.
- **Each saved place has its own source.** Defaults:

  | Location | Default source |
  |---|---|
  | Finland | FMI |
  | Sweden | SMHI |
  | Norway | MET Norway |
  | United States | NWS |
  | Everywhere else | Open-Meteo |

- The user can switch a place to any source that covers it. Sources that don't cover it are never shown.
- Attribution required by each license is always visible wherever that source's data appears.
- The app must not look like Yr (MET Norway's terms).
- Facts about each source: [providers.md](providers.md).

## 6. In scope (v1)

**Forecast**
- Current conditions, meaning the chosen source's forecast for the current hour (not station readings)
- Hourly forecast for about 48 hours
- Daily forecast for as many days as the source provides
- Official warnings, always from **the national service of the location's country** (FMI, SMHI, MET Norway, NWS), whatever forecast source is selected. Hidden where no warnings feed exists.
- One shared set of weather conditions, drawn with one icon set (Meteocons, MIT), whatever the source
- Times shown in the **location's** time zone, with the zone labelled when it differs from the device's

**Places**
- Search for a city as you type (Open-Meteo's location search)
- Save as many places as you like, stored only on the device or in the browser
- Current location, only if the user grants permission
- The app opens on the first saved place. Places are swipeable pages or tabs, and a separate screen adds, removes and reorders them and changes their source.

**Behaviour**
- Units default to metric or imperial from the browser's region setting, with a manual switch
- Light or dark follows the system setting
- Offline, the app shows the last forecast it downloaded, labelled "updated X ago"
- A forecast refreshes when the app or the place is opened, but only once its cached copy has expired. Pull-to-refresh is also available. Nothing refreshes in the background.
- English UI, with translation set up from day one

**Platform**
- An installable web app (PWA): iOS Safari 16.4 or later, plus current Chrome, Edge and Firefox
- Self-hosted backend (Docker Compose) as the main deployment, with Cloudflare Workers as a supported alternative

## 7. Next after v1 (planned)

1. **Push notifications for official warnings** on saved places, using Web Push. The server stores the push subscription and rounded locations, and deletes them when notifications are turned off.
2. **Rain radar map** showing about the last 30 minutes up to the latest frame. Radar comes from **the source the user picked** for that place, and only if that source offers map-ready radar. At launch:
   - **FMI** (WMS)
   - **NWS/NOAA** (official ImageServer)

   For any other source, the map is hidden.

## 8. Later / maybe

- Comparing sources side by side (the data model allows it, but v1 has no UI for it)
- Home-screen widgets
- More languages: Finnish, Swedish, Norwegian first
- Readings from the nearest weather station
- "Rain starting soon" notifications
- Radar for SMHI and MET Norway (needs an image-processing job)
- RainViewer as a radar source
- Europe-wide warnings (MeteoAlarm)
- More sources, e.g. DWD (needs backend processing because it has no point-forecast API)
- App Store / Play Store releases (the source logic is designed to be reused)
- Optional donation link

## 9. Out of scope

Decided **not** to do:

- Ads, in any form
- Paid tiers, paywalled sources, or perks for donating
- User accounts, login, or syncing between devices
- Analytics or tracking SDKs
- Estimated, filled-in or blended values when a source lacks a field
- App Store / Play Store apps and Android install files (APKs) in v1
- Radar from sources other than the chosen forecast source, and unofficial radar (e.g. Iowa State Mesonet tiles)
- Any feature that costs money to run
- Built-in tunnelling or exposure of a self-hosted instance (each person who runs a copy chooses their own, see [self-hosting.md](self-hosting.md))
- Rate limiting or abuse protection for public instances in v1
- Looking like Yr/NRK/MET Norway

## 10. Success criteria (v1)

- The author uses it every day instead of their current weather app for **two weeks**.
- Every v1 source returns a valid forecast for its home region.
- **$0 spent.**
