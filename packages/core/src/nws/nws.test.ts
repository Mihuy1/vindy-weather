import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCondition } from "../conditions.ts";
import { NWS_ICON_CODES, extractNwsIconCode, mapNwsIcon, mapNwsIconCode } from "./iconCode.ts";
import { nws } from "./nws.ts";
import { parseNwsForecast } from "./parse.ts";

const sanJuanHourly = readFileSync(new URL("../../fixtures/nws/san-juan.hourly.json", import.meta.url), "utf8");

describe("NWS metadata and coverage", () => {
  it("identifies as an official source with NWS attribution", () => {
    expect(nws.id).toBe("nws");
    expect(nws.kind).toBe("official");
    expect(nws.attribution).toEqual({
      text: "National Weather Service",
      url: "https://www.weather.gov/",
    });
  });

  it("covers the US and its territories only", () => {
    for (const country of ["US", "us", "PR", "VI", "GU", "AS", "MP"]) {
      expect(nws.covers({ country, coordinates: { lat: 40.7128, lon: -74.006 } }), country).toBe(true);
    }
    for (const country of ["CA", "MX", "FI", "GB", "JP", ""]) {
      expect(nws.covers({ country, coordinates: { lat: 60.1699, lon: 24.9384 } }), country).toBe(false);
    }
  });
});

describe("NWS source symbols", () => {
  const DOCUMENTED_CODES = [
    "skc",
    "few",
    "sct",
    "bkn",
    "ovc",
    "wind_skc",
    "wind_few",
    "wind_sct",
    "wind_bkn",
    "wind_ovc",
    "snow",
    "rain_snow",
    "rain_sleet",
    "snow_sleet",
    "fzra",
    "rain_fzra",
    "snow_fzra",
    "sleet",
    "rain",
    "rain_showers",
    "rain_showers_hi",
    "tsra",
    "tsra_sct",
    "tsra_hi",
    "tornado",
    "hurricane",
    "tropical_storm",
    "dust",
    "smoke",
    "haze",
    "hot",
    "cold",
    "blizzard",
    "fog",
  ] as const;

  it("maps every documented NWS icon code to a valid condition", () => {
    expect(DOCUMENTED_CODES).toHaveLength(34);
    expect(Object.keys(NWS_ICON_CODES)).toHaveLength(34);
    for (const code of DOCUMENTED_CODES) {
      expect(isCondition(mapNwsIconCode(code)), code).toBe(true);
      expect(isCondition(mapNwsIconCode(code, "Light")), code).toBe(true);
      expect(isCondition(mapNwsIconCode(code, "Heavy")), code).toBe(true);
    }
  });

  it.each([
    ["skc", undefined, "clear"],
    ["few", undefined, "mostly-clear"],
    ["sct", undefined, "partly-cloudy"],
    ["bkn", undefined, "mostly-cloudy"],
    ["ovc", undefined, "overcast"],
    ["wind_skc", undefined, "clear"],
    ["wind_few", undefined, "mostly-clear"],
    ["wind_sct", undefined, "partly-cloudy"],
    ["wind_bkn", undefined, "mostly-cloudy"],
    ["wind_ovc", undefined, "overcast"],
    ["hot", undefined, "clear"],
    ["cold", undefined, "clear"],
    ["fog", undefined, "fog"],
    ["haze", undefined, "haze"],
    ["dust", undefined, "dust"],
    ["smoke", undefined, "smoke"],
    ["rain", "Rain", "rain"],
    ["rain", "Light Rain Likely", "light-rain"],
    ["rain", "Heavy Rain", "heavy-rain"],
    ["rain", "Slight Chance Rain", "rain"],
    ["rain_showers", "Scattered Rain Showers", "rain-showers"],
    ["rain_showers", "Chance Light Rain Showers", "light-rain-showers"],
    ["rain_showers_hi", "Heavy Rain Showers", "heavy-rain-showers"],
    ["snow", "Slight Chance Light Snow", "light-snow"],
    ["snow", "Snow", "snow"],
    ["snow", "Heavy Snow", "heavy-snow"],
    ["sleet", "Light Sleet", "light-sleet"],
    ["rain_snow", "Rain And Snow", "sleet"],
    ["rain_sleet", "Heavy Rain And Sleet", "heavy-sleet"],
    ["snow_sleet", "Snow And Sleet", "sleet"],
    ["blizzard", "Blizzard", "heavy-snow"],
    ["fzra", "Freezing Rain", "freezing-rain"],
    ["rain_fzra", "Rain And Freezing Rain", "freezing-rain"],
    ["snow_fzra", "Snow And Freezing Rain", "freezing-rain"],
    ["tsra", "Thunderstorms", "thundershowers"],
    ["tsra_sct", "Scattered Showers And Thunderstorms", "thundershowers"],
    ["tsra_hi", "Heavy Thunderstorms", "thundershowers"],
    ["tornado", "Tornado", "thundershowers"],
    ["hurricane", "Hurricane", "thundershowers"],
    ["tropical_storm", "Tropical Storm", "thundershowers"],
  ] as const)("maps %s (%s) to %s", (code, shortForecast, expected) => {
    expect(mapNwsIconCode(code, shortForecast)).toBe(expected);
  });

  it("extracts the first icon code from single and dual NWS icon URLs", () => {
    expect(extractNwsIconCode("https://api.weather.gov/icons/land/night/sct?size=small")).toBe("sct");
    expect(extractNwsIconCode("https://api.weather.gov/icons/land/day/snow,20?size=small")).toBe("snow");
    expect(extractNwsIconCode("https://api.weather.gov/icons/land/day/rain,30/snow,40?size=small")).toBe("rain");
    expect(mapNwsIcon("https://api.weather.gov/icons/land/day/rain,30/snow,40?size=small", "Light Rain")).toBe(
      "light-rain",
    );
  });

  it("rejects unknown icon codes and malformed icon URLs", () => {
    for (const code of ["", "unknown", "meteor", "toString", "constructor"]) {
      expect(() => mapNwsIconCode(code), code).toThrow();
    }
    for (const url of ["", "https://api.weather.gov/other/day/sct", "not-a-url"]) {
      expect(() => extractNwsIconCode(url), url).toThrow();
    }
  });
});

describe("NWS parser benchmark", () => {
  it("parses the largest saved response (San Juan) in under 5 ms (median)", () => {
    const times = { fetchedAt: new Date(), expiresAt: new Date() };
    const coordinates = { lat: 18.4655, lon: -66.1057 };
    for (let i = 0; i < 20; i++) parseNwsForecast(sanJuanHourly, coordinates, times);

    const durations: number[] = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      parseNwsForecast(sanJuanHourly, coordinates, times);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    const median = durations[durations.length / 2]!;
    expect(median).toBeLessThan(5);
  });
});
