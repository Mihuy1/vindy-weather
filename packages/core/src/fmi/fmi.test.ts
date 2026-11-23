/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fmi } from "./fmi.ts";
import { parseFmiForecast } from "./parse.ts";
import { mapSmartSymbol } from "./smartSymbol.ts";

const helsinki = readFileSync(new URL("../../fixtures/fmi/helsinki.xml", import.meta.url), "utf8");

describe("FMI coverage", () => {
  it("covers places in FI, SE, NO, DK, EE, LV and LT", () => {
    for (const country of ["FI", "SE", "NO", "DK", "EE", "LV", "LT", "fi"]) {
      expect(fmi.covers({ country, coordinates: { lat: 60, lon: 25 } })).toBe(true);
    }
  });

  it("doesn't cover places elsewhere", () => {
    for (const country of ["US", "DE", "IS", "PL"]) {
      expect(fmi.covers({ country, coordinates: { lat: 60, lon: 25 } })).toBe(false);
    }
  });
});

describe("SmartSymbol source symbols", () => {
  // The day codes FMI documents, listed here rather than read from the mapping so a dropped code fails the test.
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const DOCUMENTED_DAY_CODES = [
    1, 2, 4, 6, 7, 9, 11, 14, 17, 21, 24, 27, ...range(31, 39), ...range(41, 49), ...range(51, 59),
    61, 64, 67, 71, 74, 77,
  ];

  it("maps every documented day code and its night code (+100) to the same condition", () => {
    expect(DOCUMENTED_DAY_CODES).toHaveLength(45);
    for (const code of DOCUMENTED_DAY_CODES) {
      const day = mapSmartSymbol(code);
      expect(day.isDaylight).toBe(true);
      expect(mapSmartSymbol(code + 100)).toEqual({ condition: day.condition, isDaylight: false });
    }
  });

  it.each([
    [1, "clear", true],
    [7, "overcast", true],
    [107, "overcast", false],
    [37, "light-rain", true],
    [54, "light-snow-showers", true],
    [158, "snow", false],
    [77, "thundershowers", true],
  ] as const)("maps %i to %s", (code, condition, isDaylight) => {
    expect(mapSmartSymbol(code)).toEqual({ condition, isDaylight });
  });

  it("rejects an unknown code", () => {
    for (const code of [0, 3, 5, 8, 10, 30, 40, 60, 78, 100, 103, 199, 201, 1.5, NaN]) {
      expect(() => mapSmartSymbol(code)).toThrow();
    }
  });

  it("rejects every undocumented code below 200", () => {
    for (const code of range(0, 199)) {
      if (DOCUMENTED_DAY_CODES.includes(code % 100)) continue;
      expect(() => mapSmartSymbol(code), String(code)).toThrow();
    }
  });
});

describe("FMI parser benchmark", () => {
  it("parses the full Helsinki forecast in under 5 ms (median)", () => {
    const times = { fetchedAt: new Date(), expiresAt: new Date() };
    const coordinates = { lat: 60.1699, lon: 24.9384 };
    for (let i = 0; i < 20; i++) parseFmiForecast(helsinki, coordinates, times);

    const durations: number[] = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      parseFmiForecast(helsinki, coordinates, times);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    const median = durations[durations.length / 2]!;
    expect(median).toBeLessThan(5);
  });
});
