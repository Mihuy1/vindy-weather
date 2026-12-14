import { describe, expect, it } from "vitest";
import { extractNwsIconCode, mapNwsIcon, mapNwsIconCode } from "./iconCode.ts";

describe("NWS source symbols", () => {
  it.each([
    ["few", undefined, "mostly-clear"],
    ["wind_bkn", undefined, "mostly-cloudy"],
    ["haze", undefined, "haze"],
    ["rain", "Light Rain Likely", "light-rain"],
    ["rain", "Heavy Rain", "heavy-rain"],
    ["rain", "Slight Chance Rain", "rain"],
    ["snow", "Slight Chance Light Snow", "light-snow"],
    ["rain_snow", "Rain And Snow", "sleet"],
    ["fzra", "Freezing Rain", "freezing-rain"],
    ["tornado", "Tornado", "thundershowers"],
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
