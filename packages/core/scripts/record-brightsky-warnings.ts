import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { brightSkyAlertsUrl } from "../src/dwd/warnings.ts";
import { roundCoordinates, userAgent } from "../src/etiquette.ts";
import { openMeteoGeocodingUrl } from "../src/openmeteo/geocoding.ts";
import type { Coordinates } from "../src/types.ts";

const SEVERITIES = ["extreme", "severe", "moderate", "minor"];
const CELLS_PER_SEVERITY = 5;

const FIXED_PLACES: Record<string, Coordinates> = {
  helgoland: { lat: 54.1823, lon: 7.8857 },
  "north-atlantic": { lat: 30, lon: -40 },
};

const QUIET_CANDIDATES: Record<string, Coordinates> = {
  berlin: { lat: 52.52, lon: 13.405 },
  hamburg: { lat: 53.5511, lon: 9.9937 },
  cologne: { lat: 50.9375, lon: 6.9603 },
  frankfurt: { lat: 50.1109, lon: 8.6821 },
  leipzig: { lat: 51.3397, lon: 12.3731 },
};

interface Alert {
  severity: string | null;
  status: string;
  warn_cell_ids: number[];
}

interface AlertsResponse {
  alerts: Alert[];
  location: { warn_cell_id: number; name: string; name_short: string; state: string } | null;
}

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to Bright Sky in the User-Agent.");
  process.exit(1);
}

const headers = { "User-Agent": userAgent(contact), Accept: "application/json" };
const dir = fileURLToPath(new URL("../fixtures/brightsky-warnings/", import.meta.url));
await mkdir(dir, { recursive: true });

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url} answered with HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function record(name: string, coordinates: Coordinates): Promise<void> {
  const url = brightSkyAlertsUrl(coordinates);
  const response = await fetch(url, { headers });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: {
      "cache-control": response.headers.get("cache-control"),
      expires: response.headers.get("expires"),
      "last-modified": response.headers.get("last-modified"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.json`, body);
  await writeFile(`${dir}${name}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
}

async function probe(coordinates: Coordinates): Promise<AlertsResponse | undefined> {
  const response = await fetch(brightSkyAlertsUrl(coordinates), { headers });
  return response.ok ? ((await response.json()) as AlertsResponse) : undefined;
}

async function pointInCell(
  cellId: number,
): Promise<{ name: string; coordinates: Coordinates; answer: AlertsResponse } | undefined> {
  const { location } = await getJson<AlertsResponse>(`https://api.brightsky.dev/alerts?warn_cell_id=${cellId}`);
  if (!location) return undefined;
  const { results = [] } = await getJson<{
    results?: { latitude: number; longitude: number; country_code: string; admin1?: string }[];
  }>(openMeteoGeocodingUrl(location.name_short));
  for (const result of results) {
    if (result.country_code !== "DE") continue;
    const coordinates = roundCoordinates({ lat: result.latitude, lon: result.longitude });
    const answer = await probe(coordinates);
    if (answer?.location?.warn_cell_id === cellId) return { name: slug(location.name_short), coordinates, answer };
  }
  return undefined;
}

function slug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const { alerts } = await getJson<AlertsResponse>("https://api.brightsky.dev/alerts");
console.log(`Germany has ${alerts.length} current alerts`);

for (const [name, coordinates] of Object.entries(FIXED_PLACES)) {
  await record(name, roundCoordinates(coordinates));
}

const recordedCells = new Set<number>();
for (const severity of SEVERITIES) {
  const cells = alerts
    .filter((alert) => alert.status === "actual" && alert.severity === severity)
    .flatMap((alert) => alert.warn_cell_ids)
    .filter((cell) => !recordedCells.has(cell))
    .slice(0, CELLS_PER_SEVERITY);
  for (const cell of cells) {
    const point = await pointInCell(cell);
    if (!point?.answer.alerts.some((alert) => alert.severity === severity)) continue;
    await record(`${severity}.${point.name}`, point.coordinates);
    recordedCells.add(cell);
    break;
  }
}

for (const [name, coordinates] of Object.entries(QUIET_CANDIDATES)) {
  const answer = await probe(coordinates);
  if (answer?.location && answer.alerts.length === 0) {
    await record(`quiet.${name}`, coordinates);
    break;
  }
}
