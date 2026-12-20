import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseOpenMeteoGeocoding, parseOpenMeteoPlace } from "./geocoding-parse.ts";

const helsinki = readFileSync(new URL("../../fixtures/openmeteo-geocoding/helsinki.json", import.meta.url), "utf8");
const noMatches = readFileSync(
  new URL("../../fixtures/openmeteo-geocoding/no-matches.json", import.meta.url),
  "utf8",
);
const pragueFi = readFileSync(new URL("../../fixtures/openmeteo-geocoding/prague.fi.json", import.meta.url), "utf8");
const pragueSv = readFileSync(new URL("../../fixtures/openmeteo-geocoding/prague.sv.json", import.meta.url), "utf8");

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
      coordinates: { lat: 60.16952, lon: 24.93545 },
      timeZone: "Europe/Helsinki",
    });
    expect(results[1]).toEqual({
      id: "2730686",
      name: "Helsinkibreen",
      region: "Svalbard",
      country: "SJ",
      coordinates: { lat: 78.95583, lon: 16.83507 },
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

  it("returns an empty array when the results key is absent", () => {
    expect(parseOpenMeteoGeocoding(noMatches)).toEqual([]);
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
        { ...valid, id: "100" },
        { ...valid, id: -1 },
        { ...valid, country_code: "ÅÄ" },
        { ...valid, name: "" },
        { ...valid, country_code: undefined },
        { ...valid, timezone: undefined },
        { ...valid, timezone: "Not/A_Zone" },
        { ...valid, latitude: 95 },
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
    expect(() => parseOpenMeteoGeocoding(JSON.stringify({ results: "invalid" }))).toThrow();
  });
});

describe("parseOpenMeteoPlace", () => {
  it("parses the saved Prague get-by-id fixtures in Finnish and Swedish", () => {
    expect(parseOpenMeteoPlace(pragueFi)).toEqual({
      id: "3067696",
      name: "Praha",
      region: "Hlavní město Praha",
      country: "CZ",
      countryName: "Tšekki",
      coordinates: { lat: 50.08804, lon: 14.42076 },
      timeZone: "Europe/Prague",
    });
    expect(parseOpenMeteoPlace(pragueSv)).toEqual({
      id: "3067696",
      name: "Prag",
      region: "Hlavní město Praha",
      country: "CZ",
      countryName: "Tjeckien",
      coordinates: { lat: 50.08804, lon: 14.42076 },
      timeZone: "Europe/Prague",
    });
  });

  it("throws on invalid JSON, non-object root, or missing required fields", () => {
    expect(() => parseOpenMeteoPlace("{bad json")).toThrow();
    expect(() => parseOpenMeteoPlace("null")).toThrow();
    expect(() => parseOpenMeteoPlace(JSON.stringify({ id: 3067696 }))).toThrow();
  });
});
