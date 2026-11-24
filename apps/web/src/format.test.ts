import { describe, expect, it } from "vitest";
import {
  browserRegion,
  celsiusToFahrenheit,
  createFormatter,
  defaultUnitSystem,
  defaultWindSpeedUnit,
  formatAgo,
  formatCountry,
  formatDay,
  formatDegrees,
  formatHour,
  formatPercent,
  formatPrecipitation,
  formatPressure,
  formatTemperature,
  formatTime,
  formatTimeZoneName,
  formatWeekday,
  formatWindDirection,
  formatWindDirectionShort,
  formatWindSpeed,
  formatWindSpeedValue,
  formattingLocale,
  hpaToInHg,
  localDateKey,
  mmToInches,
  msToKmh,
  msToMph,
  resolveUnits,
  windCompassPoint,
  type CompassPoint,
  type UnitSystem,
  type WindSpeedUnit,
} from "./format.ts";

describe("unit conversions", () => {
  it.each([
    [0, 32],
    [100, 212],
    [-40, -40],
    [20, 68],
    [0.4, 32.72],
  ])("converts %s °C to %s °F", (celsius, expected) => {
    expect(celsiusToFahrenheit(celsius)).toBeCloseTo(expected, 5);
  });

  it.each([
    [0, 0],
    [25.4, 1],
    [2.54, 0.1],
    [0.2, 0.007874],
  ])("converts %s mm to %s in", (mm, expected) => {
    expect(mmToInches(mm)).toBeCloseTo(expected, 5);
  });

  it.each([
    [1013.25, 29.92126],
    [1000, 29.52998],
    [980, 28.93938],
  ])("converts %s hPa to %s inHg", (hpa, expected) => {
    expect(hpaToInHg(hpa)).toBeCloseTo(expected, 4);
  });

  it.each([
    [0, 0],
    [1, 3.6],
    [5, 18],
    [10, 36],
  ])("converts %s m/s to %s km/h", (ms, expected) => {
    expect(msToKmh(ms)).toBeCloseTo(expected, 5);
  });

  it.each([
    [0, 0],
    [1, 2.236936],
    [5, 11.18468],
    [10, 22.36936],
  ])("converts %s m/s to %s mph", (ms, expected) => {
    expect(msToMph(ms)).toBeCloseTo(expected, 4);
  });
});

describe("rounding after converting and display precision", () => {
  it.each([
    { celsius: 0.4, unitSystem: "metric" as UnitSystem, expected: "0°C" },
    { celsius: 0.4, unitSystem: "imperial" as UnitSystem, expected: "33°F" },
    { celsius: -0.4, unitSystem: "imperial" as UnitSystem, expected: "31°F" },
    { celsius: -0.2, unitSystem: "metric" as UnitSystem, expected: "0°C" },
    { celsius: -1.6, unitSystem: "metric" as UnitSystem, expected: "-2°C" },
    { celsius: 7.7, unitSystem: "imperial" as UnitSystem, expected: "46°F" },
  ])("formats $celsius °C in $unitSystem as $expected", ({ celsius, unitSystem, expected }) => {
    expect(formatTemperature(celsius, unitSystem, "en-US")).toBe(expected);
  });

  it.each([
    { celsius: 0.4, unitSystem: "imperial" as UnitSystem, expected: "33°" },
    { celsius: -0.2, unitSystem: "metric" as UnitSystem, expected: "0°" },
    { celsius: -2.4, unitSystem: "metric" as UnitSystem, expected: "-2°" },
  ])("formats compact degrees for $celsius °C in $unitSystem as $expected", ({ celsius, unitSystem, expected }) => {
    expect(formatDegrees(celsius, unitSystem, "en-US")).toBe(expected);
  });

  it.each([
    { ms: 2.4, windSpeedUnit: "m/s" as WindSpeedUnit, expected: "2 m/s", compact: "2" },
    { ms: 2.4, windSpeedUnit: "km/h" as WindSpeedUnit, expected: "9 km/h", compact: "9" },
    { ms: 2.4, windSpeedUnit: "mph" as WindSpeedUnit, expected: "5 mph", compact: "5" },
    { ms: 5.2, windSpeedUnit: "mph" as WindSpeedUnit, expected: "12 mph", compact: "12" },
    { ms: -0.1, windSpeedUnit: "m/s" as WindSpeedUnit, expected: "0 m/s", compact: "0" },
  ])("formats $ms m/s in $windSpeedUnit as $expected", ({ ms, windSpeedUnit, expected, compact }) => {
    expect(formatWindSpeed(ms, windSpeedUnit, "en-US")).toBe(expected);
    expect(formatWindSpeedValue(ms, windSpeedUnit, "en-US")).toBe(compact);
  });

  it.each([
    { hpa: 1012.4, unitSystem: "metric" as UnitSystem, locale: "en-US", expected: "1,012 hPa" },
    { hpa: 1012.6, unitSystem: "metric" as UnitSystem, locale: "en-US", expected: "1,013 hPa" },
    { hpa: 1013.4, unitSystem: "imperial" as UnitSystem, locale: "en-US", expected: "29.93 inHg" },
    { hpa: 1013, unitSystem: "imperial" as UnitSystem, locale: "en-US", expected: "29.91 inHg" },
  ])("formats $hpa hPa in $unitSystem as $expected", ({ hpa, unitSystem, locale, expected }) => {
    expect(formatPressure(hpa, unitSystem, locale)).toBe(expected);
  });

  it("uses translated labels for hPa and inHg", () => {
    const labels = { hpa: "hektopascal", inHg: "tuumaa Hg" };
    expect(formatPressure(1012, "metric", "en-FI", labels)).toContain("hektopascal");
    expect(formatPressure(1013.25, "imperial", "en-US", labels)).toBe("29.92 tuumaa Hg");
  });

  it("formats percentages as whole numbers", () => {
    expect(formatPercent(87.4, "en-US")).toBe("87%");
    expect(formatPercent(87.6, "en-US")).toBe("88%");
  });
});

describe("precipitation visibility rules", () => {
  it.each([
    { label: "empty input", input: {}, unitSystem: "metric" as UnitSystem, expected: null },
    { label: "0 mm", input: { amount: 0 }, unitSystem: "metric" as UnitSystem, expected: null },
    { label: "0.04 mm rounds to 0", input: { amount: 0.04 }, unitSystem: "metric" as UnitSystem, expected: null },
    {
      label: "0 mm with high probability is still hidden",
      input: { amount: 0, probability: 80 },
      unitSystem: "metric" as UnitSystem,
      expected: null,
    },
    {
      label: "0.05 mm rounds to 0.1 mm",
      input: { amount: 0.05 },
      unitSystem: "metric" as UnitSystem,
      expected: { amount: "0.1 mm", amountCompact: "0.1" },
    },
    {
      label: "0.2 mm with probability shows both",
      input: { amount: 0.2, probability: 40 },
      unitSystem: "metric" as UnitSystem,
      expected: { amount: "0.2 mm", amountCompact: "0.2", probability: "40%" },
    },
    {
      label: "0.2 mm with low probability still shows both",
      input: { amount: 0.2, probability: 10 },
      unitSystem: "metric" as UnitSystem,
      expected: { amount: "0.2 mm", amountCompact: "0.2", probability: "10%" },
    },
    {
      label: "0.1 mm rounds to 0.00 in and is hidden in imperial",
      input: { amount: 0.1 },
      unitSystem: "imperial" as UnitSystem,
      expected: null,
    },
    {
      label: "0.13 mm rounds to 0.01 in and is shown in imperial",
      input: { amount: 0.13 },
      unitSystem: "imperial" as UnitSystem,
      expected: { amount: "0.01 in", amountCompact: "0.01" },
    },
    {
      label: "2.54 mm formats as 0.10 in",
      input: { amount: 2.54, probability: 65 },
      unitSystem: "imperial" as UnitSystem,
      expected: { amount: "0.10 in", amountCompact: "0.10", probability: "65%" },
    },
    {
      label: "probability only below 20% is hidden",
      input: { probability: 19 },
      unitSystem: "imperial" as UnitSystem,
      expected: null,
    },
    {
      label: "probability only at 19.4% rounds below 20% and is hidden",
      input: { probability: 19.4 },
      unitSystem: "metric" as UnitSystem,
      expected: null,
    },
    {
      label: "probability only at 19.6% rounds to 20% and is shown",
      input: { probability: 19.6 },
      unitSystem: "metric" as UnitSystem,
      expected: { probability: "20%" },
    },
    {
      label: "probability only at 20% is shown",
      input: { probability: 20 },
      unitSystem: "imperial" as UnitSystem,
      expected: { probability: "20%" },
    },
    {
      label: "probability only at 75% is shown",
      input: { probability: 75 },
      unitSystem: "metric" as UnitSystem,
      expected: { probability: "75%" },
    },
  ])("$label", ({ input, unitSystem, expected }) => {
    expect(formatPrecipitation(input, unitSystem, "en-US")).toEqual(expected);
  });
});

describe("region defaults", () => {
  it.each([
    ["en-US", "imperial"],
    ["es-PR", "imperial"],
    ["en-VI", "imperial"],
    ["en-GU", "imperial"],
    ["en-AS", "imperial"],
    ["en-MP", "imperial"],
    ["en-LR", "imperial"],
    ["my-MM", "imperial"],
    ["en-us", "imperial"],
    ["en-Latn-US", "imperial"],
    ["en-GB", "metric"],
    ["en-FI", "metric"],
    ["fi-FI", "metric"],
    ["sv-SE", "metric"],
    ["nb-NO", "metric"],
    ["de-DE", "metric"],
    ["en", "metric"],
    ["", "metric"],
    [undefined, "metric"],
  ] as const)("defaultUnitSystem(%s) === %s", (language, expected) => {
    expect(defaultUnitSystem(language)).toBe(expected);
  });

  it.each([
    ["imperial", "en-US", "mph"],
    ["imperial", "en-FI", "mph"],
    ["imperial", "de-DE", "mph"],
    ["imperial", undefined, "mph"],
    ["metric", "en-FI", "m/s"],
    ["metric", "sv-SE", "m/s"],
    ["metric", "nb-NO", "m/s"],
    ["metric", "da-DK", "m/s"],
    ["metric", "is-IS", "m/s"],
    ["metric", "et-EE", "m/s"],
    ["metric", "lv-LV", "m/s"],
    ["metric", "lt-LT", "m/s"],
    ["metric", "en-GB", "mph"],
    ["metric", "de-DE", "km/h"],
    ["metric", "fr-FR", "km/h"],
    ["metric", "en-US", "km/h"],
    ["metric", "en", "km/h"],
    ["metric", "", "km/h"],
    ["metric", undefined, "km/h"],
  ] as const)("defaultWindSpeedUnit(%s, %s) === %s", (unitSystem, language, expected) => {
    expect(defaultWindSpeedUnit(unitSystem, language)).toBe(expected);
  });

  it("resolves unset settings from defaults and keeps explicit wind speed unit independent", () => {
    expect(resolveUnits({ unitSystem: null, windSpeedUnit: null }, "en-FI")).toEqual({
      unitSystem: "metric",
      windSpeedUnit: "m/s",
    });
    expect(resolveUnits({ unitSystem: "imperial", windSpeedUnit: null }, "en-FI")).toEqual({
      unitSystem: "imperial",
      windSpeedUnit: "mph",
    });
    expect(resolveUnits({ unitSystem: "imperial", windSpeedUnit: "km/h" }, "en-FI")).toEqual({
      unitSystem: "imperial",
      windSpeedUnit: "km/h",
    });
    expect(resolveUnits({ unitSystem: "metric", windSpeedUnit: null }, "en-US")).toEqual({
      unitSystem: "metric",
      windSpeedUnit: "km/h",
    });
  });
});

describe("formatting locale and Intl formatting", () => {
  it.each([
    ["en", "fi-FI", "en-FI"],
    ["en", "en-FI", "en-FI"],
    ["en", "en-US", "en-US"],
    ["en", "en", "en"],
    ["en", "", "en"],
    ["en", undefined, "en"],
    ["en", "not a locale!", "en"],
    ["en-US", "sv-SE", "en-SE"],
  ])("formattingLocale(%s, %s) === %s", (ui, browser, expected) => {
    expect(formattingLocale(ui, browser)).toBe(expected);
  });

  it("extracts region from browser language", () => {
    expect(browserRegion("en-FI")).toBe("FI");
    expect(browserRegion("en-Latn-gb")).toBe("GB");
    expect(browserRegion("en")).toBeUndefined();
    expect(browserRegion("invalid!!")).toBeUndefined();
  });

  it("formats hours and times in the place's time zone using the formatting locale", () => {
    const instant = "2026-11-24T13:00:00Z";
    expect(formatHour(instant, "Europe/Helsinki", "en-FI")).toBe("15");
    expect(formatTime(instant, "Europe/Helsinki", "en-FI")).toBe("15.00");
    expect(formatHour(instant, "Europe/Helsinki", "en-US")).toBe("3 PM");
    expect(formatTime(instant, "Europe/Helsinki", "en-US")).toBe("3:00 PM");
    expect(formatHour(instant, "America/New_York", "en-FI")).toBe("08");
    expect(formatTime(instant, "America/New_York", "en-US")).toBe("8:00 AM");
    expect(formatHour(instant, "Europe/Helsinki", "en")).toBe("3 PM");
  });

  it("formats day labels and weekdays in the place's time zone", () => {
    expect(formatDay("2026-11-25", "America/New_York", "en-FI")).toBe("Wed 25");
    expect(formatDay("2026-11-25", "America/New_York", "en-US")).toBe("25 Wed");
    expect(formatDay("2026-11-25T02:00:00Z", "America/New_York", "en-FI")).toBe("Tue 24");
    expect(formatWeekday("2026-11-25T00:00:00Z", "Europe/Helsinki", "en-FI")).toBe("Wed");
    expect(localDateKey("2026-11-24T22:00:00Z", "Europe/Helsinki")).toBe("2026-11-25");
    expect(localDateKey("2026-11-24T21:00:00Z", "Europe/Helsinki")).toBe("2026-11-24");
    expect(localDateKey("2026-11-25T04:00:00Z", "America/New_York")).toBe("2026-11-24");
    expect(localDateKey("2026-11-25T05:00:00Z", "America/New_York")).toBe("2026-11-25");
    expect(formatTimeZoneName("America/New_York")).toBe("New York");
    expect(formatTimeZoneName("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(formatTimeZoneName("Europe/Helsinki")).toBe("Helsinki");
    expect(formatTimeZoneName("UTC")).toBe("UTC");
  });

  it("formats relative updated times and country names", () => {
    const now = new Date("2026-11-24T08:12:00Z");
    expect(formatAgo("2026-11-24T08:11:30Z", now, "en-FI")).toBeUndefined();
    expect(formatAgo("2026-11-24T08:00:00Z", now, "en-FI")).toBe("12 minutes ago");
    expect(formatAgo("2026-11-24T05:00:00Z", now, "en-US")).toBe("3 hours ago");
    expect(formatCountry("FI", "en-FI")).toBe("Finland");
    expect(formatCountry("US", "en-US")).toBe("United States");
  });
});

describe("wind direction words", () => {
  it.each([
    [0, "N", "north"],
    [22, "N", "north"],
    [22.5, "NE", "northeast"],
    [45, "NE", "northeast"],
    [90, "E", "east"],
    [135, "SE", "southeast"],
    [180, "S", "south"],
    [225, "SW", "southwest"],
    [270, "W", "west"],
    [315, "NW", "northwest"],
    [337, "NW", "northwest"],
    [337.5, "N", "north"],
    [360, "N", "north"],
    [-45, "NW", "northwest"],
    [405, "NE", "northeast"],
  ] as [number, CompassPoint, string][])("%s° maps to %s (%s)", (degrees, point, word) => {
    expect(windCompassPoint(degrees)).toBe(point);
    expect(formatWindDirection(degrees)).toBe(word);
    expect(formatWindDirectionShort(degrees)).toBe(point);
  });

  it("supports custom translated direction words", () => {
    const custom: Record<CompassPoint, string> = {
      N: "pohjoinen",
      NE: "koillinen",
      E: "itä",
      SE: "kaakko",
      S: "etelä",
      SW: "lounas",
      W: "länsi",
      NW: "luode",
    };
    expect(formatWindDirection(225, custom)).toBe("lounas");
  });
});

describe("createFormatter", () => {
  it("binds locale, units and labels into one formatter object", () => {
    const formatter = createFormatter({
      locale: "en-FI",
      unitSystem: "metric",
      windSpeedUnit: "m/s",
      pressureLabels: { hpa: "hPa", inHg: "inHg" },
    });

    expect(formatter.temperature(3.2)).toBe("3°C");
    expect(formatter.degrees(3.2)).toBe("3°");
    expect(formatter.windSpeed(5.1)).toBe("5 m/s");
    expect(formatter.windSpeedValue(5.1)).toBe("5");
    expect(formatter.windDirection(225)).toBe("southwest");
    expect(formatter.windDirectionShort(225)).toBe("SW");
    expect(formatter.precipitation({ amount: 0.2, probability: 40 })).toEqual({
      amount: "0,2 mm",
      amountCompact: "0,2",
      probability: "40\u00a0%",
    });
    expect(formatter.pressure(1012)).toMatch(/^1.?012 hPa$/);
    expect(formatter.time("2026-11-24T13:00:00Z", "Europe/Helsinki")).toBe("15.00");
  });
});
