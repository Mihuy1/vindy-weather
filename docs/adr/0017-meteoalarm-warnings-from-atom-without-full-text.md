# Warnings: MeteoAlarm from its Atom feed, without the full text

> Partly superseded by [ADR 0020](0020-preserve-warning-area-boundaries.md) for warning area boundaries and storage.

MeteoAlarm gives warnings for every country whose weather service has no direct warnings feed in Vindy Weather, which is most of Europe and Israel. Its per-country JSON feed holds the full text, but it is undocumented and some countries' feeds are huge: the Netherlands sends 27.6 MB, almost all of it green all-clears that have already ended, and Switzerland sends 12.2 MB, each polygon repeated in five languages. Just reading the Netherlands feed takes about 50 ms of CPU, against the Cloudflare free plan's 10 ms. The documented Atom feed (`feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-{country}`) is small: 36 KB for the Netherlands. It has one entry per warning area, with the event, the times, the area as a polygon or a region code, and the level as the colour in the title. It has no description or instructions.

We read only the Atom feed, for every MeteoAlarm country including Estonia, and show MeteoAlarm warnings without description or instructions. Instead, the warning links to the full warning on www.meteoalarm.org, using each entry's link for its area. MeteoAlarm's terms don't require the full text: the wording we show is unchanged, the time of issue and the issuing service are shown, and the link leads to the original. The adapter stays a feed adapter ([ADR 0013](0013-warnings-national-feeds-cached-whole-point-filtered-in-core.md)), one cached Atom feed per country. Areas given only as region codes are matched with MeteoAlarm's own region shapes, simplified and bundled in core as [ADR 0015](0015-bundled-official-boundary-polygons-for-geocode-warnings.md) does for Ireland. Their licence (the same as the warnings) was verified on 2026-12-16.

## Considered Options

- **Keep the JSON feed:** has the full text, but the Netherlands, Switzerland and other big feeds would fail as "Warnings unavailable" on the Cloudflare deployment, and the feed is undocumented.
- **Atom plus each warning's CAP XML:** has the full text in every language, but needs one more request per warning, a cache for CAP documents, a limit to stay under Cloudflare's outgoing-request cap (Poland can have 60+ warnings) and a failure mode for a CAP that fails to load.
- **JSON on the self-hosted deployment, Atom plus CAP on Cloudflare:** two parsers and two sets of tests for no visible difference, and the deployments could show different warnings.
- **MeteoGate (OGC EDR):** documented and keyless, but 10 minutes behind, which breaks MeteoAlarm's rule of under 5 minutes behind on average.
- **Direct national feeds for Austria (point query) and Slovakia (CAP with polygons):** two more adapters only to drop the "via MeteoAlarm" badge. Direct feeds are preferred when they add something, as Met Éireann's did (full text, documented, land-only), not by rule.

## Consequences

- `Warning.description` becomes optional. The PRD's "in full, in the source's own words" has an exception for MeteoAlarm.
- Estonia loses the description and instruction it showed from the JSON feed (the instruction was always a link to rescue.ee).
- The level comes from the colour word MeteoAlarm puts in the entry title ("Yellow Wind Warning issued for …"), not from `cap:severity`: Israel's feed sends `Minor` on yellow warnings.
- Region shapes are refreshed by hand with a generate script when MeteoAlarm publishes a new file (five versions from 2025-08 to 2026-11). An area whose code isn't in the bundled shapes was skipped and logged rather than shown to the whole country; [ADR 0020](0020-preserve-warning-area-boundaries.md) replaces that with a failed feed.
- Liechtenstein, Monaco, San Marino and Vatican City get warnings from the Swiss, French and Italian feeds, the services that issue warnings for them.
