import { FIXTURES, type Fixture } from "./fixtures.ts";

export type UpstreamService =
  | "search"
  | "place"
  | "fmi"
  | "fmiWarnings"
  | "smhi"
  | "smhiWarnings"
  | "metno"
  | "metnoWarnings"
  | "nws"
  | "nwsWarnings"
  | "brightsky"
  | "brightskyWarnings"
  | "meteoalarm"
  | "metie"
  | "metieWarnings"
  | "openmeteo"
  | "nominatim"
  | "fmiRadar"
  | "librewxr";

export interface FakeUpstream {
  fetch: typeof globalThis.fetch;
  calls: string[];
  callsTo(service: UpstreamService): string[];
  fail(service: UpstreamService, times?: number): void;
}

function serviceOf(url: URL): UpstreamService {
  switch (url.hostname) {
    case "geocoding-api.open-meteo.com":
      return url.pathname === "/v1/get" ? "place" : "search";
    case "opendata.fmi.fi":
      return "fmi";
    case "alerts.fmi.fi":
      return "fmiWarnings";
    case "opendata-download-metfcst.smhi.se":
      return "smhi";
    case "opendata-download-warnings.smhi.se":
      return "smhiWarnings";
    case "api.met.no":
      return url.pathname.startsWith("/weatherapi/metalerts/") ? "metnoWarnings" : "metno";
    case "api.weather.gov":
      return url.pathname.startsWith("/alerts/") ? "nwsWarnings" : "nws";
    case "api.brightsky.dev":
      return url.pathname === "/alerts" ? "brightskyWarnings" : "brightsky";
    case "feeds.meteoalarm.org":
      return "meteoalarm";
    case "openaccess.pf.api.met.ie":
      return "metie";
    case "www.met.ie":
      return "metieWarnings";
    case "api.open-meteo.com":
      return "openmeteo";
    case "nominatim.openstreetmap.org":
      return "nominatim";
    case "openwms.fmi.fi":
      return "fmiRadar";
    case "api.librewxr.net":
      return "librewxr";
    default:
      throw new Error(`The fake upstream has no saved responses for ${url.hostname}`);
  }
}

function searchFixture(url: URL): Fixture {
  const name = url.searchParams.get("name")?.toLowerCase();
  if (name === "helsinki") return FIXTURES.search.helsinki;
  if (name === "springfield") return FIXTURES.search.springfield;
  return FIXTURES.search.noMatches;
}

function placeFixture(url: URL): Fixture {
  const id = url.searchParams.get("id");
  const language = url.searchParams.get("language");
  if (id === "3067696") {
    return language === "sv" ? FIXTURES.place.pragueSv : FIXTURES.place.pragueFi;
  }
  return FIXTURES.place.notFound;
}

function fmiFixture(url: URL): Fixture {
  const lat = Number(url.searchParams.get("latlon")?.split(",")[0]);
  return lat < 50 ? FIXTURES.fmiOutOfCoverage : FIXTURES.fmi;
}

function nominatimFixture(url: URL): Fixture {
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  const saved = Object.values(FIXTURES.nominatim).find((candidate) => {
    const recorded = new URL(candidate.meta.url);
    return Number(recorded.searchParams.get("lat")) === lat && Number(recorded.searchParams.get("lon")) === lon;
  });
  if (!saved) throw new Error(`The fake upstream has no saved Nominatim response for ${lat},${lon}`);
  return saved;
}

function isFollowUp(service: UpstreamService, url: URL): boolean {
  if (service === "nws") return url.pathname.startsWith("/points/");
  if (service === "brightsky") return url.pathname === "/sources";
  if (service === "metnoWarnings") return url.searchParams.has("cap");
  return false;
}

function fixtureFor(service: UpstreamService, url: URL): Fixture {
  switch (service) {
    case "search":
      return searchFixture(url);
    case "place":
      return placeFixture(url);
    case "fmi":
      return fmiFixture(url);
    case "nws":
      return url.pathname.startsWith("/points/") ? FIXTURES.nwsPoints : FIXTURES.nwsHourly;
    case "brightsky":
      return url.pathname === "/sources" ? FIXTURES.brightskySources : FIXTURES.brightskyWeather;
    case "metnoWarnings": {
      const cap = url.searchParams.get("cap");
      if (cap !== null) return FIXTURES.metnoWarningsCaps[cap] ?? FIXTURES.metnoWarningsCap;
      return FIXTURES.metnoWarnings;
    }
    case "nominatim":
      return nominatimFixture(url);
    default:
      return FIXTURES[service];
  }
}

function respond({ meta, body }: Fixture): Response {
  const headers = new Headers();
  for (const [name, value] of Object.entries(meta.headers)) {
    if (value !== null) headers.set(name, value);
  }
  return new Response(body, { status: meta.status, headers });
}

export type UpstreamResponse = Fixture | ((url: URL) => Fixture | Promise<Fixture>);
export type UpstreamResponses = Partial<Record<UpstreamService, UpstreamResponse>>;

export function createFakeUpstream(responses: UpstreamResponses = {}): FakeUpstream {
  const calls: string[] = [];
  const failures = new Map<UpstreamService, number>();
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url.toString());
    const service = serviceOf(url);
    const remaining = failures.get(service) ?? 0;
    if (remaining > 0) {
      failures.set(service, remaining - 1);
      throw new TypeError("fetch failed");
    }
    const override = isFollowUp(service, url) ? undefined : responses[service];
    const selected = typeof override === "function" ? await override(url) : override;
    return respond(selected ?? fixtureFor(service, url));
  };
  return {
    fetch,
    calls,
    callsTo: (service) => calls.filter((call) => serviceOf(new URL(call)) === service),
    fail(service, times = Infinity) {
      failures.set(service, times);
    },
  };
}
