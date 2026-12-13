import { describe, expect, it } from "vitest";
import { parseSmhiForecast } from "./parse.ts";
import { mapWsymb2 } from "./wsymb2.ts";

describe("Wsymb2 source symbols", () => {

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
