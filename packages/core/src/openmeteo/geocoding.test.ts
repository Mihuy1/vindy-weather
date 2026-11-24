import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SourceUnavailableError } from "../errors.ts";
import { OPEN_METEO_GEOCODING_ATTRIBUTION } from "./attribution.ts";
import { openMeteoGeocodingUrl, searchOpenMeteoPlaces } from "./geocoding.ts";
import { parseOpenMeteoGeocoding } from "./geocoding-parse.ts";

const helsinki = readFileSync(new URL("../../fixtures/openmeteo-geocoding/helsinki.json", import.meta.url), "utf8");
const springfield = readFileSync(
  new URL("../../fixtures/openmeteo-geocoding/springfield.json", import.meta.url),
  "utf8",
);
const noMatches = readFileSync(
  new URL("../../fixtures/openmeteo-geocoding/no-matches.json", import.meta.url),
  "utf8",
);

describe("parseOpenMeteoGeocoding", () => {
  it("parses the saved Helsinki fixture, keeping non-populated features and omitting absent countryName", () => {
    const results = parseOpenMeteoGeocoding(helsinki);
    expect(results).toHaveLength(5);
    expect(results[0]).toEqual({
      id: "658225",
      name: "Helsinki",
      region: "Uusimaa",
      country: "FI",
      countryName: "Finland",
      coordinates: { lat: 60.1695, lon: 24.9355 },
      timeZone: "Europe/Helsinki",
    });
    expect(results[1]).toEqual({
      id: "2730686",
      name: "Helsinkibreen",
      region: "Svalbard",
      country: "SJ",
      coordinates: { lat: 78.9558, lon: 16.8351 },
      timeZone: "Arctic/Longyearbyen",
    });
    expect(results[1]).not.toHaveProperty("countryName");
    expect(results.map((r) => r.name)).toEqual([
      "Helsinki",
      "Helsinkibreen",
      "Helsinkisaari",
      "Helsinki Airport",
      "Helsinki-Malmi Airport",
    ]);
  });

  it("parses the saved Springfield fixture with disambiguation regions and preserves upstream order", () => {
    const results = parseOpenMeteoGeocoding(springfield);
    expect(results).toHaveLength(10);
    expect(results[0]).toEqual({
      id: "4409896",
      name: "Springfield",
      region: "Missouri",
      country: "US",
      countryName: "United States",
      coordinates: { lat: 37.2153, lon: -93.2982 },
      timeZone: "America/Chicago",
    });
    expect(results.map((r) => r.region)).toEqual([
      "Missouri",
      "Illinois",
      "Massachusetts",
      "Ohio",
      "Tennessee",
      "Kentucky",
      "Georgia",
      "Colorado",
      "Oregon",
      "Virginia",
    ]);
  });

  it("returns an empty array when the results key is absent", () => {
    expect(parseOpenMeteoGeocoding(noMatches)).toEqual([]);
  });

  it("rounds coordinates to 4 decimal places", () => {
    const json = JSON.stringify({
      results: [
        {
          id: 1,
          name: "Test",
          latitude: 60.169529,
          longitude: -24.935451,
          country_code: "fi",
          timezone: "Europe/Helsinki",
        },
      ],
    });
    const results = parseOpenMeteoGeocoding(json);
    expect(results).toEqual([
      {
        id: "1",
        name: "Test",
        country: "FI",
        coordinates: { lat: 60.1695, lon: -24.9355 },
        timeZone: "Europe/Helsinki",
      },
    ]);
    expect(results[0]).not.toHaveProperty("region");
    expect(results[0]).not.toHaveProperty("countryName");
  });

  it("omits empty or whitespace-only region and countryName fields", () => {
    const json = JSON.stringify({
      results: [
        {
          id: 2,
          name: "Longyearbyen",
          latitude: 78.2232,
          longitude: 15.6267,
          country_code: "SJ",
          country: "   ",
          admin1: "",
          timezone: "Arctic/Longyearbyen",
        },
      ],
    });
    const results = parseOpenMeteoGeocoding(json);
    expect(results).toHaveLength(1);
    expect(results[0]).not.toHaveProperty("region");
    expect(results[0]).not.toHaveProperty("countryName");
  });

  it("silently drops entries with missing or invalid country_code, timezone, coordinates, name, or id", () => {
    const valid = {
      id: 100,
      name: "Valid Place",
      latitude: 60.17,
      longitude: 24.94,
      country_code: "FI",
      timezone: "Europe/Helsinki",
    };
    const json = JSON.stringify({
      results: [
        null,
        "not-an-object",
        { ...valid, id: "100" },
        { ...valid, id: 1.5 },
        { ...valid, id: -1 },
        { ...valid, id: 0 },
        { ...valid, country_code: "ÅÄ" },
        { ...valid, name: "" },
        { ...valid, name: "   " },
        { ...valid, country_code: undefined },
        { ...valid, country_code: "FIN" },
        { ...valid, country_code: "12" },
        { ...valid, timezone: undefined },
        { ...valid, timezone: "" },
        { ...valid, timezone: "Not/A_Zone" },
        { ...valid, latitude: 95 },
        { ...valid, longitude: -181 },
        { ...valid, latitude: "60.17" },
        valid,
      ],
    });
    const results = parseOpenMeteoGeocoding(json);
    expect(results).toEqual([
      {
        id: "100",
        name: "Valid Place",
        country: "FI",
        coordinates: { lat: 60.17, lon: 24.94 },
        timeZone: "Europe/Helsinki",
      },
    ]);
  });

  it("throws on invalid JSON, non-object root, or non-array results", () => {
    expect(() => parseOpenMeteoGeocoding("{bad json")).toThrow();
    expect(() => parseOpenMeteoGeocoding("null")).toThrow();
    expect(() => parseOpenMeteoGeocoding("[]")).toThrow();
    expect(() => parseOpenMeteoGeocoding('"hello"')).toThrow();
    expect(() => parseOpenMeteoGeocoding(JSON.stringify({ results: "invalid" }))).toThrow();
  });
});

describe("openMeteoGeocodingUrl and searchOpenMeteoPlaces", () => {
  it("builds the expected geocoding URL", () => {
    const url = new URL(openMeteoGeocodingUrl("New York"));
    expect(`${url.origin}${url.pathname}`).toBe("https://geocoding-api.open-meteo.com/v1/search");
    expect(url.searchParams.get("name")).toBe("New York");
    expect(url.searchParams.get("count")).toBe("10");
    expect(url.searchParams.get("language")).toBe("en");
    expect(url.searchParams.get("format")).toBe("json");
  });

  it("caps Cache-Control max-age at 24 hours and defaults to 24 hours when absent or invalid", async () => {
    const now = new Date("2026-11-24T12:00:00.000Z");
    const makeCtx = (cacheControl?: string) => ({
      now: () => now,
      userAgent: "VindyWeather/0.0 (test@example.com)",
      fetch: async () =>
        new Response(noMatches, {
          status: 200,
          headers: cacheControl !== undefined ? { "Cache-Control": cacheControl } : {},
        }),
    });

    const shorter = await searchOpenMeteoPlaces("Helsinki", makeCtx("public, max-age=3600"));
    expect(shorter.expiresAt).toBe("2026-11-24T13:00:00.000Z");
    expect(shorter.attribution).toEqual(OPEN_METEO_GEOCODING_ATTRIBUTION);

    const capped = await searchOpenMeteoPlaces("Helsinki", makeCtx("public, max-age=172800"));
    expect(capped.expiresAt).toBe("2026-11-25T12:00:00.000Z");

    const missing = await searchOpenMeteoPlaces("Helsinki", makeCtx());
    expect(missing.expiresAt).toBe("2026-11-25T12:00:00.000Z");

    const invalid = await searchOpenMeteoPlaces("Helsinki", makeCtx("public, max-age=abc"));
    expect(invalid.expiresAt).toBe("2026-11-25T12:00:00.000Z");
  });

  it("throws a regular Error on HTTP 400 and SourceUnavailableError on 5xx", async () => {
    const baseCtx = {
      now: () => new Date("2026-11-24T12:00:00.000Z"),
      userAgent: "VindyWeather/0.0 (test@example.com)",
    };

    const err400 = await searchOpenMeteoPlaces("Helsinki", {
      ...baseCtx,
      fetch: async () => new Response("bad request", { status: 400 }),
    }).catch((e: unknown) => e);
    expect(err400).toBeInstanceOf(Error);
    expect(err400).not.toBeInstanceOf(SourceUnavailableError);

    const err503 = await searchOpenMeteoPlaces("Helsinki", {
      ...baseCtx,
      fetch: async () => new Response("unavailable", { status: 503 }),
    }).catch((e: unknown) => e);
    expect(err503).toBeInstanceOf(SourceUnavailableError);
    expect((err503 as SourceUnavailableError).source).toBe("openmeteo");
  });
});
