import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import { dwd, fmi, metie, metno, nws, openmeteo, smhi, SOURCE_NAMES, type SourceAdapter, type SourceId } from "@vindy/core";
import { createApp, type ErrorBody, type SourcesResponse } from "./app.ts";

const config = { contact: "test@example.com" };
const unusedFetch: typeof fetch = () => {
  throw new Error("GET /api/sources must not make network requests");
};

const ADAPTERS: Record<SourceId, SourceAdapter> = { fmi, smhi, metno, nws, dwd, metie, openmeteo };

function makeClient(adapters?: Partial<Record<SourceId, SourceAdapter>>) {
  return testClient(createApp({ config, fetch: unusedFetch, ...(adapters ? { adapters } : {}) }));
}

function sourcesPath(query: Record<string, string>): string {
  return `/api/sources?${new URLSearchParams(query)}`;
}

async function getSources(query: { country: string; lat: string; lon: string }): Promise<SourcesResponse> {
  const res = await makeClient().api.sources.$get({ query });
  expect(res.status).toBe(200);
  return (await res.json()) as SourcesResponse;
}

describe("GET /api/sources: query validation", () => {
  const valid = { country: "FI", lat: "60.1699", lon: "24.9384" };
  const invalid: [string, Record<string, string>][] = [
    ["no country", { lat: valid.lat, lon: valid.lon }],
    ["no lat", { country: valid.country, lon: valid.lon }],
    ["no lon", { country: valid.country, lat: valid.lat }],
    ["an empty country", { ...valid, country: "" }],
    ["a one-letter country", { ...valid, country: "F" }],
    ["a three-letter country", { ...valid, country: "FIN" }],
    ["a numeric country", { ...valid, country: "12" }],
    ["lat above 90", { ...valid, lat: "90.1" }],
    ["lat below -90", { ...valid, lat: "-91" }],
    ["lon above 180", { ...valid, lon: "180.5" }],
    ["lon below -180", { ...valid, lon: "-181" }],
    ["a lat that isn't a number", { ...valid, lat: "north" }],
    ["a lon in exponent notation", { ...valid, lon: "2e1" }],
    ["an empty lon", { ...valid, lon: "" }],
  ];

  it.each(invalid)("rejects %s with 400", async (_label, query) => {
    const res = await createApp({ config, fetch: unusedFetch }).request(sourcesPath(query));
    expect(res.status).toBe(400);
    const body = (await res.json()) as ErrorBody;
    expect(body).toEqual({ error: expect.stringMatching(/^Invalid query/) });
  });

  it("names the invalid parameter", async () => {
    const res = await createApp({ config, fetch: unusedFetch }).request(
      sourcesPath({ ...valid, country: "FIN" }),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toMatch(/country/);
  });
});

describe("GET /api/sources: coverage and default source", () => {
  it.each(["FI", "fi"])("returns FMI as default for Finland (%s) with FMI, SMHI and MET Norway", async (country) => {
    const body = await getSources({ country, lat: "60.1699", lon: "24.9384" });
    expect(body.defaultSource).toBe("fmi");
    expect(body.sources.map((s) => s.id)).toEqual(["fmi", "smhi", "metno"]);
  });

  it("returns DWD via Bright Sky as default for Germany with MET Norway, naming the wrapper", async () => {
    const body = await getSources({ country: "DE", lat: "52.52", lon: "13.405" });
    expect(body.defaultSource).toBe("dwd");
    expect(body.sources.map((s) => s.id)).toEqual(["metno", "dwd"]);
    expect(body.sources.find((s) => s.id === "dwd")).toEqual({
      id: "dwd",
      name: "DWD",
      kind: "official",
      attribution: {
        text: "Based on data from Deutscher Wetterdienst",
        url: "https://www.dwd.de/EN/service/legal_notice/legal_notice.html",
      },
      wrapper: { name: "Bright Sky", url: "https://brightsky.dev/" },
    });
  });

  it("doesn't offer DWD via Bright Sky outside Germany, even next to the border", async () => {
    const body = await getSources({ country: "NL", lat: "51.8426", lon: "5.8528" });
    expect(body.defaultSource).toBe("openmeteo");
    expect(body.sources.map((s) => s.id)).toEqual(["metno", "openmeteo"]);
  });

  it("returns Met Éireann as default for Ireland with MET Norway, excluding Open-Meteo", async () => {
    const body = await getSources({ country: "IE", lat: "53.3498", lon: "-6.2603" });
    expect(body.defaultSource).toBe("metie");
    expect(body.sources.map((s) => s.id)).toEqual(["metno", "metie"]);
    expect(body.sources.find((s) => s.id === "metie")).toEqual({
      id: "metie",
      name: "Met Éireann",
      kind: "official",
      attribution: {
        text: "Copyright Met Éireann · Source met.ie · Modified from the original",
        url: "https://www.met.ie/about-us/specialised-services/open-data",
      },
    });
  });

  it("doesn't offer Met Éireann in GB, including Northern Ireland", async () => {
    const body = await getSources({ country: "GB", lat: "54.5973", lon: "-5.9301" });
    expect(body.defaultSource).toBe("openmeteo");
    expect(body.sources.map((s) => s.id)).toEqual(["metno", "openmeteo"]);
  });

  it("matches each returned source's name, kind and attribution to its adapter", async () => {
    const responses = await Promise.all([
      getSources({ country: "FI", lat: "60.1699", lon: "24.9384" }),
      getSources({ country: "US", lat: "40.7128", lon: "-74.006" }),
      getSources({ country: "DE", lat: "52.52", lon: "13.405" }),
      getSources({ country: "IE", lat: "53.3498", lon: "-6.2603" }),
      getSources({ country: "JP", lat: "35.6762", lon: "139.6503" }),
    ]);

    const seen = new Set<SourceId>();
    for (const response of responses) {
      for (const source of response.sources) {
        const adapter = ADAPTERS[source.id];
        expect(source).toEqual({
          id: adapter.id,
          name: SOURCE_NAMES[adapter.id],
          kind: adapter.kind,
          attribution: adapter.attribution,
          ...(adapter.wrapper && { wrapper: adapter.wrapper }),
        });
        seen.add(source.id);
      }
    }
    expect(seen).toEqual(new Set<SourceId>(["fmi", "smhi", "metno", "nws", "dwd", "metie", "openmeteo"]));
  });

  it("returns only registered adapters when custom adapters are passed", async () => {
    const res = await makeClient({ metno, openmeteo }).api.sources.$get({
      query: { country: "FI", lat: "60.1699", lon: "24.9384" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SourcesResponse;
    expect(body.defaultSource).toBe("fmi");
    expect(body.sources.map((s) => s.id)).toEqual(["metno"]);
  });
});
