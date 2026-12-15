import { describe, expect, it } from "vitest";
import { defaultUnitSystem, defaultWindSpeedUnit, formatDay, formatHour, formatPrecipitation, formatPressure, formatTemperature, formatTime, formatTimeZoneName, formatWeekday, formatWindDirection, formatWindDirectionShort, formatWindSpeed, formatWindSpeedValue, formattingLocale, localDateKey, resolveUnits, windCompassPoint, type CompassPoint, type UnitSystem, type WindSpeedUnit } from "./format.ts";

describe("rounding after converting and display precision", () => {
  it.each([
    { celsius: 0.4, unitSystem: "metric" as UnitSystem, expected: "0°C" },
    { celsius: 0.4, unitSystem: "imperial" as UnitSystem, expected: "33°F" },
    { celsius: -0.4, unitSystem: "imperial" as UnitSystem, expected: "31°F" },
    { celsius: -1.6, unitSystem: "metric" as UnitSystem, expected: "-2°C" },
  ])("formats $celsius °C in $unitSystem as $expected", ({ celsius, unitSystem, expected }) => {
    expect(formatTemperature(celsius, unitSystem, "en-US")).toBe(expected);
  });

  it.each([
    { ms: 2.4, windSpeedUnit: "m/s" as WindSpeedUnit, expected: "2 m/s", compact: "2" },
    { ms: 2.4, windSpeedUnit: "km/h" as WindSpeedUnit, expected: "9 km/h", compact: "9" },
    { ms: 2.4, windSpeedUnit: "mph" as WindSpeedUnit, expected: "5 mph", compact: "5" },
    { ms: -0.1, windSpeedUnit: "m/s" as WindSpeedUnit, expected: "0 m/s", compact: "0" },
  ])("formats $ms m/s in $windSpeedUnit as $expected", ({ ms, windSpeedUnit, expected, compact }) => {
    expect(formatWindSpeed(ms, windSpeedUnit, "en-US")).toBe(expected);
    expect(formatWindSpeedValue(ms, windSpeedUnit, "en-US")).toBe(compact);
  });

  it.each([
    { hpa: 1012.4, unitSystem: "metric" as UnitSystem, locale: "en-US", expected: "1,012 hPa" },
    { hpa: 1013.4, unitSystem: "imperial" as UnitSystem, locale: "en-US", expected: "29.93 inHg" },
  ])("formats $hpa hPa in $unitSystem as $expected", ({ hpa, unitSystem, locale, expected }) => {
    expect(formatPressure(hpa, unitSystem, locale)).toBe(expected);
  });
});

describe("precipitation visibility rules", () => {
  const metric = "metric" as UnitSystem;
  const imperial = "imperial" as UnitSystem;
  const mm = (value: string) => ({ amount: `${value} mm`, amountCompact: value, amountSpoken: `${value} millimeters` });
  const inches = (value: string) => ({ amount: `${value} in`, amountCompact: value, amountSpoken: `${value} inches` });

  it.each([
    { label: "0 mm with no chance", input: { amount: 0 }, unitSystem: metric, expected: null },
    {
      label: "a missing chance shows the amount alone",
      input: { amount: 0.05 },
      unitSystem: metric,
      expected: mm("0.1"),
    },
    {
      label: "0 mm with a high chance shows the chance alone",
      input: { amount: 0, chance: 80 },
      unitSystem: metric,
      expected: { chance: "80%", chanceIsHigh: true },
    },
    {
      label: "0.2 mm with a 40% chance shows both, not high",
      input: { amount: 0.2, chance: 40 },
      unitSystem: metric,
      expected: { chance: "40%", chanceIsHigh: false, ...mm("0.2") },
    },
    {
      label: "a 9% chance hides the amount too",
      input: { amount: 0.6, chance: 9 },
      unitSystem: metric,
      expected: null,
    },
    {
      label: "a 50% chance is high",
      input: { amount: 1.2, chance: 50 },
      unitSystem: metric,
      expected: { chance: "50%", chanceIsHigh: true, ...mm("1.2") },
    },
    {
      label: "0.13 mm rounds to 0.01 in and is shown in imperial",
      input: { amount: 0.13 },
      unitSystem: imperial,
      expected: inches("0.01"),
    },
  ])("$label", ({ input, unitSystem, expected }) => {
    expect(formatPrecipitation(input, unitSystem, "en-US")).toEqual(expected);
  });

  it.each([
    {
      label: "a dry condition hides a 29.4% chance and its amount",
      input: { amount: 0.4, chance: 29.4, condition: "smoke" as const },
      expected: null,
    },
    {
      label: "a dry condition shows a 29.5% chance once it rounds to 30%",
      input: { amount: 0.4, chance: 29.5, condition: "overcast" as const },
      expected: { chance: "30%", chanceIsHigh: false, ...mm("0.4") },
    },
    {
      label: "a dry condition with no chance still shows a non-zero amount",
      input: { amount: 0.2, condition: "overcast" as const },
      expected: mm("0.2"),
    },
    {
      label: "a precipitation condition shows a 10% chance",
      input: { chance: 10, condition: "drizzle" as const },
      expected: { chance: "10%", chanceIsHigh: false },
    },
  ])("$label", ({ input, expected }) => {
    expect(formatPrecipitation(input, metric, "en-US")).toEqual(expected);
  });

  it.each([
    {
      label: "a range starting at zero writes the low end as 0",
      input: { amount: 0.1, min: 0, max: 0.2, chance: 40 },
      unitSystem: metric,
      expected: {
        chance: "40%",
        chanceIsHigh: false,
        amount: "0\u20130.2 mm",
        amountCompact: "0\u20130.2",
        amountSpoken: "0 to 0.2 millimeters",
      },
    },
    {
      label: "a range is used in place of the amount",
      input: { amount: 0.2, min: 0.1, max: 0.3, chance: 80 },
      unitSystem: metric,
      expected: {
        chance: "80%",
        chanceIsHigh: true,
        amount: "0.1\u20130.3 mm",
        amountCompact: "0.1\u20130.3",
        amountSpoken: "0.1 to 0.3 millimeters",
      },
    },
    {
      label: "a range whose high end rounds to 0 is hidden",
      input: { amount: 0, min: 0, max: 0.04 },
      unitSystem: metric,
      expected: null,
    },
    {
      label: "a missing low end falls back to the amount",
      input: { amount: 0.4, max: 0.9 },
      unitSystem: metric,
      expected: mm("0.4"),
    },
    {
      label: "a NaN chance is treated as missing",
      input: { amount: 0.4, chance: Number.NaN },
      unitSystem: metric,
      expected: mm("0.4"),
    },
    {
      label: "a NaN range end falls back to the single amount",
      input: { amount: 0.4, min: Number.NaN, max: 0.9 },
      unitSystem: metric,
      expected: mm("0.4"),
    },
  ])("$label", ({ input, unitSystem, expected }) => {
    expect(formatPrecipitation(input, unitSystem, "en-US")).toEqual(expected);
  });

  it("formats a range in the locale with the spoken words it is given", () => {
    expect(
      formatPrecipitation({ min: 0.1, max: 0.3, chance: 80 }, "metric", "en-FI", (low, high) => `${low} – ${high}`),
    ).toEqual({
      chance: "80\u00a0%",
      chanceIsHigh: true,
      amount: "0,1\u20130,3 mm",
      amountCompact: "0,1\u20130,3",
      amountSpoken: "0,1 – 0,3 millimetres",
    });
  });

});

describe("region defaults", () => {
  it.each([
    ["en-US", "imperial"],
    ["es-PR", "imperial"],
    ["en-Latn-US", "imperial"],
    ["en-GB", "metric"],
    [undefined, "metric"],
  ] as const)("defaultUnitSystem(%s) === %s", (language, expected) => {
    expect(defaultUnitSystem(language)).toBe(expected);
  });

  it.each([
    ["imperial", "de-DE", "mph"],
    ["metric", "sv-SE", "m/s"],
    ["metric", "en-GB", "mph"],
    ["metric", "de-DE", "km/h"],
    ["metric", "en-US", "km/h"],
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
    ["en", "en-US", "en-US"],
    ["en", undefined, "en"],
    ["en", "not a locale!", "en"],
    ["en-US", "sv-SE", "en-SE"],
  ])("formattingLocale(%s, %s) === %s", (ui, browser, expected) => {
    expect(formattingLocale(ui, browser)).toBe(expected);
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

});

describe("wind direction words", () => {
  it.each([
    [0, "N", "north"],
    [22.5, "NE", "northeast"],
    [337.5, "N", "north"],
    [-45, "NW", "northwest"],
    [405, "NE", "northeast"],
  ] as [number, CompassPoint, string][])("%s° maps to %s (%s)", (degrees, point, word) => {
    expect(windCompassPoint(degrees)).toBe(point);
    expect(formatWindDirection(degrees)).toBe(word);
    expect(formatWindDirectionShort(degrees)).toBe(point);
  });

});

