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

function savedBody(bodyPath: string, url: string): Fixture {
  return { meta: { url, status: 200, headers: {} }, body: file(bodyPath) };
}

const METNO_CAP_ID = "2.49.0.1.578.0.20261126083856.053";
const METNO_ICE_CAP_ID = "2.49.0.1.578.0.20261212100707.053";
const METNO_SNOW_CAP_ID = "2.49.0.1.578.0.20261211075153.008";

function metnoCap(id: string): Fixture {
  return savedBody(`metno-warnings/cap/${id}.xml`, `https://api.met.no/weatherapi/metalerts/2.0/current?cap=${id}`);
}

export const FIXTURES = {
  search: {
    helsinki: fixture("openmeteo-geocoding/helsinki.meta.json", "openmeteo-geocoding/helsinki.json"),
    springfield: fixture("openmeteo-geocoding/springfield.meta.json", "openmeteo-geocoding/springfield.json"),
    noMatches: fixture("openmeteo-geocoding/no-matches.meta.json", "openmeteo-geocoding/no-matches.json"),
  },
  place: {
    pragueFi: fixture("openmeteo-geocoding/prague.fi.meta.json", "openmeteo-geocoding/prague.fi.json"),
    pragueSv: fixture("openmeteo-geocoding/prague.sv.meta.json", "openmeteo-geocoding/prague.sv.json"),
    notFound: fixture("openmeteo-geocoding/not-found.meta.json", "openmeteo-geocoding/not-found.json"),
  },
  fmi: fixture("fmi/helsinki.json", "fmi/helsinki.xml"),
  fmiOutOfCoverage: fixture("fmi/new-york.json", "fmi/new-york.xml"),
  fmiWarnings: fixture("fmi-warnings/feed.json", "fmi-warnings/feed.xml"),
  smhi: fixture("smhi/helsinki.meta.json", "smhi/helsinki.body.txt"),
  smhiWarnings: fixture("smhi-warnings/feed.meta.json", "smhi-warnings/feed.json"),
  smhiWarningsEdited: fixture("smhi-warnings/feed.meta.json", "smhi-warnings/edited.json"),
  metno: fixture("metno/helsinki.meta.json", "metno/helsinki.json"),
  metnoTromso: fixture("metno/tromso.meta.json", "metno/tromso.json"),
  metnoWarnings: fixture("metno-warnings/oslo.meta.json", "metno-warnings/oslo.json"),
  metnoWarningsCap: metnoCap(METNO_CAP_ID),
  metnoWarningsCaps: {
    [METNO_CAP_ID]: metnoCap(METNO_CAP_ID),
    [METNO_ICE_CAP_ID]: metnoCap(METNO_ICE_CAP_ID),
    [METNO_SNOW_CAP_ID]: metnoCap(METNO_SNOW_CAP_ID),
  } as Readonly<Record<string, Fixture>>,
  nwsPoints: fixture("nws/new-york.points.meta.json", "nws/new-york.points.json"),
  nwsHourly: fixture("nws/new-york.hourly.meta.json", "nws/new-york.hourly.json"),
  nwsWarnings: fixture("nws-warnings/boston.meta.json", "nws-warnings/boston.json"),
  brightskySources: fixture("brightsky/helgoland.sources.meta.json", "brightsky/helgoland.sources.json"),
  brightskyWeather: fixture("brightsky/helgoland.weather.meta.json", "brightsky/helgoland.weather.json"),
  brightskyWarnings: fixture("brightsky-warnings/helgoland.meta.json", "brightsky-warnings/helgoland.json"),
  brightskyWarningsOberstaufen: fixture(
    "brightsky-warnings/severe.oberstaufen.meta.json",
    "brightsky-warnings/severe.oberstaufen.json",
  ),
  meteoalarm: fixture("meteoalarm/atom-estonia.meta.json", "meteoalarm/atom-estonia.xml"),
  meteoalarmSwitzerland: fixture("meteoalarm/atom-switzerland.meta.json", "meteoalarm/atom-switzerland.xml"),
  metie: fixture("metie/dublin.json", "metie/dublin.xml"),
  fmiRadar: fixture("fmi-radar/capabilities.meta.json", "fmi-radar/capabilities.xml"),
  librewxr: fixture("librewxr/weather-maps.meta.json", "librewxr/weather-maps.json"),
  metieWarnings: fixture("metie-warnings/empty.meta.json", "metie-warnings/empty.json"),
  metieWarningsCorkKerry: savedBody("metie-warnings/cork-kerry.json", "https://www.met.ie/Open_Data/json/warning_IRELAND.json"),
  openmeteo: fixture("openmeteo/berlin.meta.json", "openmeteo/berlin.json"),
  openmeteoKardla: fixture("openmeteo/kardla.meta.json", "openmeteo/kardla.json"),
  nominatim: {
    vallikallio: fixture("nominatim/vallikallio.meta.json", "nominatim/vallikallio.json"),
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

const FMI_TRAFFIC_ID = "urn:oid:2.49.0.1.246.0.0.2026.28490849.47319883865070637693896504865793868268";
const FMI_TRAFFIC_ONSET = "2026-11-28T11:00:00+02:00";
const FMI_TRAFFIC_EXPIRES = "2026-11-29T00:00:00+02:00";

export interface FmiWarningEdit {
  event: string;
  level: "yellow" | "orange" | "red";
  onset: string;
  ends: string;
}

export function withFmiWarnings(base: Fixture, edits: readonly FmiWarningEdit[]): Fixture {
  const body = base.body;
  const firstEntry = body.indexOf("<entry>");
  const identifier = body.indexOf(`<identifier>${FMI_TRAFFIC_ID}</identifier>`);
  if (firstEntry < 0 || identifier < 0) throw new Error("The FMI warnings fixture has no traffic weather alert");
  const start = body.lastIndexOf("<entry>", identifier);
  const end = body.indexOf("</entry>", identifier) + "</entry>".length;
  const traffic = body.slice(start, end);
  const entries = edits.map(({ event, level, onset, ends }, index) =>
    traffic
      .replaceAll(FMI_TRAFFIC_ID, `${FMI_TRAFFIC_ID}.${index + 1}`)
      .replace("<event>Traffic weather warning</event>", `<event>${event}</event>`)
      .replaceAll("<value>yellow</value>", `<value>${level}</value>`)
      .replaceAll(FMI_TRAFFIC_ONSET, onset)
      .replaceAll(FMI_TRAFFIC_EXPIRES, ends),
  );
  return { meta: base.meta, body: `${body.slice(0, firstEntry)}${entries.join("\n")}\n</feed>\n` };
}

export interface MetieWarningEdit {
  issued: string;
  description?: string;
}

export function withMetieWarning(base: Fixture, { issued, description }: MetieWarningEdit): Fixture {
  const warnings = JSON.parse(base.body) as Record<string, unknown>[];
  const first = warnings[0]!;
  const shift = Date.parse(issued) - Date.parse(String(first.updated));
  const shifted = (value: unknown) => new Date(Date.parse(String(value)) + shift).toISOString();
  for (const warning of warnings) {
    for (const field of ["issued", "updated", "onset", "expiry"]) {
      if (typeof warning[field] === "string") warning[field] = shifted(warning[field]);
    }
  }
  if (description !== undefined) first.description = description;
  return { meta: base.meta, body: JSON.stringify(warnings) };
}
