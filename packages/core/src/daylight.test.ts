import { describe, expect, it } from "vitest";
import { isDaylight } from "./daylight.ts";

const STOCKHOLM = { lat: 59.3293, lon: 18.0686 };
const UTSJOKI = { lat: 69.9077, lon: 27.0262 };
const EQUATOR = { lat: 0, lon: 0 };

function hoursOfDay(date: string): Date[] {
  return Array.from({ length: 24 }, (_, hour) => new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`));
}

describe("isDaylight", () => {
  it("matches known sunrise and sunset times in Stockholm at the equinox", () => {
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T04:00:00Z"))).toBe(false);
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T05:00:00Z"))).toBe(true);
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T11:00:00Z"))).toBe(true);
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T16:00:00Z"))).toBe(true);
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T17:00:00Z"))).toBe(false);
  });

  it("matches short winter days and long summer days in Stockholm", () => {
    const winterDaylight = hoursOfDay("2026-12-21").filter((time) => isDaylight(STOCKHOLM, time));
    expect(winterDaylight.map((d) => d.getUTCHours())).toEqual([8, 9, 10, 11, 12, 13]);

    const summerNight = hoursOfDay("2026-06-21").filter((time) => !isDaylight(STOCKHOLM, time));
    expect(summerNight.map((d) => d.getUTCHours())).toEqual([0, 1, 20, 21, 22, 23]);
  });

  it("returns false for every hour during polar night in Utsjoki", () => {
    for (const time of hoursOfDay("2026-12-21")) {
      expect(isDaylight(UTSJOKI, time), time.toISOString()).toBe(false);
    }
  });

  it("returns true for every hour during midnight sun in Utsjoki", () => {
    for (const time of hoursOfDay("2026-06-21")) {
      expect(isDaylight(UTSJOKI, time), time.toISOString()).toBe(true);
    }
  });

  it("gives roughly 12 hours of daylight at the equator", () => {
    for (const date of ["2026-03-20", "2026-06-21", "2026-12-21"]) {
      const daylightHours = hoursOfDay(date).filter((time) => isDaylight(EQUATOR, time));
      expect(daylightHours).toHaveLength(12);
      expect(isDaylight(EQUATOR, new Date(`${date}T12:00:00Z`))).toBe(true);
      expect(isDaylight(EQUATOR, new Date(`${date}T00:00:00Z`))).toBe(false);
    }
  });
});
