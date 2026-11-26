import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCondition } from "../conditions.ts";
import { parseSmhiForecast } from "./parse.ts";
import { smhi } from "./smhi.ts";
import { mapWsymb2 } from "./wsymb2.ts";

const kiruna = readFileSync(new URL("../../fixtures/smhi/kiruna.body.txt", import.meta.url), "utf8");

describe("SMHI coverage", () => {
  it("covers places in FI, SE, NO, DK, EE, LV and LT", () => {
    for (const country of ["FI", "SE", "NO", "DK", "EE", "LV", "LT", "se"]) {
      expect(smhi.covers({ country, coordinates: { lat: 59.3293, lon: 18.0686 } })).toBe(true);
    }
  });

  it("doesn't cover places elsewhere", () => {
    for (const country of ["US", "DE", "IS", "PL"]) {
      expect(smhi.covers({ country, coordinates: { lat: 59.3293, lon: 18.0686 } })).toBe(false);
    }
  });
});

describe("Wsymb2 source symbols", () => {
  it("maps every code from 1 to 27 to a valid condition", () => {
    for (let code = 1; code <= 27; code++) {
      expect(isCondition(mapWsymb2(code)), String(code)).toBe(true);
    }
  });

  it.each([
    [1, "clear"],
    [2, "mostly-clear"],
    [3, "partly-cloudy"],
    [4, "partly-cloudy"],
    [5, "mostly-cloudy"],
    [6, "overcast"],
    [7, "fog"],
    [8, "light-rain-showers"],
    [9, "rain-showers"],
    [10, "heavy-rain-showers"],
    [11, "thundershowers"],
    [12, "light-sleet-showers"],
    [13, "sleet-showers"],
    [14, "heavy-sleet-showers"],
    [15, "light-snow-showers"],
    [16, "snow-showers"],
    [17, "heavy-snow-showers"],
    [18, "light-rain"],
    [19, "rain"],
    [20, "heavy-rain"],
    [21, "thundershowers"],
    [22, "light-sleet"],
    [23, "sleet"],
    [24, "heavy-sleet"],
    [25, "light-snow"],
    [26, "snow"],
    [27, "heavy-snow"],
  ] as const)("maps %i to %s", (code, condition) => {
    expect(mapWsymb2(code)).toBe(condition);
  });

  it("rejects unknown codes", () => {
    for (const code of [-1, 0, 28, 99, 100, 9999, 1.5, NaN]) {
      expect(() => mapWsymb2(code), String(code)).toThrow();
    }
  });
});

describe("SMHI interval parsing", () => {
  it("falls back to the previous entry's time when intervalParametersStartTime is absent", () => {
    const body = JSON.stringify({
      timeSeries: [
        {
          time: "2026-11-24T08:00:00Z",
          intervalParametersStartTime: "2026-11-24T07:00:00Z",
          data: { air_temperature: 1, symbol_code: 1 },
        },
        {
          time: "2026-11-24T11:00:00Z",
          data: { air_temperature: 2, symbol_code: 2 },
        },
      ],
    });
    const times = { fetchedAt: new Date("2026-11-24T07:30:00Z"), expiresAt: new Date("2026-11-24T08:30:00Z") };
    const forecast = parseSmhiForecast(body, { lat: 59.3293, lon: 18.0686 }, times);
    expect(forecast.intervals[1]).toMatchObject({
      time: "2026-11-24T08:00:00.000Z",
      durationHours: 3,
      condition: "mostly-clear",
    });
  });
});

describe("SMHI precipitation range", () => {
  it("reads the precipitation range on every forecast interval and leaves it out when SMHI sends 9999", () => {
    const body = JSON.stringify({
      timeSeries: [
        {
          time: "2026-11-24T08:00:00Z",
          intervalParametersStartTime: "2026-11-24T07:00:00Z",
          data: {
            symbol_code: 18,
            precipitation_amount_mean: 0.4,
            precipitation_amount_min: 0.1,
            precipitation_amount_max: 0.9,
          },
        },
        {
          time: "2026-11-24T20:00:00Z",
          intervalParametersStartTime: "2026-11-24T08:00:00Z",
          data: {
            symbol_code: 19,
            precipitation_amount_mean: 3.2,
            precipitation_amount_min: 1.5,
            precipitation_amount_max: 6.8,
          },
        },
        {
          time: "2026-11-25T08:00:00Z",
          data: { symbol_code: 1, precipitation_amount_min: 9999, precipitation_amount_max: 9999 },
        },
      ],
    });
    const times = { fetchedAt: new Date("2026-11-24T07:30:00Z"), expiresAt: new Date("2026-11-24T08:30:00Z") };
    const [oneHour, twelveHour, missing] = parseSmhiForecast(body, { lat: 59.3293, lon: 18.0686 }, times).intervals;
    expect(oneHour).toMatchObject({ durationHours: 1, precipitation: 0.4, precipitationMin: 0.1, precipitationMax: 0.9 });
    expect(twelveHour).toMatchObject({ durationHours: 12, precipitation: 3.2, precipitationMin: 1.5, precipitationMax: 6.8 });
    expect(missing).not.toHaveProperty("precipitationMin");
    expect(missing).not.toHaveProperty("precipitationMax");
  });
});

describe("SMHI parser benchmark", () => {
  it("parses the largest saved response in under 5 ms (median)", () => {
    const times = { fetchedAt: new Date(), expiresAt: new Date() };
    const coordinates = { lat: 67.8558, lon: 20.2253 };
    for (let i = 0; i < 20; i++) parseSmhiForecast(kiruna, coordinates, times);

    const durations: number[] = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      parseSmhiForecast(kiruna, coordinates, times);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    const median = durations[durations.length / 2]!;
    expect(median).toBeLessThan(5);
  });
});
