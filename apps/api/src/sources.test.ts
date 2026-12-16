import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import { createApp, type ErrorBody, type SourcesResponse } from "./app.ts";

const config = { contact: "test@example.com" };
const unusedFetch: typeof fetch = () => {
  throw new Error("GET /api/sources must not make network requests");
};

function makeClient() {
  return testClient(createApp({ config, fetch: unusedFetch }));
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
    ["a three-letter country", { ...valid, country: "FIN" }],
    ["lat above 90", { ...valid, lat: "90.1" }],
    ["a lon in exponent notation", { ...valid, lon: "2e1" }],
  ];

  it.each(invalid)("rejects %s with 400", async (_label, query) => {
    const res = await createApp({ config, fetch: unusedFetch }).request(sourcesPath(query));
    expect(res.status).toBe(400);
    const body = (await res.json()) as ErrorBody;
    expect(body).toEqual({ error: expect.stringMatching(/^Invalid query/) });
  });

});

describe("GET /api/sources: coverage and default source", () => {

  it("names the wrapper for Germany’s default source and offers MET Norway and Open-Meteo", async () => {
    const body = await getSources({ country: "DE", lat: "52.52", lon: "13.405" });
    expect(body.defaultSource).toBe("dwd");
    expect(body.sources.map((s) => s.id)).toEqual(["metno", "dwd", "openmeteo"]);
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

});
