import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCondition } from "../conditions.ts";
import { openmeteo } from "./openmeteo.ts";
import { parseOpenMeteoForecast } from "./parse.ts";
import { mapWmoCode } from "./wmo.ts";

const saoPaulo = readFileSync(new URL("../../fixtures/openmeteo/sao-paulo.json", import.meta.url), "utf8");

describe("Open-Meteo coverage", () => {
  it("doesn't cover countries with a national source", () => {
    for (const country of ["FI", "SE", "NO", "US", "PR", "VI", "GU", "AS", "MP", "fi", "us"]) {
      expect(openmeteo.covers({ country, coordinates: { lat: 52.52, lon: 13.405 } }), country).toBe(false);
    }
  });

  it("covers countries without a national source", () => {
    for (const country of ["DK", "EE", "LV", "LT", "SJ", "DE", "JP", "BR", "AU", "GB", "FR", "CA", "IS", "PL", "NZ", "de"]) {
      expect(openmeteo.covers({ country, coordinates: { lat: 52.52, lon: 13.405 } }), country).toBe(true);
    }
  });
});

describe("Open-Meteo WMO source symbols", () => {
  const DOCUMENTED_CODES = [
    0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99,
  ];

  it("maps every documented WMO code to a condition", () => {
    expect(DOCUMENTED_CODES).toHaveLength(28);
    for (const code of DOCUMENTED_CODES) {
      expect(isCondition(mapWmoCode(code)), String(code)).toBe(true);
    }
  });

  it.each([
    [0, "clear"],
    [1, "mostly-clear"],
    [2, "partly-cloudy"],
    [3, "overcast"],
    [45, "fog"],
    [48, "fog"],
    [51, "drizzle"],
    [53, "drizzle"],
    [55, "drizzle"],
    [56, "freezing-drizzle"],
    [57, "freezing-drizzle"],
    [61, "light-rain"],
    [63, "rain"],
    [65, "heavy-rain"],
    [66, "freezing-rain"],
    [67, "freezing-rain"],
    [71, "light-snow"],
    [73, "snow"],
    [75, "heavy-snow"],
    [77, "light-snow"],
    [80, "light-rain-showers"],
    [81, "rain-showers"],
    [82, "heavy-rain-showers"],
    [85, "light-snow-showers"],
    [86, "heavy-snow-showers"],
    [95, "thundershowers"],
    [96, "thundershowers"],
    [99, "thundershowers"],
  ] as const)("maps %i to %s", (code, condition) => {
    expect(mapWmoCode(code)).toBe(condition);
  });

  it("rejects every undocumented code from 0 to 100", () => {
    for (let code = 0; code <= 100; code++) {
      if (DOCUMENTED_CODES.includes(code)) continue;
      expect(() => mapWmoCode(code), String(code)).toThrow();
    }
  });

  it("rejects non-integer, negative and non-finite codes", () => {
    for (const code of [-1, 1.5, 101, NaN, Infinity]) {
      expect(() => mapWmoCode(code), String(code)).toThrow();
    }
  });
});

describe("Open-Meteo parser benchmark", () => {
  it("parses the largest saved response in under 5 ms (median)", () => {
    const times = { fetchedAt: new Date(), expiresAt: new Date() };
    const coordinates = { lat: -23.5505, lon: -46.6333 };
    for (let i = 0; i < 20; i++) parseOpenMeteoForecast(saoPaulo, coordinates, times);

    const durations: number[] = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      parseOpenMeteoForecast(saoPaulo, coordinates, times);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    const median = durations[durations.length / 2]!;
    expect(median).toBeLessThan(5);
  });
});
