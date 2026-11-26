import { describe, expect, it } from "vitest";
import { fmi } from "./fmi.ts";
import { mapSmartSymbol } from "./smartSymbol.ts";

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

  it("rejects every undocumented code", () => {
    for (const code of range(0, 199)) {
      if (DOCUMENTED_DAY_CODES.includes(code % 100)) continue;
      expect(() => mapSmartSymbol(code), String(code)).toThrow();
    }
    for (const code of [201, 250, 1.5, NaN]) {
      expect(() => mapSmartSymbol(code), String(code)).toThrow();
    }
  });
});
