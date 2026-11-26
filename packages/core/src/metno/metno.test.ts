import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCondition } from "../conditions.ts";
import { metno } from "./metno.ts";
import { parseMetnoForecast } from "./parse.ts";
import { METNO_SYMBOL_CODES, mapMetnoSymbol } from "./symbolCode.ts";

const oslo = readFileSync(new URL("../../fixtures/metno/oslo.json", import.meta.url), "utf8");

describe("MET Norway metadata and coverage", () => {
  it("identifies as an official source with MET Norway attribution", () => {
    expect(metno.id).toBe("metno");
    expect(metno.kind).toBe("official");
    expect(metno.attribution).toEqual({
      text: "Data from MET Norway",
      url: "https://api.met.no/doc/License",
    });
  });

  it("covers places everywhere", () => {
    for (const country of ["NO", "FI", "SE", "US", "JP", "AU", ""]) {
      expect(metno.covers({ country, coordinates: { lat: 59.9139, lon: 10.7522 } })).toBe(true);
    }
  });
});

describe("MET Norway source symbols", () => {
  const LEGEND_BASE_CODES = [
    "clearsky",
    "fair",
    "partlycloudy",
    "cloudy",
    "lightrainshowers",
    "rainshowers",
    "heavyrainshowers",
    "lightrainshowersandthunder",
    "rainshowersandthunder",
    "heavyrainshowersandthunder",
    "lightsleetshowers",
    "sleetshowers",
    "heavysleetshowers",
    "lightssleetshowersandthunder",
    "sleetshowersandthunder",
    "heavysleetshowersandthunder",
    "lightsnowshowers",
    "snowshowers",
    "heavysnowshowers",
    "lightssnowshowersandthunder",
    "snowshowersandthunder",
    "heavysnowshowersandthunder",
    "lightrain",
    "rain",
    "heavyrain",
    "lightrainandthunder",
    "rainandthunder",
    "heavyrainandthunder",
    "lightsleet",
    "sleet",
    "heavysleet",
    "lightsleetandthunder",
    "sleetandthunder",
    "heavysleetandthunder",
    "lightsnow",
    "snow",
    "heavysnow",
    "lightsnowandthunder",
    "snowandthunder",
    "heavysnowandthunder",
    "fog",
  ] as const;

  it("maps every legend code in bare, day, night, and polar twilight variants", () => {
    expect(LEGEND_BASE_CODES).toHaveLength(41);
    expect(Object.keys(METNO_SYMBOL_CODES)).toHaveLength(41);
    for (const base of LEGEND_BASE_CODES) {
      const bare = mapMetnoSymbol(base);
      expect(isCondition(bare.condition)).toBe(true);
      expect(bare.isDaylight).toBeUndefined();
      expect(mapMetnoSymbol(`${base}_day`)).toEqual({ condition: bare.condition, isDaylight: true });
      expect(mapMetnoSymbol(`${base}_night`)).toEqual({ condition: bare.condition, isDaylight: false });
      expect(mapMetnoSymbol(`${base}_polartwilight`)).toEqual({ condition: bare.condition, isDaylight: false });
    }
  });

  it("maps every ...andthunder code, including the two official misspellings, to thundershowers", () => {
    const thunderCodes = LEGEND_BASE_CODES.filter((code) => code.endsWith("andthunder"));
    expect(thunderCodes).toHaveLength(18);
    expect(thunderCodes).toContain("lightssleetshowersandthunder");
    expect(thunderCodes).toContain("lightssnowshowersandthunder");
    for (const code of thunderCodes) {
      expect(mapMetnoSymbol(code)).toEqual({ condition: "thundershowers" });
      expect(mapMetnoSymbol(`${code}_night`)).toEqual({ condition: "thundershowers", isDaylight: false });
      expect(mapMetnoSymbol(`${code}_polartwilight`)).toEqual({ condition: "thundershowers", isDaylight: false });
    }
  });

  it.each([
    ["clearsky_day", "clear", true],
    ["clearsky_night", "clear", false],
    ["clearsky_polartwilight", "clear", false],
    ["fair_day", "mostly-clear", true],
    ["partlycloudy_polartwilight", "partly-cloudy", false],
    ["cloudy", "overcast", undefined],
    ["fog", "fog", undefined],
    ["lightrainshowers_day", "light-rain-showers", true],
    ["heavysnow_night", "heavy-snow", false],
    ["lightssleetshowersandthunder_day", "thundershowers", true],
    ["lightssnowshowersandthunder_polartwilight", "thundershowers", false],
  ] as const)("maps %s to %s (daylight=%s)", (symbolCode, condition, isDaylight) => {
    expect(mapMetnoSymbol(symbolCode)).toEqual(isDaylight === undefined ? { condition } : { condition, isDaylight });
  });

  it("rejects unknown symbol codes", () => {
    for (const code of [
      "",
      "unknown",
      "clearsky_dusk",
      "clearsky_day_night",
      "lightsleetshowersandthunder",
      "lightsnowshowersandthunder",
      "drizzle",
      "toString",
      "constructor",
    ]) {
      expect(() => mapMetnoSymbol(code), code).toThrow();
    }
  });
});

describe("MET Norway precipitation range", () => {
  it("reads the precipitation range from the 6-hour block when there is no 1-hour block", () => {
    const tromso = readFileSync(new URL("../../fixtures/metno/tromso.json", import.meta.url), "utf8");
    type Block = { details?: Record<string, number> };
    const timeseries = (
      JSON.parse(tromso) as { properties: { timeseries: { time: string; data: { next_1_hours?: Block; next_6_hours?: Block } }[] } }
    ).properties.timeseries;
    const times = { fetchedAt: new Date(), expiresAt: new Date() };
    const forecast = parseMetnoForecast(tromso, { lat: 69.6492, lon: 18.9553 }, times);
    const sixHour = forecast.intervals.filter((interval) => interval.durationHours === 6);
    expect(sixHour.length).toBeGreaterThan(0);
    for (const interval of sixHour) {
      const entry = timeseries.find((e) => new Date(e.time).toISOString() === interval.time)!;
      expect(entry.data.next_1_hours).toBeUndefined();
      expect(interval.precipitationMin).toBe(entry.data.next_6_hours!.details!.precipitation_amount_min);
      expect(interval.precipitationMax).toBe(entry.data.next_6_hours!.details!.precipitation_amount_max);
    }
  });
});

describe("MET Norway parser benchmark", () => {
  it("parses the largest saved response (Oslo) in under 5 ms (median)", () => {
    const times = { fetchedAt: new Date(), expiresAt: new Date() };
    const coordinates = { lat: 59.9139, lon: 10.7522 };
    for (let i = 0; i < 20; i++) parseMetnoForecast(oslo, coordinates, times);

    const durations: number[] = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      parseMetnoForecast(oslo, coordinates, times);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    const median = durations[durations.length / 2]!;
    expect(median).toBeLessThan(5);
  });
});
