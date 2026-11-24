const files = import.meta.glob<string>("../../../../packages/core/fixtures/**/*.{json,xml,txt}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const PREFIX = "../../../../packages/core/fixtures/";

export interface FixtureMeta {
  url: string;
  status: number;
  headers: Record<string, string | null>;
  recordedAt?: string;
}

export interface Fixture {
  meta: FixtureMeta;
  body: string;
}

function file(path: string): string {
  const content = files[PREFIX + path];
  if (content === undefined) throw new Error(`No saved response at packages/core/fixtures/${path}`);
  return content;
}

export function fixture(metaPath: string, bodyPath: string): Fixture {
  return { meta: JSON.parse(file(metaPath)) as FixtureMeta, body: file(bodyPath) };
}

export const FIXTURES = {
  search: {
    helsinki: fixture("openmeteo-geocoding/helsinki.meta.json", "openmeteo-geocoding/helsinki.json"),
    springfield: fixture("openmeteo-geocoding/springfield.meta.json", "openmeteo-geocoding/springfield.json"),
    noMatches: fixture("openmeteo-geocoding/no-matches.meta.json", "openmeteo-geocoding/no-matches.json"),
  },
  fmi: fixture("fmi/helsinki.json", "fmi/helsinki.xml"),
  fmiOutOfCoverage: fixture("fmi/new-york.json", "fmi/new-york.xml"),
  smhi: fixture("smhi/helsinki.meta.json", "smhi/helsinki.body.txt"),
  metno: fixture("metno/helsinki.meta.json", "metno/helsinki.json"),
  nwsPoints: fixture("nws/new-york.points.meta.json", "nws/new-york.points.json"),
  nwsHourly: fixture("nws/new-york.hourly.meta.json", "nws/new-york.hourly.json"),
  openmeteo: fixture("openmeteo/berlin.meta.json", "openmeteo/berlin.json"),
} as const;
