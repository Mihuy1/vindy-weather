import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import { fmi, metno, nws, openmeteo, smhi, SOURCE_NAMES, type SourceAdapter, type SourceId } from "@vindy/core";
import { createApp, type ErrorBody, type SourcesResponse } from "./app.ts";

const config = { contact: "test@example.com" };
const unusedFetch: typeof fetch = () => {
  throw new Error("GET /api/sources must not make network requests");
};

const ADAPTERS: Record<SourceId, SourceAdapter> = { fmi, smhi, metno, nws, openmeteo };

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
  it("returns FMI as default for Finland with FMI, SMHI and MET Norway, and no Open-Meteo", async () => {
    const body = await getSources({ country: "FI", lat: "60.1699", lon: "24.9384" });
    expect(body.defaultSource).toBe("fmi");
    const ids = body.sources.map((s) => s.id);
    expect(ids).toEqual(["fmi", "smhi", "metno"]);
    expect(ids).not.toContain("openmeteo");
    expect(ids).toContain(body.defaultSource);
  });

  it("returns SMHI as default for Sweden with no Open-Meteo", async () => {
    const body = await getSources({ country: "SE", lat: "59.3293", lon: "18.0686" });
    expect(body.defaultSource).toBe("smhi");
    const ids = body.sources.map((s) => s.id);
    expect(ids).toEqual(["fmi", "smhi", "metno"]);
    expect(ids).not.toContain("openmeteo");
    expect(ids).toContain(body.defaultSource);
  });

  it("returns MET Norway as default for Norway with no Open-Meteo", async () => {
    const body = await getSources({ country: "NO", lat: "59.9139", lon: "10.7522" });
    expect(body.defaultSource).toBe("metno");
    const ids = body.sources.map((s) => s.id);
    expect(ids).toEqual(["fmi", "smhi", "metno"]);
    expect(ids).not.toContain("openmeteo");
    expect(ids).toContain(body.defaultSource);
  });

  it("returns NWS as default for the US with NWS and MET Norway, and no Open-Meteo", async () => {
    const body = await getSources({ country: "US", lat: "40.7128", lon: "-74.006" });
    expect(body.defaultSource).toBe("nws");
    const ids = body.sources.map((s) => s.id);
    expect(ids).toEqual(["metno", "nws"]);
    expect(ids).not.toContain("openmeteo");
    expect(ids).toContain(body.defaultSource);
  });

  it.each([
    ["PR", "18.4655", "-66.1057"],
    ["VI", "18.3358", "-64.8963"],
    ["GU", "13.4443", "144.7937"],
    ["AS", "-14.271", "-170.1322"],
    ["MP", "15.185", "145.7467"],
  ] as const)("returns NWS as default for US territory %s with no Open-Meteo", async (country, lat, lon) => {
    const body = await getSources({ country, lat, lon });
    expect(body.defaultSource).toBe("nws");
    const ids = body.sources.map((s) => s.id);
    expect(ids).toEqual(["metno", "nws"]);
    expect(ids).not.toContain("openmeteo");
    expect(ids).toContain(body.defaultSource);
  });

  it.each([
    ["DE", "52.52", "13.405", ["metno", "openmeteo"]],
    ["JP", "35.6762", "139.6503", ["metno", "openmeteo"]],
    ["DK", "55.6761", "12.5683", ["fmi", "smhi", "metno", "openmeteo"]],
    ["EE", "59.437", "24.7536", ["fmi", "smhi", "metno", "openmeteo"]],
    ["LV", "56.9496", "24.1052", ["fmi", "smhi", "metno", "openmeteo"]],
    ["LT", "54.6872", "25.2797", ["fmi", "smhi", "metno", "openmeteo"]],
  ] as const)(
    "returns Open-Meteo as default for country %s without a national source",
    async (country, lat, lon, expectedIds) => {
      const body = await getSources({ country, lat, lon });
      expect(body.defaultSource).toBe("openmeteo");
      const ids = body.sources.map((s) => s.id);
      expect(ids).toEqual(expectedIds);
      expect(ids).toContain("metno");
      expect(ids).toContain(body.defaultSource);
    },
  );

  it("handles Svalbard under both SJ and NO with defaultSource always among covering sources", async () => {
    const sj = await getSources({ country: "SJ", lat: "78.2232", lon: "15.6267" });
    expect(sj.defaultSource).toBe("openmeteo");
    expect(sj.sources.map((s) => s.id)).toEqual(["metno", "openmeteo"]);
    expect(sj.sources.map((s) => s.id)).toContain(sj.defaultSource);

    const no = await getSources({ country: "NO", lat: "78.2232", lon: "15.6267" });
    expect(no.defaultSource).toBe("metno");
    expect(no.sources.map((s) => s.id)).toEqual(["fmi", "smhi", "metno"]);
    expect(no.sources.map((s) => s.id)).not.toContain("openmeteo");
    expect(no.sources.map((s) => s.id)).toContain(no.defaultSource);
  });

  it("accepts lowercase country codes", async () => {
    const body = await getSources({ country: "fi", lat: "60.1699", lon: "24.9384" });
    expect(body.defaultSource).toBe("fmi");
    expect(body.sources.map((s) => s.id)).toEqual(["fmi", "smhi", "metno"]);
  });

  it("matches each returned source's name, kind and attribution to its adapter", async () => {
    const responses = await Promise.all([
      getSources({ country: "FI", lat: "60.1699", lon: "24.9384" }),
      getSources({ country: "US", lat: "40.7128", lon: "-74.006" }),
      getSources({ country: "DE", lat: "52.52", lon: "13.405" }),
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
        });
        seen.add(source.id);
      }
    }
    expect(seen).toEqual(new Set<SourceId>(["fmi", "smhi", "metno", "nws", "openmeteo"]));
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
