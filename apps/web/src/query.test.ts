import { describe, expect, it } from "vitest";
import { forecastKey, forecastStaleTime } from "./query.ts";

describe("forecast query", () => {
  it("is keyed by source, coordinates rounded to 4 decimals and time zone", () => {
    expect(forecastKey("fmi", { lat: 60.169912, lon: 24.938376 }, "Europe/Helsinki")).toEqual([
      "forecast",
      "fmi",
      60.1699,
      24.9384,
      "Europe/Helsinki",
    ]);
  });

  it("stays fresh until the forecast's expiry", () => {
    const expiresAt = "2026-11-24T09:00:00Z";
    expect(forecastStaleTime(expiresAt, new Date("2026-11-24T08:00:00Z"))).toBe(Infinity);
    expect(forecastStaleTime(expiresAt, new Date("2026-11-24T08:59:59Z"))).toBe(Infinity);
    expect(forecastStaleTime(expiresAt, new Date("2026-11-24T09:00:00Z"))).toBe(0);
    expect(forecastStaleTime(undefined, new Date("2026-11-24T08:00:00Z"))).toBe(0);
  });
});
