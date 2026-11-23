/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fmi } from "./fmi.ts";
import { parseFmiForecast } from "./parse.ts";
import { mapSmartSymbol, SMART_SYMBOL_DAY_CODES } from "./smartSymbol.ts";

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
  it("maps every day code and its night code (+100) to a condition", () => {
    for (const [code, condition] of Object.entries(SMART_SYMBOL_DAY_CODES)) {
      expect(mapSmartSymbol(Number(code))).toEqual({ condition, isDaylight: true });
      expect(mapSmartSymbol(Number(code) + 100)).toEqual({ condition, isDaylight: false });
    }
  });

  it("rejects an unknown code", () => {
    for (const code of [0, 3, 8, 100, 199, 201, 1.5]) {
      expect(() => mapSmartSymbol(code)).toThrow();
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
