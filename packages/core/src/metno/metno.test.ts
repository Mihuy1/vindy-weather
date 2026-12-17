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
    type Block = { details: Record<string, number> };
    const doc = JSON.parse(readFileSync(new URL("../../fixtures/metno/tromso.json", import.meta.url), "utf8")) as {
      properties: { timeseries: { time: string; data: { next_1_hours?: Block; next_6_hours?: Block } }[] };
    };
    const entry = doc.properties.timeseries.find((e) => !e.data.next_1_hours && e.data.next_6_hours)!;
    Object.assign(entry.data.next_6_hours!.details, {
      precipitation_amount: 0.9,
      precipitation_amount_min: 0.3,
      precipitation_amount_max: 1.8,
    });
    const times = { fetchedAt: new Date(), expiresAt: new Date() };
    const forecast = parseMetnoForecast(JSON.stringify(doc), { lat: 69.6492, lon: 18.9553 }, times);
    const interval = forecast.intervals.find((i) => i.time === new Date(entry.time).toISOString());
    expect(interval).toMatchObject({ durationHours: 6, precipitation: 0.9, precipitationMin: 0.3, precipitationMax: 1.8 });
  });
});
