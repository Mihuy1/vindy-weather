# Radar: automatic hybrid radar sources and direct tile loading

Most official sources in Vindy Weather either publish no map-ready radar (SMHI, MET Norway, Met Éireann) or only cover one country. Tying radar strictly to the place source left most places with no radar map at all, while proxying radar image tiles through the backend would add heavy bandwidth to self-hosted and Cloudflare instances.

Each place's **radar source** is chosen automatically from its country, independently of the place source (just like warnings): **FMI** (`Radar:suomi_rr_eureffin` WMS) for Finland (`FI`), and **LibreWXR** (a FOSS, CC BY 4.0 global radar composite built from official networks such as EUMETNET OPERA and NOAA MRMS) everywhere else. Direct official radar sources (such as DWD WMS and NOAA ImageServer) can be added for their countries behind the same adapter interface later. The backend exposes a lightweight `GET /api/radar` route that discovers and caches the exact available observed radar frame timestamps for the last hour, while the browser loads the raster tiles directly from the radar source (both FMI WMS and LibreWXR send `access-control-allow-origin: *`).

## Considered Options

- **Radar only from the place source:** keeps the radar rule tied to the forecast picker, but leaves Sweden, Norway, Ireland, Estonia and Open-Meteo places with no radar, and drops Finland's FMI radar whenever a user switches a Finnish place to MET Norway or SMHI.
- **RainViewer as the global fallback:** capped at zoom 7 (blurry at city scale), restricted to personal/educational use, and its free tier has been cut twice in a year.
- **Client-side timestamp guessing without `/api/radar`:** avoids a backend route, but radar feeds lag wall-clock time unevenly (often 5–10 minutes), causing blank or failed frames and forcing the browser to download and parse large `GetCapabilities` XML directly.
- **Proxy radar tiles through the backend:** keeps every request behind one origin, but pushes high tile bandwidth onto the operator's instance and Cloudflare Worker.

## Consequences

- Every place gets a radar map, with 5-minute, 500 m direct official radar in Finland and 10-minute composite radar elsewhere, without adding a separate radar source picker.
- If a place's chosen radar source is unavailable, the app shows a quiet unavailable notice rather than silently failing over to another radar source.
- LibreWXR's public instance is community-run with no SLA; keeping it behind a radar adapter means it can be swapped or pointed at a self-hosted LibreWXR instance without touching the web app.
- Radar maps show a compact credit naming the radar source and OpenStreetMap, with full credits for LibreWXR (CC BY 4.0 and underlying networks) and OpenFreeMap on the Attributions screen.
