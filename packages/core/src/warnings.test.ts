import { describe, expect, it } from "vitest";
import type { SourceWarning, WarningPolygon } from "./types.ts";
import { warningsAt } from "./warnings.ts";

const NOW = new Date("2026-11-26T12:00:00Z");
const HELSINKI = { lat: 60.1699, lon: 24.9384 };

const UUSIMAA: WarningPolygon = {
  outer: [
    [60.0, 24.0],
    [60.5, 24.0],
    [60.5, 25.5],
    [60.0, 25.5],
    [60.0, 24.0],
  ],
};
const LAPLAND: WarningPolygon = {
  outer: [
    [66.0, 23.0],
    [68.0, 23.0],
    [68.0, 28.0],
    [66.0, 28.0],
    [66.0, 23.0],
  ],
};
const GULF_OF_FINLAND: WarningPolygon = {
  outer: [
    [59.6, 23.0],
    [60.12, 23.0],
    [60.15, 24.9],
    [60.1, 26.5],
    [59.6, 26.5],
    [59.6, 23.0],
  ],
};

let next = 0;
function warning(extra: Partial<SourceWarning> = {}): SourceWarning {
  next += 1;
  return {
    id: `w${next}`,
    event: "Wind warning",
    level: "yellow",
    onset: "2026-11-26T10:00:00Z",
    ends: "2026-11-27T00:00:00Z",
    issued: "2026-11-26T08:00:00Z",
    area: "Uusimaa",
    description: "Strong winds.",
    web: "https://en.ilmatieteenlaitos.fi/warnings",
    polygons: [UUSIMAA],
    ...extra,
  };
}

function events(warnings: SourceWarning[], at = HELSINKI): string[] {
  return warningsAt(warnings, at, NOW).map((w) => w.id);
}

describe("warningsAt: area", () => {
  it("keeps a warning whose polygon contains the place, without its polygons", () => {
    const inside = warning({ instruction: "Stay indoors." });
    const [result] = warningsAt([inside], HELSINKI, NOW);
    const { polygons: _polygons, ...expected } = inside;
    expect(result).toEqual(expected);
  });

  it("drops a warning whose polygon doesn't contain the place", () => {
    expect(events([warning({ area: "Lapland", polygons: [LAPLAND] })])).toEqual([]);
  });

  it("drops a sea-area warning for a coastal place next to it, and keeps it at sea", () => {
    const sea = warning({ event: "Wind warning for sea areas", area: "Gulf of Finland", polygons: [GULF_OF_FINLAND] });
    expect(events([sea], HELSINKI)).toEqual([]);
    expect(events([sea], { lat: 59.9, lon: 25.0 })).toEqual([sea.id]);
  });

  it("keeps a warning without polygons, which a point adapter has already matched to the place", () => {
    const point = warning();
    delete point.polygons;
    expect(events([point], { lat: 40.7128, lon: -74.006 })).toEqual([point.id]);
  });

  it("matches every touching warning at an exact shared edge or vertex without snapping", () => {
    const west = warning({
      event: "Wind warning",
      level: "yellow",
      area: "West",
      polygons: [
        {
          outer: [
            [60.0, 24.0],
            [60.0, 25.0],
            [61.0, 25.0],
            [61.0, 24.0],
            [60.0, 24.0],
          ],
        },
      ],
    });
    const east = warning({
      event: "Snow warning",
      level: "orange",
      area: "East",
      polygons: [
        {
          outer: [
            [60.0, 25.0],
            [61.0, 25.0],
            [61.0, 26.0],
            [60.0, 26.0],
            [60.0, 25.0],
          ],
        },
      ],
    });
    const both = [west, east];

    expect(events(both, { lat: 60.5, lon: 25.0 })).toEqual([east.id, west.id]);
    expect(events(both, { lat: 60.0, lon: 25.0 })).toEqual([east.id, west.id]);
    expect(events(both, { lat: 60.5, lon: 24.999999 })).toEqual([west.id]);
    expect(events(both, { lat: 60.5, lon: 25.000001 })).toEqual([east.id]);
    expect(events(both, { lat: 59.999999, lon: 25.0 })).toEqual([]);
  });

  it("excludes a hole interior and synthetic ring connections while keeping the hole boundary and enclave", () => {
    const surrounding = warning({
      event: "Wind warning",
      area: "Outer",
      polygons: [
        {
          outer: [
            [60.0, 24.0],
            [60.0, 26.0],
            [62.0, 26.0],
            [62.0, 24.0],
            [60.0, 24.0],
          ],
          holes: [
            [
              [61.5, 25.5],
              [61.5, 24.5],
              [60.5, 24.5],
              [60.5, 25.5],
              [61.5, 25.5],
            ],
          ],
        },
      ],
    });
    const enclave = warning({
      event: "Fog warning",
      area: "Enclave",
      polygons: [
        {
          outer: [
            [60.5, 24.5],
            [60.5, 25.5],
            [61.5, 25.5],
            [61.5, 24.5],
            [60.5, 24.5],
          ],
        },
      ],
    });
    const both = [surrounding, enclave];

    expect(events(both, { lat: 60.75, lon: 24.75 })).toEqual([enclave.id]);
    expect(events([surrounding], { lat: 60.75, lon: 24.75 })).toEqual([]);
    expect(events(both, { lat: 60.500001, lon: 25.0 })).toEqual([enclave.id]);
    expect(events(both, { lat: 60.5, lon: 25.0 })).toEqual([surrounding.id, enclave.id]);
    expect(events(both, { lat: 60.5, lon: 24.5 })).toEqual([surrounding.id, enclave.id]);
    expect(events(both, { lat: 60.499999, lon: 25.0 })).toEqual([surrounding.id]);
  });

  it("matches overlapping warning areas independently before deduplication", () => {
    const west = warning({
      event: "Wind warning",
      area: "West",
      issued: "2026-11-26T08:00:00Z",
      polygons: [
        {
          outer: [
            [60.0, 24.0],
            [60.0, 25.5],
            [61.0, 25.5],
            [61.0, 24.0],
            [60.0, 24.0],
          ],
        },
      ],
    });
    const eastSameEvent = warning({
      event: "Wind warning",
      area: "East",
      issued: "2026-11-26T09:00:00Z",
      polygons: [
        {
          outer: [
            [60.0, 24.5],
            [60.0, 26.0],
            [61.0, 26.0],
            [61.0, 24.5],
            [60.0, 24.5],
          ],
        },
      ],
    });
    const eastOtherEvent = warning({
      event: "Rain warning",
      area: "East",
      polygons: eastSameEvent.polygons,
    });

    expect(events([west, eastSameEvent, eastOtherEvent], { lat: 60.5, lon: 25.0 })).toEqual([
      eastSameEvent.id,
      eastOtherEvent.id,
    ]);
    expect(events([west, eastSameEvent], { lat: 60.5, lon: 24.25 })).toEqual([west.id]);
  });

  it("uses even-odd containment on a self-intersecting polygon", () => {
    const selfOverlapping = warning({
      area: "Self-overlapping",
      polygons: [
        {
          outer: [
            [60.0, 24.0],
            [60.0, 27.0],
            [63.0, 27.0],
            [63.0, 24.0],
            [61.0, 24.0],
            [61.0, 26.0],
            [62.0, 26.0],
            [62.0, 25.0],
            [60.0, 24.0],
          ],
        },
      ],
    });

    expect(events([selfOverlapping], { lat: 60.5, lon: 25.5 })).toEqual([selfOverlapping.id]);
    expect(events([selfOverlapping], { lat: 61.5, lon: 25.5 })).toEqual([]);
    expect(events([selfOverlapping], { lat: 61.5, lon: 26.0 })).toEqual([selfOverlapping.id]);
    expect(events([selfOverlapping], { lat: 61.0, lon: 24.5 })).toEqual([selfOverlapping.id]);
    expect(events([selfOverlapping], { lat: 61.5, lon: 25.999999 })).toEqual([]);
    expect(events([selfOverlapping], { lat: 61.5, lon: 26.000001 })).toEqual([selfOverlapping.id]);
  });

});

describe("warningsAt: time", () => {
  it("keeps active and upcoming warnings and drops ended ones", () => {
    const active = warning();
    const upcoming = warning({ onset: "2026-11-28T09:00:00Z", ends: "2026-11-28T22:00:00Z" });
    const ended = warning({ onset: "2026-11-25T00:00:00Z", ends: "2026-11-26T11:59:00Z" });
    const endingNow = warning({ onset: "2026-11-25T00:00:00Z", ends: "2026-11-26T12:00:00Z" });
    expect(events([ended, upcoming, endingNow, active])).toEqual([active.id, upcoming.id]);
  });

  it("keeps a warning with no end, which runs until further notice", () => {
    const { ends: _ends, ...untilFurtherNotice } = warning({ onset: "2026-05-18T22:00:00Z" });
    const [result] = warningsAt([untilFurtherNotice], HELSINKI, new Date("2027-11-26T12:00:00Z"));
    expect(result?.id).toBe(untilFurtherNotice.id);
    expect(result).not.toHaveProperty("ends");
  });
});

describe("warningsAt: updates and duplicates", () => {
  it("drops a warning that another one replaces", () => {
    const original = warning({ level: "yellow" });
    const update = warning({ level: "orange", replaces: ["w-older", original.id] });
    expect(events([original, update])).toEqual([update.id]);
  });

  it("drops a replaced warning even when the replacing one is for another area", () => {
    const original = warning();
    const update = warning({ area: "Lapland", polygons: [LAPLAND], replaces: [original.id] });
    expect(events([original, update])).toEqual([]);
  });

  it("collapses warnings with the same event, level, onset and end into the latest issued", () => {
    const first = warning({ area: "Helsinki", issued: "2026-11-26T08:00:00Z" });
    const later = warning({ area: "Espoo", issued: "2026-11-26T09:00:00Z" });
    const sameTimeOtherSpelling = warning({ area: "Vantaa", onset: "2026-11-26T12:00:00+02:00" });
    expect(events([first, later, sameTimeOtherSpelling])).toEqual([later.id]);
  });

  it("keeps warnings that differ in event, level, onset or end", () => {
    const base = warning();
    const others = [
      warning({ event: "Traffic weather warning" }),
      warning({ level: "orange" }),
      warning({ onset: "2026-11-26T11:00:00Z" }),
      warning({ ends: "2026-11-27T06:00:00Z" }),
    ];
    const { ends: _ends, ...untilFurtherNotice } = warning();
    expect(events([base, ...others, untilFurtherNotice])).toHaveLength(6);
  });
});

describe("warningsAt: order", () => {
  it("lists active warnings first, then upcoming ones by onset", () => {
    const later = warning({ onset: "2026-11-29T00:00:00Z", ends: "2026-11-30T00:00:00Z" });
    const sooner = warning({ onset: "2026-11-27T00:00:00Z", ends: "2026-11-28T00:00:00Z" });
    const activeSinceYesterday = warning({ onset: "2026-11-25T12:00:00Z", ends: "2026-11-27T12:00:00Z" });
    const activeSinceMorning = warning({ onset: "2026-11-26T06:00:00Z", ends: "2026-11-26T18:00:00Z" });
    expect(events([later, activeSinceMorning, sooner, activeSinceYesterday])).toEqual([
      activeSinceYesterday.id,
      activeSinceMorning.id,
      sooner.id,
      later.id,
    ]);
  });

  it("puts the higher warning level first when the onset is the same", () => {
    const yellow = warning({ level: "yellow" });
    const red = warning({ level: "red" });
    const orange = warning({ level: "orange" });
    expect(events([yellow, red, orange])).toEqual([red.id, orange.id, yellow.id]);
  });
});

describe("warningsAt: language", () => {
  it("falls back to English when a warning has no translation for the requested language", () => {
    const englishOnly = warning({ event: "Wind warning", area: "Uusimaa" });
    const [result] = warningsAt([englishOnly], HELSINKI, NOW, "fi");
    const { polygons: _polygons, ...expected } = englishOnly;
    expect(result).toEqual(expected);
  });

  it("picks the requested language before de-duplicating by event and drops translations from the result", () => {
    const first = warning({
      event: "Wind warning",
      instruction: "Stay indoors.",
      issued: "2026-11-26T08:00:00Z",
      translations: {
        fi: {
          event: "Tuulivaroitus",
          area: "Uusimaa",
          description: "Voimakasta tuulta.",
          web: "https://www.ilmatieteenlaitos.fi/varoitukset",
        },
      },
    });
    const second = warning({
      event: "Gale warning",
      issued: "2026-11-26T09:00:00Z",
      translations: {
        fi: {
          event: "Tuulivaroitus",
          area: "Uusimaa",
          description: "Erittäin voimakasta tuulta.",
          web: "https://www.ilmatieteenlaitos.fi/varoitukset",
        },
      },
    });

    expect(warningsAt([first, second], HELSINKI, NOW, "en").map((w) => w.id)).toEqual([first.id, second.id]);

    const fi = warningsAt([first, second], HELSINKI, NOW, "fi");
    expect(fi).toHaveLength(1);
    expect(fi[0]).toMatchObject({
      id: second.id,
      event: "Tuulivaroitus",
      description: "Erittäin voimakasta tuulta.",
      web: "https://www.ilmatieteenlaitos.fi/varoitukset",
    });
    expect(fi[0]).not.toHaveProperty("translations");
    expect(fi[0]).not.toHaveProperty("instruction");
  });
});
