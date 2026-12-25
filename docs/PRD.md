# PRD: Vindy Weather

> Status: **Agreed** (grilling session, 2026-11-23), updated 2026-12-20 to match what is built. Change this document before changing scope.

## 1. Problem

Weather apps that let you pick a *good* source either:

- put the good sources behind a paywall,
- exist only on iOS or only on Android, or
- are on both but still paywall some sources, and have no website.

Meanwhile, many national weather services publish high-quality forecasts as free, open data.

## 2. Product in one sentence

A free, ad-free, simple weather app that installs on iOS, Android and desktop and lets you choose which weather service your forecast comes from.

## 3. Principles

1. **Free, forever.** No paywall, no "pro" tier, no locked sources. An optional donation link is allowed later, but donating unlocks nothing.
2. **No ads, no tracking.** No analytics of any kind. Crash reporting, if ever added, must be anonymous and opt-in.
3. **Simple.** One job: show the forecast for your places from the source you trust.
4. **One app everywhere.** A single installable web app (PWA) that works well on iOS, Android and desktop.
5. **Your choice of source.** The user decides where the forecast comes from.
6. **Show what the source says.** Fields appear only when the place source provides them. Nothing is estimated or filled in. Calculating from the source's own numbers is fine when the source doesn't provide that value itself: a day's minimum, maximum and total precipitation from its hours, its daily condition from the hours' conditions by one fixed rule, and the forecast summary's wording from the hours by fixed rules. Estimating a value the source doesn't provide is not.
7. **Open source and self-hostable.** MIT licensed. Runs on your own machine or on Cloudflare.
8. **$0 to run.** No app store fees, no paid hosting, no paid domain.

## 4. Audience and goal

- **The app is built for the author's own daily use first**, but kept ready to go public: every source's terms respected, attribution shown, nothing personal hard-coded.
- **Countries with a national source:** Finland, Sweden, Norway, the US, Germany and Ireland. Places anywhere else work through Open-Meteo. The rest of Europe except Russia, Belarus, Albania and Kosovo, plus Israel, also gets official warnings from its own weather service, through MeteoAlarm.
- Name: **Vindy Weather**. The code lives in a private GitHub repo until the app goes public.

## 5. Source policy

- **Official sources are the core of the app.** **FMI** (Finland), **SMHI** (Sweden), **MET Norway**, **NWS** (US), **DWD via Bright Sky** (Germany) and **Met Éireann** (Ireland). Each is the national source for its country. A source reached through a wrapper (Bright Sky passes on DWD's open data) is still official, see ADR 0004.
- **Open-Meteo** is the only aggregator. Users can choose it for any place. It is the default source only in countries with no national source (ADR 0004).
- **The app labels every source's kind** with a badge, "Official · *Country*" (or "Official · *Country* via *Wrapper*" when the data comes through a wrapper, see ADR 0004) or "Aggregator", wherever a forecast is shown (the place page header) or a source is chosen (the source picker).
- **Each place has its own place source.** It starts as the default source, which the app picks automatically:

  | Place's country | Default source |
  |---|---|
  | Finland | FMI |
  | Sweden | SMHI |
  | Norway | MET Norway |
  | United States and its territories (PR, VI, GU, AS, MP) | NWS |
  | Germany | DWD via Bright Sky |
  | Ireland | Met Éireann |
  | Everywhere else | Open-Meteo |

- The user can switch a place source to any source that covers the place. Sources that don't cover it are never shown. The default source itself can't be changed.
- Attribution required by each license is always visible wherever that source's data appears. Data packaged with the backend, such as Tailte Éireann's county boundaries, is credited on the Attributions screen with any disclaimer its licence asks for.
- Facts about each source: [sources.md](sources.md).

## 6. Built

**Forecast**
- Current conditions, meaning the place source's forecast for the current hour (not observations)
- Hourly forecast: paired with the active **Next 24 hours** (rolling 24 hours from the current hour) or **Tomorrow** (full local calendar day, 00:00–24:00, read from `intervals` so 25-hour DST days aren't clipped) window in English; about 48 hours in non-English UI languages while forecast summaries are English-only
- Daily forecast for up to 10 days, or fewer if the source provides less. Each row shows the short weekday on phones and the weekday with its date number on larger screens, where there is room; screen readers always get the full date
- **Day sheet.** Tapping or clicking any day in the daily forecast opens the **day sheet** — a bottom sheet on phones and a centred modal on larger screens. Screen layout: [mockups/day-sheet.html](mockups/day-sheet.html).
  - **Calendar day switcher:** sits at the top of the sheet and lists every day from the daily forecast (up to 10, horizontally scrollable with a right-edge fade on phones), each showing its weekday, date number (with the selected highlight on the date number only so condition icons keep full contrast), daily condition icon and a Today marker, with `←` / `→` keyboard switching.
  - **Day header and forecast summary:** shows the selected date, daily condition icon, high/low and close button, followed by the single-day **forecast summary** (without repeating the high/low). `describeDayForecast` covers 1-, 3- and 6-hour forecast intervals using the same fixed day-part rules, while 12-hour-only days and non-English UI languages hide the summary text for now.
  - **Forecast intervals chart:** renders a chart for 1-, 3- and 6-hour days (no duplicate horizontal interval strip underneath) with an honest time axis, smooth temperature curve, freezing reference line when crossing 0°, true-width precipitation bars (with mm labels on larger screens, simplified without bar labels on phones), evenly spaced hour labels in the locale's clock (about 5–6 columns on phones, up to 8 on larger screens), wind arrows and speeds, and an interactive hover/scrub readout above the chart, where a finger scrubbing the chart on a phone doesn't cover it. With fewer than 3 intervals (12-hour-only days, or Today late in the evening) there is no curve to draw, so the same card shows the one or two intervals side by side in full instead: time, condition, temperature, precipitation and wind.
  - **Today:** shows only Today's remaining (unelapsed) forecast intervals stretched across the full chart width, hiding the summary text once fewer than 6 hours remain in the day. The day highlights cover the same remaining intervals, so late in the day their precipitation can be lower than the whole-day total in the daily forecast.
  - **Day highlights:** a borderless hairline-divided row below the chart (4 columns on larger screens, 2×2 on phones) showing total precipitation (with peak rate), peak wind (with gusts), feels-like range and humidity range — strictly omitting any tile whose place source doesn't provide that field (§3.6).
- Warnings, always from **the government weather service of the place's country**, whatever the place source is, even where that service isn't the national source: FMI, SMHI, MET Norway, NWS, DWD via Bright Sky, Met Éireann (Ireland), and, through MeteoAlarm, the service of every other MeteoAlarm country (such as Météo-France, AEMET or Keskkonnaagentuur), with Liechtenstein, Monaco, San Marino and Vatican City getting the warnings MeteoSwiss, Météo-France and the Italian service issue for them. Hidden where the country's service has no warnings Vindy can use. Only warnings whose area contains the place and that haven't ended are shown, each coloured by its warning level (yellow, orange or red), with at most two on the place page and the rest behind "+N more". Tapping one shows it in full, in the source's own words (markup such as HTML is turned into plain text, without changing a word), except MeteoAlarm warnings, which come without description or instructions: their sheet shows the level, event, times, area, time of issue and issuing service, with a link to the full warning on www.meteoalarm.org ([ADR 0017](adr/0017-meteoalarm-warnings-from-atom-without-full-text.md)). For warnings given by region code, Vindy Weather uses Tailte Éireann's county boundaries for Met Éireann and MeteoAlarm's region shapes for MeteoAlarm, including the additional OpenStreetMap outlines for Monaco, San Marino and Vatican City. It preserves those boundaries at source precision. A place exactly on a shared boundary gets the distinct warnings for all touching warning areas in its country's feed ([ADR 0020](adr/0020-preserve-warning-area-boundaries.md)). Sea areas are left out, as for every source. Warnings are never more than 10 minutes behind the source, and offline they are hidden rather than shown out of date. Screen layout: [mockups/warnings.html](mockups/warnings.html).

  **Status for #146 and #147.** A point on a shared edge matches every area touching it. Both Irish county warnings (Tailte Éireann) and MeteoAlarm region-code warnings use their complete pinned datasets at source precision, including the OpenStreetMap outlines for Monaco, San Marino and Vatican City.
- Source symbols converted into one shared set of conditions, drawn with one icon set (Yr weather symbols, CC BY 4.0, plus 6 adapted icons for freezing drizzle, freezing rain, hail showers, haze, dust and smoke)
- Times shown in the **place's** time zone, with the zone labelled when it differs from the device's
- **Forecast summary.** A sentence or two under the current conditions describing the next 24 hours, such as "Snow until around 11 PM, then cloudy overnight. Low −8°.", written by Vindy Weather's own fixed rules from the place source's hourly forecast, the same way for every source (NWS's own text isn't used, and no AI model is involved, [ADR 0018](adr/0018-forecast-summary-from-fixed-rules-for-every-source.md)). English first: in other UI languages it is hidden until they have their wording. Screen layout: [mockups/forecast-summary.html](mockups/forecast-summary.html) (phone) and [mockups/desktop.html](mockups/desktop.html) (larger screens).
  - **What it says, in order:** precipitation and its timing; otherwise how the sky changes; thunder and fog always; wind whenever notable. At most two weather sentences (thunder is joined to a precipitation sentence, never one of its own), then a wind sentence when wind is notable, never dropped for lack of room, then one temperature: today's high from 03:00 to 17:00, tonight's low from 17:00 to 03:00. The high covers the hours before 18:00 and the low the hours before 06:00, so it switches before the period is nearly over and its value is just the current temperature. No amounts or chance figures, since those are on screen already. Always shown, even when nothing changes ("Clear for the next 24 hours. Low −12°.").
  - **Precipitation follows the icons:** only hours with a precipitation condition count. The chance picks the wording: "slight chance of" under 30%, "chance of" from 30% to 59%, plain from 60% or when the source gives no chance. A stretch of the same type (rain, sleet, snow) is named after its most common condition, ties going to the more severe; a change of type is reported when the second type follows straight on, with no dry hour between, and each side keeps its own chance and "on and off" ("Rain turning to snow around 9 PM", "Rain turning to a slight chance of snow around 10 AM", "Rain turning to on-and-off snow around 9 PM"); with a dry hour or more between, they are separate stretches. Dry gaps of up to 2 hours within a type are bridged, and two or more of them make it "on and off"; longer gaps split it. A second spell is told as "again" in the same sentence ("…, again tomorrow afternoon") only when it has the same condition and the same chance wording and neither spell has thunder its name doesn't already say; otherwise it gets its own sentence. When there are more precipitation sentences than fit, later ones are dropped, except that ones with thunder are kept first.
  - **Thunder** (a thundershowers hour) is always mentioned, with the usual chance and time rules. A stretch named "thundershowers" says it already, and after a leading sky it reads "…, with a chance of thundershowers overnight". Otherwise thunder is joined to the sentence of the precipitation it falls in ("Rain from around 6 PM through the night, with a chance of thundershowers overnight"), from that stretch's first to its last thundershowers hour. Thunder from a stretch whose sentence didn't fit joins the last kept sentence with thunder, as "and again …". Thunder never takes a sentence of its own, so the two weather sentences always have room for fog.
  - **Sky words:** clear and mostly clear are "sunny" in daylight and "clear" otherwise, partly cloudy stays "partly cloudy", mostly cloudy and overcast are "cloudy"; haze, fog, dust and smoke keep their names. Only a change between these groups is reported. A sky lasting under 3 hours isn't reported: its hours count with the sky before it (or, at the start, the one after), and when no sky lasts 3 hours the most common group of the 24 hours is given. A clear sky is "sunny" when most of its hours are in daylight, so polar night is never "sunny".
  - **Sky changes:** without precipitation, one sentence tells up to four skies, so three sky changes, in every forecast summary. When more follow, it ends with "changing again later". Each later sky gets its time by the rules below: the last one says when it starts ("from this evening"), and one in between names the day part it mostly falls in unless its start has a clock time. A sky word that comes back gets "again". With three or more skies the last one starts with "then" (when "changing again later" ends the sentence, only if it has no time or day part of its own): "Cloudy this morning, sunny from around 11 AM, cloudy again this afternoon, then clear from this evening." A sky whose day part would repeat the one before it just says "then": "Sunny this afternoon, cloudy this evening, then clear." In a single-day summary a last sky that starts in the evening is "in the evening", since the day ends there: "Cloudy overnight, sunny in the morning, cloudy again in the afternoon, then clear in the evening." Two skies are worded as "Cloudy this morning, sunny from around 11 AM."
  - **Sky around precipitation:** when precipitation starts later and the dry hours before it are one sky lasting at least 3 hours, the sentence leads with that sky and its day part, or both day parts when it spans two ("Cloudy this morning, rain from around 12 PM into the evening.", "Cloudy this afternoon and evening, …"); the day part the precipitation starts in is left to the precipitation, and a sky spanning more than two day parts gets none. This stays one weather sentence. After the last precipitation stretch, the sky that follows is given ("…, then cloudy overnight", with the day part it mostly falls in, unless the precipitation ends in that same day part: "Rain into tomorrow afternoon, then cloudy."). Only one sky is told before the precipitation and one after, however often the sky changes. The sky that follows is left out when that sky lasts under 3 hours, when it is the same sky the sentence led with, when the last stretch's sentence was dropped, and when that sentence is a change of type, tells a second spell with "again", or has thunder joined to it.
  - **Fog** is always mentioned when it occurs, even when it is too short to change the sky. Fog hours less than 3 hours apart are one spell; the first spell is given, and any later ones together as "again" ("Fog this morning and again this evening"). A spell the sky already names (a foggy sky, or a foggy sky before or after precipitation) isn't given again, but a spell it leaves out still is, as "again" when an earlier spell was foggy sky ("Foggy overnight, sunny from the morning. Fog again this evening.").
  - **Times:** a change within about 6 hours gets a clock time rounded to the nearest hour of the place's clock ("around 11 PM", or "around 23:00" by locale); later ones get a day part: morning 06–12, afternoon 12–18, evening 18–24, overnight 00–06 (without "tomorrow"), then "tomorrow morning" and so on. When it is already 00–06, the night after this evening is "late tonight" instead ("Chance of drizzle late tonight"), so two nights in one summary never share a name. When a start or change has a clock time and the end falls in the same day part, the end gets a clock time too, even beyond 6 hours ("Drizzle from around 7 AM until around 11 AM", not "from around 7 AM into the morning").
  - **Wind** uses Yr's bands on mean wind: "windy" from 10.8 m/s, "strong winds" from 17.2 m/s, judged on the strongest mean wind of the 24 hours, with the highest gust in the user's wind speed unit when the source gives gusts ("Windy, gusts up to 19 m/s."). Wind at or above 10.8 m/s is always said, however many weather sentences there are. It is left out when the source gives no wind.
  - **Short forecasts and Tomorrow:** the rolling window covers up to 24 unelapsed one-hour forecast intervals starting with the hour under way (read from `intervals` so older cached forecasts keep available hours past 48 hours, falling back to `hourly` if `intervals` is missing), and is hidden when it reaches less than 6 hours past now. "For the next 24 hours" is said when the forecast holds a complete 24-hour rolling window (even between hour boundaries).
  - **Next 24 hours ↔ Tomorrow switcher:** warnings sit directly under current conditions, above the forecast summary, so the summary and hourly forecast stay grouped as one unit. On both phones and larger screens (in English for now), the forecast summary sits in a horizontally swipeable card whose header shows the active window (`Next 24 hours` or `Tomorrow · <weekday>`) and a switch button (`Tomorrow →` / `← Next 24 hours`), with subtle page dots (and no duplicate window title on the hourly card while the summary card is visible). Swiping the card, clicking the switch button or dots, or using ← → keys switches both the forecast summary and the hourly forecast underneath. Tomorrow's summary uses the same fixed rules for a single local calendar day: day parts only (`overnight`, `in the morning`, `in the afternoon`, `in the evening`, or `all day` when unchanged), no clock times, no repeated "tomorrow", and both high and low (`High X°, low Y°.`). It always starts on **Next 24 hours** when opening the app or switching places. Offline with an older cached forecast, Tomorrow is hidden if it has no one-hour forecast intervals; with 1–5 hours, Tomorrow's hourly forecast and slide header are shown with the summary text hidden (matching the 6-hour minimum). In non-English UI languages (`fi`, `sv`, `nb`), the switcher and summary remain hidden for now and the hourly forecast stays at about 48 hours.

**Places**
- Search for a place as you type (Open-Meteo's geocoding)
- Save as many places as you like, stored only on the device or in the browser
- Current location, only if the user grants permission. Its name and country come from the coordinates through OpenStreetMap's Nominatim via the backend, which sends only coordinates rounded to three decimal places for naming. Its time zone comes from the device. Show the most specific available neighbourhood, quarter or suburb followed by its city or town (“Vallikallio, Espoo”). Fall back to the city, town or village when there is no more local name. Never show a street, house number or building as the current location. When Vindy Weather checks warning areas, it uses the latest device reading rounded to five decimal places, even if the name stays the same. For saved places it uses the coordinates supplied by Open-Meteo at their original precision.

  **Status for #149.** Saved places keep Open-Meteo's original coordinates (#148). Current location stores five-decimal device readings for feed warnings, keeps four decimals for forecasts and point warnings, and sends three decimals at zoom 18 for neighbourhood naming.
- The app opens on the place viewed last, remembered between launches. Places are swipeable pages, with the current location always first, then the saved places in the user's order. The settings screen adds, removes and reorders places, changes their source, and holds the other settings. Screen layout: [mockups/app.html](mockups/app.html).

**Behaviour**
- The unit system (metric or imperial) defaults from the browser's region setting, with a manual switch. The wind speed unit (m/s, km/h or mph) is a separate setting: it follows the unit system's default until the user picks one
- Precipitation is shown only when some is expected, never as "0 mm" or "5%" on a sunny hour — except in the day sheet and larger-screen hourly chart readouts, where the selected interval (and each interval of a day sheet day with fewer than 3) reports raw source amounts (or `<0.1 mm` / `<0.01 in` when nonzero rounds to zero), `0 mm · <chance>%` when accumulation is known zero with a nonzero chance, or `Dry` when both are known zero, and in the day highlights precipitation tile, which shows `0 mm` on dry days when the source provides precipitation
- Light or dark follows the system setting
- Offline, the app shows the cached forecast, labelled "updated X ago"
- A forecast refreshes when the app or the place is opened, but only after the cached forecast's expiry. Pull-to-refresh is also available. Nothing refreshes in the background.
- The UI comes in English, Finnish, Swedish and Norwegian Bokmål. The UI language follows the browser's preferred languages, with a Language setting to choose one. Warnings and place names (in search, saved places and the current location) come in the UI language when their source has it, otherwise in English, with each saved place's stored name as the fallback. A saved place's heading shows its region after the name, so places with the same name (Leppävaara in Espoo and in North Karelia) can be told apart; the current location's name already includes its municipality. Wording follows each country's own weather service ([translations.md](translations.md))

**Radar map**
- A **radar map** with a **radar loop** of about the last hour of observed **radar frames** (no future nowcast). Each place's **radar source** is chosen automatically from its country, independently of the place source ([ADR 0016](adr/0016-hybrid-radar-sources-and-direct-tile-loading.md)):
  - **FMI** (`Radar:suomi_rr_eureffin` WMS, 5-minute steps) for Finland (`FI`)
  - **LibreWXR** (10-minute steps, CC BY 4.0) everywhere else
- The radar map sits as a compact card at the bottom of the place page (below the daily forecast, locked against pan/zoom so it doesn't fight scrolling or swiping, showing the latest frame static with Play/Pause) and expands to a fullscreen radar map with full pan/zoom, autoplay loop, scrubber, re-centre button and a compact Light → Heavy intensity legend. Offline or on error, it shows a quiet unavailable notice rather than stale rain or silent failover.

**Platforms and deployments**
- An installable web app (PWA): iOS Safari 16.4 or later, plus current Chrome, Edge and Firefox
- Laid out for phones first, with swipeable places
- **Layout for larger screens.** From a window about 1024px wide (desktops, laptops, iPad in landscape), the place's forecast sits in one centred column of at most about 1040px, with places reached through **place tabs** across the top (the default) or a **place sidebar**, chosen in settings. The hourly chart fits the active window's 24 hours (23/25 on DST days) in English — or all 48 hours in non-English UI languages — hovering or tapping it shows one hour in full, and clicking a day opens the day sheet as a centred modal. Phones keep the swipeable pages and open the day sheet as a bottom sheet. Screen layout: [mockups/desktop.html](mockups/desktop.html).
- Accessible basics: text labels for icons and wind directions, WCAG AA contrast in light and dark, reordering without dragging, full keyboard use on desktop
- The self-hosted deployment (Docker Compose) is the main one, with the Cloudflare deployment as a supported alternative

## 7. Next (planned)

1. **Push notifications for warnings** on the user's places, using Web Push. The instance stores the push subscription and rounded coordinates, and deletes them when notifications are turned off.
2. **Choosable forecast layouts.** A few complete looks for the place page that the user picks between in settings, for example a calm full-screen layout led by the current conditions, and a denser card-based one. Every layout shows the same data from the place source and follows the same principles (§3); only the presentation changes. Not yet grilled: names, how many layouts, and how they fit the layout for larger screens are still open.

## 8. Later / maybe

- Comparing sources side by side (the data model allows it, but the app has no UI for it)
- Home-screen widgets
- More languages, Norwegian Nynorsk first
- Observations from the nearest weather station
- A next-hour summary ("Rain starting in 15 min"), which needs minute-level data that only MET Norway and Open-Meteo give
- "Rain starting soon" notifications
- Direct official radar sources for Germany (**DWD** WMS) and the US (**NOAA** ImageServer) behind the same radar adapter interface
- Radar for SMHI and MET Norway (needs an image-processing job)
- More sources
- App Store / Play Store releases (the source logic is designed to be reused)
- Optional donation link

## 9. Out of scope

Decided **not** to do:

- Ads, in any form
- Paid tiers, paywalled sources, or perks for donating
- User accounts, login, or syncing between devices
- Analytics or tracking SDKs
- Estimated, filled-in or blended values when a source lacks a field
- App Store / Play Store apps and Android install files (APKs) for now
- Unofficial radar without clear open reuse terms (e.g. Iowa State Mesonet tiles) or personal-only free tiers (e.g. RainViewer)
- Any feature that costs money to run
- Built-in tunnelling or exposure of an instance (each operator chooses their own, see [self-hosting.md](self-hosting.md))
- Rate limiting or abuse protection for public instances for now

## 10. Success criteria

- The author uses it every day instead of their current weather app for **two weeks**.
- Every source returns a valid forecast for its own country.
- **$0 spent.**
