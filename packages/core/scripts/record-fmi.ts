// Records real FMI forecast responses into fixtures/fmi/, for tests that use a fake fetch.
// Usage (from packages/core): CONTACT=<your email or URL> pnpm record:fmi
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { fmiForecastUrl } from "../src/fmi/fmi.ts";
import type { Coordinates } from "../src/types.ts";

/** The places recorded, by fixture name. */
const PLACES: Record<string, Coordinates> = {
  helsinki: { lat: 60.1699, lon: 24.9384 },
  // Lapland, for night hours (polar night in winter).
  utsjoki: { lat: 69.9077, lon: 27.0262 },
  // Open sea between Gotland and Bornholm: covered, but FMI gives it no country.
  "baltic-sea": { lat: 55.5, lon: 17.0 },
  riga: { lat: 56.9496, lon: 24.1052 },
  vilnius: { lat: 54.6872, lon: 25.2797 },
  // Out of coverage: FMI answers HTTP 400 "No data available".
  "new-york": { lat: 40.7128, lon: -74.006 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to FMI in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/fmi/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const [name, coordinates] of Object.entries(PLACES)) {
  const url = fmiForecastUrl(coordinates, new Date());
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact) } });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: { "cache-control": response.headers.get("cache-control") },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.xml`, body);
  await writeFile(`${dir}${name}.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
}
