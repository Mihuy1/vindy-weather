import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLOCK_TICK_MS } from "./clock.ts";
import { CONDITION_ICONS } from "./conditions.ts";
import { QUERY_CACHE_KEY } from "./query.ts";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiHour } from "./test/fixtures.ts";
import { renderApp, type RenderAppOptions } from "./test/harness.tsx";

const LARGER = 1024;
const PHONE = 1023;

const HELSINKI: Place = {
  id: "place-helsinki",
  name: "Helsinki",
  region: "Uusimaa",
  country: "FI",
  countryName: "Finland",
  coordinates: { lat: 60.1695, lon: 24.9355 },
  timeZone: "Europe/Helsinki",
  source: "fmi",
  openMeteoId: "658225",
};

const STOCKHOLM_SMHI: Place = {
  id: "place-stockholm",
  name: "Stockholm",
  region: "Stockholm",
  country: "SE",
  countryName: "Sweden",
  coordinates: { lat: 59.3293, lon: 18.0686 },
  timeZone: "Europe/Stockholm",
  source: "smhi",
  openMeteoId: "2673730",
};

const TROMSO_METNO: Place = {
  id: "place-tromso",
  name: "Troms\u00f8",
  region: "Troms",
  country: "NO",
  countryName: "Norway",
  coordinates: { lat: 69.6492, lon: 18.9553 },
  timeZone: "Europe/Oslo",
  source: "metno",
  openMeteoId: "3133880",
};

function stored(places: Place[], lastViewedPlaceId = places[0]!.id) {
  return { [PLACES_KEY]: { version: 2, places, lastViewedPlaceId, unitSystem: null, windSpeedUnit: null } };
}

async function openLarger(places: Place[], options: RenderAppOptions = {}) {
  const app = await renderApp({
    viewportWidth: LARGER,
    ...options,
    stored: options.stored ?? stored(places),
  });
  const daily = await screen.findByRole("region", { name: /^\d+ days?$/ });
  return { app, daily };
}

function dayButton(daily: HTMLElement, prefix: RegExp) {
  return within(daily).getByRole("button", { name: prefix });
}

function dayRegion(daily: HTMLElement, prefix: RegExp) {
  return within(daily).getByRole("region", { name: prefix });
}

function dryFmiWithSampleHours() {
  const startMs = Date.parse("2026-11-23T22:00:00Z");
  let fixture = FIXTURES.fmi;
  for (let hour = 0; hour < 48; hour += 1) {
    const iso = new Date(startMs + hour * 60 * 60 * 1000).toISOString().replace(".000Z", "Z");
    fixture = withFmiHour(fixture, iso, { Precipitation1h: 0, PoP: 0 });
  }
  fixture = withFmiHour(fixture, "2026-11-24T04:00:00Z", {
    SmartSymbol: 104,
    Temperature: -1.4,
    Precipitation1h: 0.4,
    PoP: 60,
    WindSpeedMS: 4,
    WindDirection: 180,
  });
  fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", {
    SmartSymbol: 1,
    Temperature: 2.2,
    Precipitation1h: 0.8,
    PoP: 8,
    WindSpeedMS: 6,
    WindDirection: 90,
  });
  return fixture;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("expandable days", () => {
  it("starts every day closed, and expands and collapses with click, Enter and Space", async () => {
    const { app, daily } = await openLarger([HELSINKI], {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiWithSampleHours() },
    });

    const buttons = within(daily).getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(1);
    for (const button of buttons) {
      expect(button.getAttribute("aria-expanded")).toBe("false");
    }
    expect(within(daily).queryByRole("region")).toBeNull();

    const todayBtn = dayButton(daily, /^Today/);
    await app.user.click(todayBtn);
    expect(todayBtn.getAttribute("aria-expanded")).toBe("true");
    expect(dayRegion(daily, /^Today/)).toBeTruthy();

    await app.user.click(todayBtn);
    expect(todayBtn.getAttribute("aria-expanded")).toBe("false");
    expect(within(daily).queryByRole("region")).toBeNull();

    todayBtn.focus();
    await app.user.keyboard("{Enter}");
    expect(todayBtn.getAttribute("aria-expanded")).toBe("true");
    expect(dayRegion(daily, /^Today/)).toBeTruthy();

    await app.user.keyboard(" ");
    expect(todayBtn.getAttribute("aria-expanded")).toBe("false");
    expect(within(daily).queryByRole("region")).toBeNull();
  });

  it("shows today's intervals from the current hour onward with daylight icons, temperature, shared precipitation rule and wind", async () => {
    const { app, daily } = await openLarger([HELSINKI], {
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiWithSampleHours() },
    });

    await app.user.click(dayButton(daily, /^Today/));
    const panel = dayRegion(daily, /^Today/);
    expect(within(panel).getByText("Hourly")).toBeTruthy();
    expect(within(panel).getByText("Precipitation · mm")).toBeTruthy();

    const intervals = within(panel).getAllByRole("listitem");
    expect(intervals).toHaveLength(18);
    expect(within(panel).queryByText("00")).toBeNull();
    expect(within(panel).queryByText("05")).toBeNull();
    expect(within(intervals[17]!).getByText("23")).toBeTruthy();

    const currentWetHour = intervals[0]!;
    expect(within(currentWetHour).getByText("06")).toBeTruthy();
    expect(within(currentWetHour).getByRole("img", { name: "Partly cloudy" }).getAttribute("src")).toBe(
      CONDITION_ICONS["partly-cloudy"].night,
    );
    expect(within(currentWetHour).getByText("-1°")).toBeTruthy();
    expect(within(currentWetHour).getByText(/^60\s?%$/)).toBeTruthy();
    expect(within(currentWetHour).getByText("0,4")).toBeTruthy();
    expect(within(currentWetHour).getByText(/^60\s?% chance, 0,4 millimetres$/)).toBeTruthy();
    expect(within(currentWetHour).getByRole("img", { name: "from south" })).toBeTruthy();
    expect(within(currentWetHour).getByText("4 m/s")).toBeTruthy();

    const unlikelyDayHour = intervals[6]!;
    expect(within(unlikelyDayHour).getByText("12")).toBeTruthy();
    expect(within(unlikelyDayHour).getByRole("img", { name: "Clear" }).getAttribute("src")).toBe(
      CONDITION_ICONS.clear.day,
    );
    expect(within(unlikelyDayHour).getByText("2°")).toBeTruthy();
    expect(within(unlikelyDayHour).queryByText(/millimetres|chance/)).toBeNull();
    expect(within(unlikelyDayHour).getByRole("img", { name: "from east" })).toBeTruthy();
    expect(within(unlikelyDayHour).getByText("6 m/s")).toBeTruthy();
  });

  it("labels each day's real interval lengths across hourly, 3-hour, 6-hour and 12-hour days", async () => {
    const { app, daily } = await openLarger([STOCKHOLM_SMHI], {
      language: "en-GB",
      timeZone: "Europe/Stockholm",
    });

    await app.user.click(dayButton(daily, /^Wed 25/));
    const wedPanel = dayRegion(daily, /^Wed 25/);
    expect(within(wedPanel).getByText("Hourly")).toBeTruthy();
    expect(within(wedPanel).getAllByRole("listitem")).toHaveLength(24);

    await app.user.click(dayButton(daily, /^Thu 26/));
    const thuPanel = dayRegion(daily, /^Thu 26/);
    expect(within(thuPanel).getByText("Hourly")).toBeTruthy();
    expect(within(thuPanel).getByText("Every 3 hours")).toBeTruthy();
    expect(within(thuPanel).getByText("Every 6 hours")).toBeTruthy();

    await app.user.click(dayButton(daily, /^Fri 27/));
    const friPanel = dayRegion(daily, /^Fri 27/);
    expect(within(friPanel).getByText("Every 6 hours")).toBeTruthy();
    expect(within(friPanel).getAllByRole("listitem")).toHaveLength(4);

    await app.user.click(dayButton(daily, /^Mon 30/));
    const monPanel = dayRegion(daily, /^Mon 30/);
    expect(within(monPanel).getByText("Every 12 hours")).toBeTruthy();
    expect(within(monPanel).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows MET Norway's 6-hour precipitation range in the expanded day", async () => {
    const { app, daily } = await openLarger([TROMSO_METNO], {
      language: "en-GB",
      timeZone: "Europe/Helsinki",
      responses: { metno: FIXTURES.metno },
    });

    await app.user.click(dayButton(daily, /^Tue 1/));
    const panel = dayRegion(daily, /^Tue 1/);
    expect(within(panel).getByText("Every 6 hours")).toBeTruthy();
    expect(within(panel).getByText("Precipitation · mm")).toBeTruthy();
    expect(within(panel).getByText("0\u20132.9")).toBeTruthy();
    expect(within(panel).getByText("28% chance, 0 to 2.9 millimetres")).toBeTruthy();
  });

  it("allows several days open at once, resets when switching place, and is never stored", async () => {
    const { app, daily } = await openLarger([HELSINKI, STOCKHOLM_SMHI], {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
    });

    await app.user.click(dayButton(daily, /^Today/));
    await app.user.click(dayButton(daily, /^Wed 25/));
    expect(dayButton(daily, /^Today/).getAttribute("aria-expanded")).toBe("true");
    expect(dayButton(daily, /^Wed 25/).getAttribute("aria-expanded")).toBe("true");

    const saved = await app.storedPlaces();
    expect(JSON.stringify(saved)).not.toContain("2026-11-24");

    await app.user.click(within(screen.getByRole("tablist", { name: "Places" })).getByRole("tab", { name: /^Stockholm/ }));
    const stockholmDaily = await screen.findByRole("region", { name: /^\d+ days?$/ });
    for (const button of within(stockholmDaily).getAllByRole("button")) {
      expect(button.getAttribute("aria-expanded")).toBe("false");
    }

    await app.user.click(within(screen.getByRole("tablist", { name: "Places" })).getByRole("tab", { name: /^Helsinki/ }));
    const helsinkiDailyAgain = await screen.findByRole("region", { name: /^\d+ days?$/ });
    expect(dayButton(helsinkiDailyAgain, /^Today/).getAttribute("aria-expanded")).toBe("false");
    expect(dayButton(helsinkiDailyAgain, /^Wed 25/).getAttribute("aria-expanded")).toBe("false");

    await app.user.click(dayButton(helsinkiDailyAgain, /^Today/));
    expect(dayButton(helsinkiDailyAgain, /^Today/).getAttribute("aria-expanded")).toBe("true");

    await app.remount();
    const afterRemount = await screen.findByRole("region", { name: /^\d+ days?$/ });
    expect(dayButton(afterRemount, /^Today/).getAttribute("aria-expanded")).toBe("false");
  });

  it("converts expanded interval values using the unit settings", async () => {
    const { app, daily } = await openLarger([HELSINKI], {
      now: "2026-11-24T04:30:00Z",
      language: "en-US",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiWithSampleHours() },
      stored: {
        [PLACES_KEY]: {
          version: 2,
          places: [HELSINKI],
          lastViewedPlaceId: HELSINKI.id,
          unitSystem: "imperial",
          windSpeedUnit: "mph",
        },
      },
    });

    await app.user.click(dayButton(daily, /^Today/));
    const panel = dayRegion(daily, /^Today/);
    expect(within(panel).getByText("Precipitation · in")).toBeTruthy();

    const currentWetHour = within(panel).getAllByRole("listitem")[0]!;
    expect(within(currentWetHour).getByText("29°")).toBeTruthy();
    expect(within(currentWetHour).getByText("0.02")).toBeTruthy();
    expect(within(currentWetHour).getByText("9 mph")).toBeTruthy();
  });

  it("drops intervals that ended before the current hour when showing a cached forecast later, leaving future days unchanged", async () => {
    const first = await openLarger([HELSINKI], {
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
    });
    const persisted = await first.app.stored(QUERY_CACHE_KEY);
    first.app.unmount();

    const later = await openLarger([HELSINKI], {
      now: "2026-11-24T10:30:00Z",
      offline: true,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      stored: { ...stored([HELSINKI]), [QUERY_CACHE_KEY]: persisted },
    });

    await later.app.user.click(dayButton(later.daily, /^Today/));
    const todayPanel = dayRegion(later.daily, /^Today/);
    const todayItems = within(todayPanel).getAllByRole("listitem");
    expect(todayItems).toHaveLength(12);
    expect(within(todayItems[0]!).getByText("12")).toBeTruthy();
    expect(within(todayItems[11]!).getByText("23")).toBeTruthy();
    expect(within(todayPanel).queryByText("06")).toBeNull();
    expect(within(todayPanel).queryByText("11")).toBeNull();

    await later.app.user.click(dayButton(later.daily, /^Wed 25/));
    const tomorrowPanel = dayRegion(later.daily, /^Wed 25/);
    const tomorrowItems = within(tomorrowPanel).getAllByRole("listitem");
    expect(tomorrowItems).toHaveLength(24);
    expect(within(tomorrowItems[0]!).getByText("00")).toBeTruthy();
    expect(within(tomorrowItems[23]!).getByText("23")).toBeTruthy();
  });

  it("updates today's expanded intervals as the clock passes an hour without refetching", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { app, daily } = await openLarger([HELSINKI], {
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
    });
    const calls = app.apiCallsTo("/api/forecast").length;

    await app.user.click(dayButton(daily, /^Today/));
    const panel = dayRegion(daily, /^Today/);
    expect(within(panel).getAllByRole("listitem")).toHaveLength(18);
    expect(within(panel).getByText("06")).toBeTruthy();

    app.clock.advance(60 * 60_000);
    act(() => vi.advanceTimersByTime(CLOCK_TICK_MS));

    const updatedItems = within(panel).getAllByRole("listitem");
    expect(updatedItems).toHaveLength(17);
    expect(within(updatedItems[0]!).getByText("07")).toBeTruthy();
    expect(within(panel).queryByText("06")).toBeNull();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(calls);
  });

  it("does not expand daily rows at phone width", async () => {
    const app = await renderApp({
      viewportWidth: PHONE,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      stored: stored([HELSINKI]),
    });

    const daily = await screen.findByRole("region", { name: /^\d+ days?$/ });
    expect(within(daily).queryAllByRole("button")).toHaveLength(0);
    expect(daily.querySelector("[aria-expanded]")).toBeNull();

    app.resizeTo(LARGER);
    const largerDaily = await screen.findByRole("region", { name: /^\d+ days?$/ });
    await app.user.click(dayButton(largerDaily, /^Today/));
    expect(dayRegion(largerDaily, /^Today/)).toBeTruthy();

    app.resizeTo(PHONE);
    const backToPhone = await screen.findByRole("region", { name: /^\d+ days?$/ });
    expect(within(backToPhone).queryAllByRole("button")).toHaveLength(0);
    expect(within(backToPhone).queryByRole("region")).toBeNull();
  });

  it("keeps daily rows plain when a persisted cached forecast has no intervals", async () => {
    const first = await openLarger([HELSINKI], {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
    });
    const persisted = (await first.app.stored(QUERY_CACHE_KEY)) as {
      clientState: { queries: { state: { data?: Record<string, unknown> } }[] };
    };
    for (const query of persisted.clientState.queries) {
      if (query.state.data) delete query.state.data.intervals;
    }
    first.app.unmount();

    await renderApp({
      viewportWidth: LARGER,
      offline: true,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      stored: { ...stored([HELSINKI]), [QUERY_CACHE_KEY]: persisted },
    });

    const daily = await screen.findByRole("region", { name: /^\d+ days?$/ });
    expect(within(daily).getByText("Today")).toBeTruthy();
    expect(within(daily).queryAllByRole("button")).toHaveLength(0);
    expect(daily.querySelector("[aria-expanded]")).toBeNull();
  });
});
