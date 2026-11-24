import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { roundCoordinates, userAgent } from "../src/etiquette.ts";
import type { Coordinates } from "../src/types.ts";

const PLACES: Record<string, Coordinates> = {
  "new-york": { lat: 40.7128, lon: -74.006 },
  anchorage: { lat: 61.2181, lon: -149.9003 },
  "san-juan": { lat: 18.4655, lon: -66.1057 },
  helsinki: { lat: 60.1699, lon: 24.9384 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to NWS in the User-Agent.");
  process.exit(1);
}

const headers = {
  "User-Agent": userAgent(contact),
  Accept: "application/geo+json",
};

const dir = fileURLToPath(new URL("../fixtures/nws/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const [name, coordinates] of Object.entries(PLACES)) {
  const rounded = roundCoordinates(coordinates);
  const pointsUrl = `https://api.weather.gov/points/${rounded.lat},${rounded.lon}`;
  const pointsRes = await fetch(pointsUrl, { headers });
  const pointsBody = await pointsRes.text();
  const pointsMeta = {
    coordinates: rounded,
    url: pointsUrl,
    status: pointsRes.status,
    headers: {
      "cache-control": pointsRes.headers.get("cache-control"),
      expires: pointsRes.headers.get("expires"),
      "last-modified": pointsRes.headers.get("last-modified"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.points.json`, pointsBody);
  await writeFile(`${dir}${name}.points.meta.json`, `${JSON.stringify(pointsMeta, null, 2)}\n`);
  console.log(`${name} points: HTTP ${pointsRes.status}, ${pointsBody.length} bytes`);

  if (pointsRes.status >= 200 && pointsRes.status < 300) {
    const parsed = JSON.parse(pointsBody) as { properties?: { forecastHourly?: string } };
    const forecastHourly = parsed.properties?.forecastHourly;
    if (forecastHourly) {
      const hourlyUrl = `${forecastHourly}?units=si`;
      const hourlyRes = await fetch(hourlyUrl, { headers });
      const hourlyBody = await hourlyRes.text();
      const hourlyMeta = {
        coordinates: rounded,
        url: hourlyUrl,
        status: hourlyRes.status,
        headers: {
          "cache-control": hourlyRes.headers.get("cache-control"),
          expires: hourlyRes.headers.get("expires"),
          "last-modified": hourlyRes.headers.get("last-modified"),
        },
        recordedAt: new Date().toISOString(),
      };
      await writeFile(`${dir}${name}.hourly.json`, hourlyBody);
      await writeFile(`${dir}${name}.hourly.meta.json`, `${JSON.stringify(hourlyMeta, null, 2)}\n`);
      console.log(`${name} hourly: HTTP ${hourlyRes.status}, ${hourlyBody.length} bytes`);
    }
  }
}
