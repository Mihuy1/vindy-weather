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
  metnoTromso: fixture("metno/tromso.meta.json", "metno/tromso.json"),
  nwsPoints: fixture("nws/new-york.points.meta.json", "nws/new-york.points.json"),
  nwsHourly: fixture("nws/new-york.hourly.meta.json", "nws/new-york.hourly.json"),
  openmeteo: fixture("openmeteo/berlin.meta.json", "openmeteo/berlin.json"),
  nominatim: {
    helsinki: fixture("nominatim/helsinki.meta.json", "nominatim/helsinki.json"),
    utsjoki: fixture("nominatim/utsjoki.meta.json", "nominatim/utsjoki.json"),
    newYork: fixture("nominatim/new-york.meta.json", "nominatim/new-york.json"),
    balticSea: fixture("nominatim/baltic-sea.meta.json", "nominatim/baltic-sea.json"),
    svalbard: fixture("nominatim/svalbard.meta.json", "nominatim/svalbard.json"),
  },
} as const;

export function withFmiHour(base: Fixture, isoTime: string, values: Readonly<Record<string, number>>): Fixture {
  const fields = [...base.body.matchAll(/<swe:field name="([^"]+)"/g)].map((match) => match[1]!);
  const epoch = String(Date.parse(isoTime) / 1000);
  const lines = base.body.split("\n");
  const positionsStart = lines.findIndex((line) => line.includes("<gmlcov:positions>"));
  const tuplesStart = lines.findIndex((line) => line.includes("<gml:doubleOrNilReasonTupleList>"));
  const row = lines.slice(positionsStart + 1).findIndex((line) => line.trim().split(/\s+/)[2] === epoch);
  if (row < 0) throw new Error(`The FMI fixture has no hour at ${isoTime}`);
  const index = tuplesStart + 1 + row;
  const cells = lines[index]!.trim().split(/\s+/);
  for (const [name, value] of Object.entries(values)) {
    const column = fields.indexOf(name);
    if (column < 0) throw new Error(`The FMI fixture has no ${name} field`);
    cells[column] = String(value);
  }
  lines[index] = `                ${cells.join(" ")} `;
  return { meta: base.meta, body: lines.join("\n") };
}

interface NwsHourlyBody {
  properties: { periods: { startTime: string; probabilityOfPrecipitation: { value: number | null } }[] };
}

export function withNwsHourChance(base: Fixture, isoTime: string, chance: number | null): Fixture {
  const body = JSON.parse(base.body) as NwsHourlyBody;
  const target = Date.parse(isoTime);
  const period = body.properties.periods.find((candidate) => Date.parse(candidate.startTime) === target);
  if (!period) throw new Error(`The NWS fixture has no hour at ${isoTime}`);
  period.probabilityOfPrecipitation.value = chance;
  return { meta: base.meta, body: JSON.stringify(body) };
}
