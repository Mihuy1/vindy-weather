import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONDITION_ICONS } from "./conditions.ts";
import { QUERY_CACHE_KEY } from "./query.ts";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiHour } from "./test/fixtures.ts";
import { PHONE_VIEWPORT, renderApp, type RenderAppOptions } from "./test/harness.tsx";

const LARGER = 1024;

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

function stored(places: Place[], lastViewedPlaceId = places[0]!.id) {
  return { [PLACES_KEY]: { version: 2, places, lastViewedPlaceId, unitSystem: null, windSpeedUnit: null } };
}

async function openPlace(places: Place[], options: RenderAppOptions = {}) {
  const app = await renderApp({
    ...options,
    stored: options.stored ?? stored(places),
  });
  const daily = await screen.findByRole("region", { name: /^\d+ days?$|^\d+ päivän ennuste$/ });
  return { app, daily };
}

function dayButton(daily: HTMLElement, prefix: RegExp) {
  return within(daily).getByRole("button", { name: prefix });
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

function dragGrabHandle(dialog: HTMLElement, deltaY: number) {
  const grab = dialog.querySelector<HTMLElement>(".day-sheet-grab-zone");
  if (!grab) throw new Error("Expected mobile grab handle inside day sheet");
  fireEvent.pointerDown(grab, { pointerId: 1, pointerType: "touch", button: 0, clientY: 100 });
  fireEvent.pointerMove(window, { pointerId: 1, pointerType: "touch", clientY: 100 + deltaY });
  fireEvent.pointerUp(window, { pointerId: 1, pointerType: "touch", clientY: 100 + deltaY });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("day sheet", () => {
  it("opens as a bottom sheet on phones and a centred modal on larger screens without inline accordion", async () => {
    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiWithSampleHours() },
    });

    const buttons = within(daily).getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(1);
    expect(daily.querySelector("[aria-expanded]")).toBeNull();

    const todayBtn = dayButton(daily, /^Today/);
    await app.user.click(todayBtn);

    const phoneDialog = screen.getByRole("dialog");
    expect(phoneDialog.getAttribute("data-layout")).toBe("sheet");
    expect(phoneDialog.querySelector(".day-sheet-grab-zone")).not.toBeNull();
    expect(within(phoneDialog).getByRole("heading", { level: 2, name: /^Today/ })).toBeTruthy();
    expect(within(phoneDialog).getByRole("button", { name: "Close day forecast" })).toBeTruthy();
    expect(within(daily).queryByRole("region")).toBeNull();

    await app.user.click(within(phoneDialog).getByRole("button", { name: "Close day forecast" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    app.resizeTo(LARGER);
    const largerDaily = await screen.findByRole("region", { name: /^\d+ days?$/ });
    const largerTodayBtn = dayButton(largerDaily, /^Today/);
    largerTodayBtn.focus();
    await app.user.keyboard("{Enter}");

    const modalDialog = screen.getByRole("dialog");
    expect(modalDialog.getAttribute("data-layout")).toBe("modal");
    expect(modalDialog.querySelector(".day-sheet-grab-zone")).toBeNull();
    expect(within(largerDaily).queryByRole("region")).toBeNull();
  });

  it("switches days via the calendar day switcher by click and ArrowLeft/ArrowRight/Home/End while preserving focus", async () => {
    const { app, daily } = await openPlace([STOCKHOLM_SMHI], {
      viewportWidth: LARGER,
      language: "en-GB",
      timeZone: "Europe/Stockholm",
    });

    const dailyButtons = within(daily).getAllByRole("button");
    await app.user.click(dayButton(daily, /^Wed 25/));

    const dialog = screen.getByRole("dialog");
    const switcher = within(dialog).getByRole("tablist", { name: "Choose day" });
    const tabs = within(switcher).getAllByRole("tab");
    expect(tabs).toHaveLength(dailyButtons.length);
    expect(tabs.length).toBeLessThanOrEqual(10);

    expect(tabs[0]!.getAttribute("data-today")).toBe("true");
    expect(tabs[1]!.getAttribute("data-today")).toBeNull();

    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]!.tabIndex).toBe(0);
    expect(tabs[0]!.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(tabs[1]);

    await app.user.keyboard("{ArrowRight}");
    expect(tabs[2]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs[2]!.tabIndex).toBe(0);
    expect(tabs[1]!.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(tabs[2]);
    expect(within(dialog).getByRole("heading", { level: 2, name: /Thu.*26/ })).toBeTruthy();

    await app.user.keyboard("{End}");
    const lastTab = tabs[tabs.length - 1]!;
    expect(lastTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(lastTab);
    expect(app.lastScrolledIntoView()).toBe(lastTab);

    await app.user.keyboard("{Home}");
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);
    expect(within(dialog).getByRole("heading", { level: 2, name: /^Today/ })).toBeTruthy();

    await app.user.click(tabs[3]!);
    expect(tabs[3]!.getAttribute("aria-selected")).toBe("true");
    expect(within(dialog).getByRole("heading", { level: 2, name: /Fri.*27/ })).toBeTruthy();
  });

  it("shows today's unelapsed forecast intervals with daylight icons, temperature, shared precipitation rule and wind", async () => {
    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiWithSampleHours() },
    });

    await app.user.click(dayButton(daily, /^Today/));
    const dialog = screen.getByRole("dialog");
    const panel = within(dialog).getByRole("tabpanel");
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
    const { app, daily } = await openPlace([STOCKHOLM_SMHI], {
      viewportWidth: LARGER,
      language: "en-GB",
      timeZone: "Europe/Stockholm",
    });

    await app.user.click(dayButton(daily, /^Wed 25/));
    const dialog = screen.getByRole("dialog");
    const switcher = within(dialog).getByRole("tablist", { name: "Choose day" });

    let panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).getByText("Hourly")).toBeTruthy();
    expect(within(panel).getAllByRole("listitem")).toHaveLength(24);

    await app.user.click(within(switcher).getByRole("tab", { name: /Thu.*26/ }));
    panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).getByText("Hourly")).toBeTruthy();
    expect(within(panel).getByText("Every 3 hours")).toBeTruthy();
    expect(within(panel).getByText("Every 6 hours")).toBeTruthy();

    await app.user.click(within(switcher).getByRole("tab", { name: /Fri.*27/ }));
    panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).getByText("Every 6 hours")).toBeTruthy();
    expect(within(panel).getAllByRole("listitem")).toHaveLength(4);

    await app.user.click(within(switcher).getByRole("tab", { name: /Mon.*30/ }));
    panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).getByText("Every 12 hours")).toBeTruthy();
    expect(within(panel).getAllByRole("listitem")).toHaveLength(2);
  });

  it("drops elapsed forecast intervals for today when showing a cached forecast offline, leaving future days unchanged", async () => {
    const first = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
    });
    const persisted = await first.app.stored(QUERY_CACHE_KEY);
    first.app.unmount();

    const later = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      now: "2026-11-24T10:30:00Z",
      offline: true,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      stored: { ...stored([HELSINKI]), [QUERY_CACHE_KEY]: persisted },
    });

    await later.app.user.click(dayButton(later.daily, /^Today/));
    const dialog = screen.getByRole("dialog");
    const todayPanel = within(dialog).getByRole("tabpanel");
    const todayItems = within(todayPanel).getAllByRole("listitem");
    expect(todayItems).toHaveLength(12);
    expect(within(todayItems[0]!).getByText("12")).toBeTruthy();
    expect(within(todayItems[11]!).getByText("23")).toBeTruthy();
    expect(within(todayPanel).queryByText("06")).toBeNull();
    expect(within(todayPanel).queryByText("11")).toBeNull();

    const switcher = within(dialog).getByRole("tablist", { name: "Choose day" });
    await later.app.user.click(within(switcher).getByRole("tab", { name: /Wed.*25/ }));
    const tomorrowPanel = within(dialog).getByRole("tabpanel");
    const tomorrowItems = within(tomorrowPanel).getAllByRole("listitem");
    expect(tomorrowItems).toHaveLength(24);
    expect(within(tomorrowItems[0]!).getByText("00")).toBeTruthy();
    expect(within(tomorrowItems[23]!).getByText("23")).toBeTruthy();
  });

  it("keeps daily rows plain when a persisted cached forecast has no intervals", async () => {
    const first = await openPlace([HELSINKI], {
      viewportWidth: LARGER,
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

    const { daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      offline: true,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      stored: { ...stored([HELSINKI]), [QUERY_CACHE_KEY]: persisted },
    });

    expect(within(daily).getByText("Today")).toBeTruthy();
    expect(within(daily).queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes via close button, Escape, backdrop click, and mobile grab-handle drag, trapping and returning focus", async () => {
    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
    });

    const todayBtn = dayButton(daily, /^Today/);

    await app.user.click(todayBtn);
    let dialog = screen.getByRole("dialog");
    const activeTab = within(dialog).getByRole("tab", { selected: true });
    const closeBtn = within(dialog).getByRole("button", { name: "Close day forecast" });
    expect(document.activeElement).toBe(activeTab);

    await app.user.tab();
    expect(document.activeElement).toBe(closeBtn);
    await app.user.tab();
    expect(document.activeElement).toBe(activeTab);
    await app.user.tab({ shift: true });
    expect(document.activeElement).toBe(closeBtn);

    await app.user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(todayBtn);

    const wedBtn = dayButton(daily, /^Wed 25/);
    await app.user.click(wedBtn);
    dialog = screen.getByRole("dialog");
    fireEvent.click(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(wedBtn);

    await app.user.click(todayBtn);
    dialog = screen.getByRole("dialog");
    expect(dialog.classList.contains("is-entering")).toBe(true);
    fireEvent.animationEnd(dialog);
    expect(dialog.classList.contains("is-entering")).toBe(false);

    dragGrabHandle(dialog, 20);
    expect(screen.getByRole("dialog")).toBe(dialog);

    dragGrabHandle(dialog, 90);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(todayBtn);

    await app.user.click(todayBtn);
    dialog = screen.getByRole("dialog");
    fireEvent.animationEnd(dialog);
    dragGrabHandle(dialog, 90);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(todayBtn);
  });

  it("cleans up entrance state immediately under prefers-reduced-motion", async () => {
    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      reducedMotion: true,
      language: "en-FI",
      timeZone: "Europe/Helsinki",
    });

    const todayBtn = dayButton(daily, /^Today/);
    await app.user.click(todayBtn);
    const dialog = screen.getByRole("dialog");
    expect(dialog.classList.contains("is-entering")).toBe(false);

    dragGrabHandle(dialog, 90);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(todayBtn);
  });

  it("renders translated day sheet labels in Finnish", async () => {
    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      language: "fi-FI",
      timeZone: "Europe/Helsinki",
    });

    await app.user.click(dayButton(daily, /^Tänään/));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("tablist", { name: "Valitse päivä" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Sulje päiväennuste" })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { level: 2, name: /^Tänään/ })).toBeTruthy();
    expect(within(dialog).getByText("Tunneittain")).toBeTruthy();
  });
});
