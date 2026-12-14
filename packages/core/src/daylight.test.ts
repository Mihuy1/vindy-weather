import { describe, expect, it } from "vitest";
import { isDaylight } from "./daylight.ts";

const STOCKHOLM = { lat: 59.3293, lon: 18.0686 };
const UTSJOKI = { lat: 69.9077, lon: 27.0262 };

function hoursOfDay(date: string): Date[] {
  return Array.from({ length: 24 }, (_, hour) => new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`));
}

describe("isDaylight", () => {
  it("matches known sunrise and sunset times in Stockholm at the equinox", () => {
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T04:00:00Z"))).toBe(false);
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T05:00:00Z"))).toBe(true);
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T16:00:00Z"))).toBe(true);
    expect(isDaylight(STOCKHOLM, new Date("2026-03-20T17:00:00Z"))).toBe(false);
  });

  it("gives no daylight in polar night and all-day daylight in midnight sun in Utsjoki", () => {
    expect(hoursOfDay("2026-12-21").some((time) => isDaylight(UTSJOKI, time))).toBe(false);
    expect(hoursOfDay("2026-06-21").every((time) => isDaylight(UTSJOKI, time))).toBe(true);
  });
});
