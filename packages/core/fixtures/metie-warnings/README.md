# Met Éireann warnings fixtures

All are Met Éireann's own `warning_IRELAND.json` data, unchanged.

- `empty.json` and `empty.meta.json`: recorded live with `CONTACT=… pnpm --filter @vindy/core record:metie-warnings empty` on 2026-12-13, when no warning was in force. Met Éireann answers `[]` then.
- `donegal.json`: the Internet Archive's capture of 2025-01-24T16:05:54Z (`https://web.archive.org/web/20250124160554id_/https://www.met.ie/Open_Data/json/warning_IRELAND.json`), during Storm Éowyn: a yellow wind warning and a yellow snow-ice warning for Donegal (`EI06`).
- `cork-kerry.json`: the capture of 2025-12-06T05:55:11Z (`…/web/20251206055511id_/…`): one yellow rain warning for Cork and Kerry (`EI04`, `EI11`).
- `blight.json`: the capture of 2021-09-27T04:07:03Z (`…/web/20210927040703id_/…`): a nationwide potato blight notice with `"type": "Blight"` and `"status": "Warning"`, which is not a weather warning.
- `advisory.json`: the capture of 2024-11-17T17:20:32Z (`…/web/20241117172032id_/…`): a nationwide weather advisory with `"status": "Advisory"`.
- `nationwide.json`: the example rainfall warning for all 26 counties in Met Éireann's own feed documentation, *Met Éireann Warning description*, revised 11 June 2020 (`https://www.met.ie/Open_Data/Warnings/Met_Eireann_Warning_description_June2020.pdf`), copied as printed.

None of Met Éireann's recorded descriptions carry HTML markup, so the tests that cover `<p>`, `<br>`, `<ul>`/`<li>` and entities edit a description in the test itself.
