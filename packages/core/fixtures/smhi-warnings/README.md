# SMHI warnings fixtures

- `feed.json` and `feed.meta.json`: the real IBW warnings response, recorded with `pnpm --filter @vindy/core record:smhi-warnings` on 2026-11-26. It held only `MESSAGE` notices (risk of water shortage in eight counties).
- `edited.json`: a copy of `feed.json` with only these fields changed, because SMHI had no yellow or orange warning live:
  - Warning 3277 (Södermanland County, area 10331): `event` set to Wind (`WIND`, `MET`); the area's `warningLevel` to `YELLOW`, `eventDescription` to `WIND`, `approximateStart` to 2026-11-27T06:00Z, `approximateEnd` added as 2026-11-27T18:00Z, `published` to 2026-11-26T17:45Z, and `descriptions` replaced by made-up `INCIDENT`, `HAPPENS` and `AFFECT` texts.
  - Warning 3257 (Uppsala County, area 10252): `event` set to Snow (`SNOW`, `MET`); the area's `warningLevel` to `ORANGE`, `eventDescription` to `SNOW`, `approximateStart` to 2026-11-26T15:00Z, `approximateEnd` added as 2026-11-27T12:00Z, `published` to 2026-11-26T12:30Z, and `descriptions` replaced by made-up `INCIDENT` and `AFFECT` texts.
  - Warning 3181 (Jönköping County, area 10013): only the area's `warningLevel` set to `YELLOW`, so there is a yellow warning running until further notice. Like every real `MESSAGE` area in the feed, it has no `approximateEnd`, and its event and texts are SMHI's own.
  - Everything else, including the polygons and the five other `MESSAGE` notices, is unchanged.
