import { metieRegionWarnings, type BoundaryFileReader } from "@vindy/core";
import donegalFeed from "../../../../packages/core/fixtures/metie-warnings/donegal.json" with { type: "json" };
import { createApp, type WarningsResponse } from "../../src/app.ts";
import { createMemoryCache } from "../../src/cache.ts";

const DURING_STORM = new Date("2025-01-24T16:05:54Z");
const now = () => DURING_STORM;

const ISLAND_LEFT_OUT_OF_VERSION_1 = { lat: "54.995", lon: "-8.455" };
const ISLAND_IN_BOTH_VERSIONS = { lat: "55", lon: "-8.4575" };
const SEA = { lat: "54.9968", lon: "-8.4584" };
const OUTSIDE_INDEX = { lat: "53.3498", lon: "-6.2603" };

export function createCheckApp(readBoundaryFile: BoundaryFileReader, version: string) {
  return createApp({
    config: { contact: "boundary-check@example.com" },
    cache: createMemoryCache(now),
    now,
    fetch: async () => Response.json(donegalFeed),
    warningsAdapters: { metie: metieRegionWarnings({ id: "ie-counties", version }) },
    readBoundaryFile,
  });
}

export async function checkWarnings(version: string, request: (path: string) => Promise<Response>): Promise<void> {
  const cases = [
    { place: ISLAND_LEFT_OUT_OF_VERSION_1, warned: version === "2" },
    { place: ISLAND_IN_BOTH_VERSIONS, warned: true },
    { place: SEA, warned: false },
    { place: OUTSIDE_INDEX, warned: false },
  ];
  for (const { place, warned } of cases) {
    const query = new URLSearchParams({ country: "IE", ...place });
    const response = await request(`/api/warnings?${query}`);
    const body = await response.text();
    if (response.status !== 200) throw new Error(`Version ${version}, ${query}: HTTP ${response.status} ${body}`);
    const { warnings } = JSON.parse(body) as WarningsResponse;
    if (warnings.length > 0 !== warned) throw new Error(`Version ${version}, ${query}: ${warned ? "no warnings" : body}`);
    console.log(`version ${version} ${query}: ${warnings.map(({ event }) => event).join(", ") || "no warnings"}`);
  }
}
