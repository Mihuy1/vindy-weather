import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMetnoForecast } from "./parse.ts";
import { mapMetnoSymbol } from "./symbolCode.ts";

describe("MET Norway source symbols", () => {
  it("maps ...andthunder codes, including the two official misspellings, to thundershowers", () => {
    for (const code of ["rainandthunder", "lightssleetshowersandthunder", "lightssnowshowersandthunder"]) {
      expect(mapMetnoSymbol(`${code}_night`)).toEqual({ condition: "thundershowers", isDaylight: false });
    }
  });

  it("maps day, night and polar twilight variants to daylight", () => {
    expect(mapMetnoSymbol("fair_day")).toEqual({ condition: "mostly-clear", isDaylight: true });
    expect(mapMetnoSymbol("fair_polartwilight")).toEqual({ condition: "mostly-clear", isDaylight: false });
    expect(mapMetnoSymbol("cloudy")).toEqual({ condition: "overcast" });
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
