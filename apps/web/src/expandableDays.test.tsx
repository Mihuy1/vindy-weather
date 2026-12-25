import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONDITION_ICONS } from "./conditions.ts";
import { QUERY_CACHE_KEY } from "./query.ts";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiHour, type Fixture } from "./test/fixtures.ts";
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

const TROMSO: Place = {
  id: "place-tromso",
  name: "Tromsø",
  region: "Troms",
  country: "NO",
  countryName: "Norway",
  coordinates: { lat: 69.6492, lon: 18.9553 },
  timeZone: "Europe/Oslo",
  source: "metno",
  openMeteoId: "3133895",
};

const NEW_YORK: Place = {
  id: "place-new-york",
  name: "New York",
  region: "New York",
  country: "US",
  countryName: "United States",
  coordinates: { lat: 40.7128, lon: -74.006 },
  timeZone: "America/New_York",
  source: "nws",
  openMeteoId: "5128581",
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
    Precipitation1h: 0.6,
    PoP: 60,
    WindSpeedMS: 4,
    WindDirection: 180,
  });
  fixture = withFmiHour(fixture, "2026-11-24T05:00:00Z", {
    SmartSymbol: 4,
    Temperature: -0.6,
    Precipitation1h: 0,
    PoP: 25,
    WindSpeedMS: 5,
    WindDirection: 225,
  });
  fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", {
    SmartSymbol: 1,
    Temperature: 2.2,
    Precipitation1h: 0,
    PoP: 0,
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

  it("renders Today's remaining unelapsed intervals as an interactive chart with scrubbing, 0 mm chance readout, Dry state, freezing line and desktop/mobile density", async () => {
    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: LARGER,
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiWithSampleHours() },
    });

    await app.user.click(dayButton(daily, /^Today/));
    const dialog = screen.getByRole("dialog");
    const panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).getByText("Hourly")).toBeTruthy();
    expect(within(panel).getByText("Precip (mm) · Wind (m/s)")).toBeTruthy();

    const slider = within(panel).getByRole("slider", { name: /Today.*forecast chart/ });
    expect(slider.getAttribute("aria-valuemin")).toBe("0");
    expect(slider.getAttribute("aria-valuemax")).toBe("17");
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
    expect(slider.getAttribute("aria-valuetext")).toMatch(/6\.00.*Partly cloudy.*-1°.*0,6 mm.*60\s?%.*4 m\/s/);

    expect(panel.querySelector('[data-hour-tick="24"]')).toBeNull();
    expect(panel.querySelector(".day-chart-zero-label")?.textContent).toBe("0°");
    expect(panel.querySelector("mask")).not.toBeNull();
    expect(panel.querySelector(".day-chart-mm")?.textContent).toBe("0,6");

    const readout = panel.querySelector<HTMLElement>(".day-chart-readout")!;
    expect(within(readout).getByText("6.00")).toBeTruthy();
    expect(within(readout).getByText("Partly cloudy")).toBeTruthy();
    expect(within(readout).getByText("-1°")).toBeTruthy();
    expect(within(readout).getByText(/^0,6 mm · 60\s?%$/)).toBeTruthy();
    expect(within(readout).getByText("4 m/s")).toBeTruthy();
    expect(readout.querySelector("img")?.getAttribute("src")).toBe(CONDITION_ICONS["partly-cloudy"].night);

    slider.focus();
    await app.user.keyboard("{ArrowRight}");
    expect(slider.getAttribute("aria-valuenow")).toBe("1");
    expect(within(readout).getByText("7.00")).toBeTruthy();
    expect(within(readout).getByText(/^0 mm · 25\s?%$/)).toBeTruthy();
    expect(within(readout).queryByText("Dry")).toBeNull();
    expect(slider.getAttribute("aria-valuetext")).toMatch(/7\.00.*0 mm.*25\s?%/);

    for (let step = 0; step < 5; step += 1) {
      await app.user.keyboard("{ArrowRight}");
    }
    expect(slider.getAttribute("aria-valuenow")).toBe("6");
    expect(within(readout).getByText("12.00")).toBeTruthy();
    expect(within(readout).getByText("Clear")).toBeTruthy();
    expect(within(readout).getByText("2°")).toBeTruthy();
    expect(within(readout).getByText("Dry")).toBeTruthy();
    expect(readout.querySelector("img")?.getAttribute("src")).toBe(CONDITION_ICONS.clear.day);
    expect(slider.getAttribute("aria-valuetext")).toMatch(/12\.00.*Clear.*2°.*Dry.*6 m\/s/);

    await app.user.keyboard("{End}");
    expect(slider.getAttribute("aria-valuenow")).toBe("17");
    expect(within(readout).getByText("23.00")).toBeTruthy();
    await app.user.keyboard("{Home}");
    expect(slider.getAttribute("aria-valuenow")).toBe("0");

    app.resizeTo(PHONE_VIEWPORT.width);
    const phoneDaily = await screen.findByRole("region", { name: /^\d+ days?$/ });
    await app.user.click(dayButton(phoneDaily, /^Today/));
    const phonePanel = within(screen.getByRole("dialog")).getByRole("tabpanel");
    expect(within(phonePanel).getByText("Precip (mm) · Wind (m/s)")).toBeTruthy();
    expect(phonePanel.querySelector(".day-chart-mm")).toBeNull();
    const phoneReadout = phonePanel.querySelector<HTMLElement>(".day-chart-readout")!;
    expect(within(phoneReadout).queryByText("Partly cloudy")).toBeNull();
    expect(within(phoneReadout).getByText("6.00")).toBeTruthy();
    const phoneZeroLabel = phonePanel.querySelector(".day-chart-zero-label")!;
    expect(phoneZeroLabel.getAttribute("text-anchor")).toBe("start");
    expect(Number(phoneZeroLabel.getAttribute("x"))).toBeGreaterThanOrEqual(16);
  });

  it("spaces hours evenly on a phone in the locale's clock and keeps the icon and wind columns unchanged while the selected hour moves", async () => {
    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      now: "2026-11-24T08:40:00Z",
      language: "en-US",
      timeZone: "Europe/Helsinki",
    });
    await app.user.click(dayButton(daily, /^Today/));
    const dialog = screen.getByRole("dialog");
    const panel = () => within(dialog).getByRole("tabpanel");
    const hourLabels = () =>
      [...panel().querySelectorAll("[data-hour-tick]")].map((tick) => tick.textContent?.replace(/\s/g, " "));
    const columns = () =>
      [...panel().querySelectorAll(".day-chart-ico, .day-chart-wind, .day-chart-wind-arrow")].map((el) => el.outerHTML);

    expect(hourLabels()).toEqual(["10 AM", "1 PM", "4 PM", "7 PM", "10 PM"]);
    const initialColumns = columns();
    expect(initialColumns).toHaveLength(15);

    const chartWidth = () =>
      Number(panel().querySelector<SVGSVGElement>("svg.day-chart-svg")!.getAttribute("viewBox")!.split(" ")[2]);
    const pillBounds = () => {
      const group = panel().querySelector<SVGGElement>(".day-chart-sel-hour-group")!;
      const bg = group.querySelector<SVGRectElement>(".day-chart-sel-hour-bg")!;
      const tx = Number(/translate\(([-\d.]+)px/.exec(group.style.transform)![1]);
      const left = tx + Number(bg.getAttribute("x"));
      const right = left + Number(bg.getAttribute("width"));
      return { left, right };
    };

    within(panel()).getByRole("slider").focus();
    for (const time of ["11:00", "12:00", "1:00"]) {
      await app.user.keyboard("{ArrowRight}");
      expect(panel().querySelector(".day-chart-readout-time")?.textContent).toContain(time);
      expect(columns()).toEqual(initialColumns);
    }

    await app.user.keyboard("{Home}");
    expect(pillBounds().left).toBeGreaterThanOrEqual(0);
    await app.user.keyboard("{End}");
    expect(pillBounds().right).toBeLessThanOrEqual(chartWidth());

    await app.user.click(within(dialog).getByRole("tab", { name: /Wed.*25/ }));
    expect(hourLabels()).toEqual(["12 AM", "4 AM", "8 AM", "12 PM", "4 PM", "8 PM", "12 AM"]);

    const ticks = [...panel().querySelectorAll("[data-hour-tick]")];
    expect(Number(ticks[0]!.getAttribute("x"))).toBeGreaterThan(16);
    expect(Number(ticks.at(-1)!.getAttribute("x"))).toBeLessThan(chartWidth() - 16);
  });

  it("renders interactive charts for 1h, mixed and 6h days and shows both intervals of a 12h-only day without a chart", async () => {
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
    const wedSlider = within(panel).getByRole("slider");
    expect(wedSlider.getAttribute("aria-valuemax")).toBe("23");
    expect(panel.querySelector('[data-hour-tick="24"]')?.textContent).toBe("24");
    expect(panel.querySelector(".day-chart-curve-tail")).not.toBeNull();

    await app.user.click(within(switcher).getByRole("tab", { name: /Thu.*26/ }));
    panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).getByRole("slider")).toBeTruthy();

    await app.user.click(within(switcher).getByRole("tab", { name: /Fri.*27/ }));
    panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).getByText("Every 6 hours")).toBeTruthy();
    const friSlider = within(panel).getByRole("slider");
    expect(friSlider.getAttribute("aria-valuemax")).toBe("3");
    expect(panel.querySelector('[data-hour-tick="24"]')?.textContent).toBe("24");
    expect(panel.querySelector(".day-chart-sel-band")).not.toBeNull();
    expect(panel.querySelector(".day-chart-readout-time")?.textContent).toMatch(/^\d{2}–\d{2}$/);
    expect(within(panel).getByText("Wind (mph)")).toBeTruthy();

    await app.user.click(within(switcher).getByRole("tab", { name: /Mon.*30/ }));
    panel = within(dialog).getByRole("tabpanel");
    expect(within(panel).queryByRole("slider")).toBeNull();
    expect(within(panel).getByText("Every 12 hours")).toBeTruthy();
    expect(within(panel).getAllByRole("listitem")).toHaveLength(2);
  });

  it("drops elapsed forecast intervals for today when showing a cached forecast offline, leaving future days unchanged and showing Today's last two hours in full", async () => {
    let fmi = withFmiHour(FIXTURES.fmi, "2026-11-24T20:00:00Z", {
      SmartSymbol: 1,
      Temperature: 3.2,
      Precipitation1h: 0,
      PoP: 20,
      WindSpeedMS: 4,
    });
    fmi = withFmiHour(fmi, "2026-11-24T21:00:00Z", {
      SmartSymbol: 7,
      Temperature: 1.1,
      Precipitation1h: 0.6,
      PoP: 70,
      WindSpeedMS: 6,
    });
    const first = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi },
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
    const todaySlider = within(todayPanel).getByRole("slider");
    expect(todaySlider.getAttribute("aria-valuemax")).toBe("11");
    expect(todayPanel.querySelector(".day-chart-readout-time")?.textContent).toBe("12.00");
    await later.app.user.click(todaySlider);
    todaySlider.focus();
    await later.app.user.keyboard("{End}");
    expect(todayPanel.querySelector(".day-chart-readout-time")?.textContent).toBe("23.00");

    const switcher = within(dialog).getByRole("tablist", { name: "Choose day" });
    await later.app.user.click(within(switcher).getByRole("tab", { name: /Wed.*25/ }));
    const tomorrowPanel = within(dialog).getByRole("tabpanel");
    const tomorrowSlider = within(tomorrowPanel).getByRole("slider");
    expect(tomorrowSlider.getAttribute("aria-valuemax")).toBe("23");
    tomorrowSlider.focus();
    await later.app.user.keyboard("{Home}");
    expect(tomorrowPanel.querySelector(".day-chart-readout-time")?.textContent).toBe("0.00");
    await later.app.user.keyboard("{End}");
    expect(tomorrowPanel.querySelector(".day-chart-readout-time")?.textContent).toBe("23.00");

    later.app.clock.set("2026-11-24T20:10:00Z");
    fireEvent(window, new Event("focus"));
    await later.app.user.click(within(switcher).getByRole("tab", { name: /^Today/ }));
    const latePanel = within(dialog).getByRole("tabpanel");
    expect(within(latePanel).queryByRole("slider")).toBeNull();
    const hours = within(latePanel).getAllByRole("listitem");
    expect(hours).toHaveLength(2);
    expect(hours[0]!.textContent).toMatch(/22\.00.*3°.*Clear.*0 mm · 20\s?%.*4 m\/s/);
    expect(hours[1]!.textContent).toMatch(/23\.00.*1°.*0[.,]6 mm · 70\s?%.*6 m\/s/);

    later.app.clock.set("2026-11-24T21:00:00Z");
    fireEvent(window, new Event("focus"));
    expect((await within(latePanel).findByRole("listitem")).textContent).toMatch(/23\.00/);
  });

  it("updates selection in place on pointer drag/tap while cancelling touch vertical scroll gestures, omits precip units on dry days and respects imperial units", async () => {
    const dryOnly = (() => {
      const startMs = Date.parse("2026-11-23T22:00:00Z");
      let fixture = FIXTURES.fmi;
      for (let hour = 0; hour < 48; hour += 1) {
        const iso = new Date(startMs + hour * 60 * 60 * 1000).toISOString().replace(".000Z", "Z");
        fixture = withFmiHour(fixture, iso, { Precipitation1h: 0, PoP: 0, Temperature: 5, WindSpeedMS: 5 });
      }
      return fixture;
    })();

    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: PHONE_VIEWPORT.width,
      now: "2026-11-24T04:30:00Z",
      language: "en-US",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryOnly },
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
    const panel = within(screen.getByRole("dialog")).getByRole("tabpanel");
    expect(within(panel).getByText("Wind (mph)")).toBeTruthy();
    expect(within(panel).queryByText(/Precip/)).toBeNull();
    const readout = panel.querySelector<HTMLElement>(".day-chart-readout")!;
    expect(within(readout).getByText("41°")).toBeTruthy();
    expect(within(readout).getByText("11 mph")).toBeTruthy();
    expect(within(readout).getByText("Dry")).toBeTruthy();

    const stage = panel.querySelector<HTMLElement>(".day-chart-stage")!;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 390,
      bottom: 216,
      width: 390,
      height: 216,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const slider = within(panel).getByRole("slider");
    expect(slider.getAttribute("aria-valuenow")).toBe("0");

    fireEvent.pointerDown(stage, { pointerId: 1, pointerType: "touch", button: 0, clientX: 40, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: "touch", clientX: 42, clientY: 130 });
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: "touch", clientX: 280, clientY: 132 });
    fireEvent.pointerUp(window, { pointerId: 1, pointerType: "touch", clientX: 280, clientY: 132 });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");

    fireEvent.pointerDown(stage, { pointerId: 2, pointerType: "touch", button: 0, clientX: 40, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 2, pointerType: "touch", clientX: 280, clientY: 102 });
    fireEvent.pointerUp(window, { pointerId: 2, pointerType: "touch", clientX: 280, clientY: 102 });
    expect(Number(slider.getAttribute("aria-valuenow"))).toBeGreaterThan(10);

    fireEvent.pointerDown(stage, { pointerId: 3, pointerType: "mouse", button: 0, clientX: 20, clientY: 100 });
    fireEvent.pointerUp(window, { pointerId: 3, pointerType: "mouse", clientX: 20, clientY: 100 });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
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
    const chartSlider = within(dialog).getByRole("slider");
    expect(document.activeElement).toBe(activeTab);

    await app.user.tab();
    expect(document.activeElement).toBe(closeBtn);
    await app.user.tab();
    expect(document.activeElement).toBe(chartSlider);
    await app.user.tab();
    expect(document.activeElement).toBe(activeTab);
    await app.user.tab({ shift: true });
    expect(document.activeElement).toBe(chartSlider);

    await app.user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(todayBtn);

    const wedBtn = dayButton(daily, /^Wed, 25/);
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
  });

  it("renders translated day sheet labels and highlights in Finnish without an English forecast summary", async () => {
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
    expect(within(dialog).getByRole("slider", { name: /^Ennustekaavio: tänään/ })).toBeTruthy();
    expect(dialog.querySelector(".day-sheet-summary")).toBeNull();

    const highlights = within(dialog).getByRole("group", { name: "Päivän kohokohdat" });
    expect(within(highlights).getByRole("listitem", { name: "Sade" })).toBeTruthy();
    expect(within(highlights).getByRole("listitem", { name: "Tuuli" })).toBeTruthy();
    expect(within(highlights).getByRole("listitem", { name: "Tuntuu kuin" })).toBeTruthy();
    expect(within(highlights).getByRole("listitem", { name: "Ilmankosteus" })).toBeTruthy();
  });

  it("shows each day's own forecast summary without high/low on hourly, mixed and 6h days and hides it on 12h-only days", async () => {
    const { app, daily } = await openPlace([STOCKHOLM_SMHI], {
      viewportWidth: LARGER,
      language: "en-GB",
      timeZone: "Europe/Stockholm",
    });

    await app.user.click(dayButton(daily, /^Wed 25/));
    const dialog = screen.getByRole("dialog");
    const switcher = within(dialog).getByRole("tablist", { name: "Choose day" });

    const summaries: [RegExp, string][] = [
      [/^Wed.*25/, "Partly cloudy, clear in the afternoon, then cloudy in the evening."],
      [/^Thu.*26/, "Partly cloudy, then clear overnight."],
      [/^Fri.*27/, "Clear, then cloudy from the evening."],
    ];
    for (const [tabPattern, text] of summaries) {
      await app.user.click(within(switcher).getByRole("tab", { name: tabPattern }));
      const summary = dialog.querySelector<HTMLElement>(".day-sheet-summary");
      expect(summary).not.toBeNull();
      expect(summary!.getAttribute("aria-hidden")).toBeNull();
      expect(summary!.textContent).toBe(text);
    }

    await app.user.click(within(switcher).getByRole("tab", { name: /^Mon.*30/ }));
    expect(dialog.querySelector(".day-sheet-summary")).toBeNull();
  });

  it("computes day highlights from the selected day's intervals using the user's units and omits peak rate on dry days", async () => {
    let fixture = dryFmiWithSampleHours();
    fixture = withFmiHour(fixture, "2026-11-24T04:00:00Z", {
      Precipitation1h: 0.5,
      WindSpeedMS: 7,
      HourlyMaximumGust: 12,
      FeelsLike: -6,
      Humidity: 72,
    });
    fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", {
      Precipitation1h: 1.5,
      WindSpeedMS: 9,
      HourlyMaximumGust: 15,
      FeelsLike: -1,
      Humidity: 95,
    });
    const wedStartMs = Date.parse("2026-11-24T22:00:00Z");
    for (let hour = 0; hour < 24; hour += 1) {
      const iso = new Date(wedStartMs + hour * 60 * 60 * 1000).toISOString().replace(".000Z", "Z");
      fixture = withFmiHour(fixture, iso, { Precipitation1h: 0, PoP: 0 });
    }

    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: LARGER,
      now: "2026-11-24T04:30:00Z",
      language: "en-GB",
      timeZone: "Europe/Helsinki",
      stored: {
        [PLACES_KEY]: {
          version: 3,
          places: [HELSINKI],
          lastViewedPlaceId: HELSINKI.id,
          unitSystem: "imperial",
          windSpeedUnit: "km/h",
          placeNavigation: "tabs",
        },
      },
      responses: { fmi: fixture },
    });

    await app.user.click(dayButton(daily, /^Today/));
    const dialog = screen.getByRole("dialog");
    const highlights = within(dialog).getByRole("group", { name: "Day highlights" });

    const precipTile = within(highlights).getByRole("listitem", { name: "Precipitation" });
    expect(within(precipTile).getByText("0.08 in")).toBeTruthy();
    expect(within(precipTile).getByText("Peak 0.06 in/h")).toBeTruthy();

    const windTile = within(highlights).getByRole("listitem", { name: "Wind" });
    expect(within(windTile).getByText("32 km/h")).toBeTruthy();
    expect(within(windTile).getByText("Gusts 54 km/h")).toBeTruthy();

    const feelsTile = within(highlights).getByRole("listitem", { name: "Feels like" });
    expect(within(feelsTile).getByText("21° – 30°")).toBeTruthy();

    const humidityTile = within(highlights).getByRole("listitem", { name: "Humidity" });
    expect(within(humidityTile).getByText("72–95%")).toBeTruthy();

    const switcher = within(dialog).getByRole("tablist", { name: "Choose day" });
    await app.user.click(within(switcher).getByRole("tab", { name: /^Wed.*25/ }));
    const dryPrecipTile = within(within(dialog).getByRole("group", { name: "Day highlights" })).getByRole(
      "listitem",
      { name: "Precipitation" },
    );
    expect(within(dryPrecipTile).getByText("0 in")).toBeTruthy();
    expect(dryPrecipTile.textContent).not.toContain("Peak");
  });

  it("omits day highlight tiles and gusts that the place source does not provide", async () => {
    const { app, daily } = await openPlace([NEW_YORK], {
      viewportWidth: PHONE_VIEWPORT.width,
      language: "en-US",
      timeZone: "America/New_York",
    });

    await app.user.click(dayButton(daily, /^Today/));
    const dialog = screen.getByRole("dialog");
    const highlights = within(dialog).getByRole("group", { name: "Day highlights" });
    const items = within(highlights).getAllByRole("listitem");

    expect(items).toHaveLength(2);
    const windTile = within(highlights).getByRole("listitem", { name: "Wind" });
    expect(windTile.textContent).toMatch(/\d+\s*mph/);
    expect(windTile.textContent).not.toContain("Gusts");
    expect(within(highlights).getByRole("listitem", { name: "Humidity" }).textContent).toMatch(/\d+.*%/);
    expect(within(highlights).queryByRole("listitem", { name: "Precipitation" })).toBeNull();
    expect(within(highlights).queryByRole("listitem", { name: "Feels like" })).toBeNull();
    expect(highlights.textContent).not.toContain("—");
  });

  it("shows nonzero precipitation below the display cutoff in the chart readout instead of 0 mm or Dry", async () => {
    const fixture = withFmiHour(dryFmiWithSampleHours(), "2026-11-24T04:00:00Z", {
      SmartSymbol: 4,
      Temperature: 1.2,
      Precipitation1h: 0.1,
      PoP: 11,
      WindSpeedMS: 4,
      WindDirection: 180,
    });

    const { app, daily } = await openPlace([HELSINKI], {
      viewportWidth: LARGER,
      now: "2026-11-24T04:30:00Z",
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    await app.user.click(dayButton(daily, /^Today/));
    const panel = within(screen.getByRole("dialog")).getByRole("tabpanel");
    const readout = panel.querySelector<HTMLElement>(".day-chart-readout")!;
    expect(within(readout).getByText(/^0,1 mm · 11\s?%$/)).toBeTruthy();
    expect(readout.textContent).not.toMatch(/\b0 mm\b/);
    expect(readout.textContent).not.toContain("Dry");
  });

  it("spaces imperial precipitation range labels by estimated width and keeps edge labels inside the chart bounds", async () => {
    const body = JSON.parse(FIXTURES.metnoTromso.body) as {
      properties: {
        timeseries: {
          time: string;
          data: {
            next_1_hours?: {
              details: {
                precipitation_amount: number;
                precipitation_amount_min: number;
                precipitation_amount_max: number;
                probability_of_precipitation: number;
              };
            };
          };
        }[];
      };
    };
    const overrides = new Map([
      ["2026-11-24T23:00:00Z", { amount: 1.0, min: 0.3, max: 1.2, chance: 85 }],
      ["2026-11-25T01:00:00Z", { amount: 0.8, min: 0.3, max: 1.0, chance: 80 }],
      ["2026-11-25T03:00:00Z", { amount: 1.1, min: 0.3, max: 1.3, chance: 90 }],
      ["2026-11-25T05:00:00Z", { amount: 0.9, min: 0.3, max: 1.0, chance: 80 }],
      ["2026-11-25T09:00:00Z", { amount: 0.6, min: 0.1, max: 0.6, chance: 75 }],
    ]);
    for (const entry of body.properties.timeseries) {
      if (entry.time < "2026-11-24T23:00:00Z" || entry.time >= "2026-11-25T23:00:00Z") continue;
      const details = entry.data.next_1_hours?.details;
      if (!details) continue;
      const override = overrides.get(entry.time);
      details.precipitation_amount = override?.amount ?? 0;
      details.precipitation_amount_min = override?.min ?? 0;
      details.precipitation_amount_max = override?.max ?? 0;
      details.probability_of_precipitation = override?.chance ?? 0;
    }
    const fixture: Fixture = { meta: FIXTURES.metnoTromso.meta, body: JSON.stringify(body) };

    const { app, daily } = await openPlace([TROMSO], {
      viewportWidth: LARGER,
      now: "2026-11-24T12:00:00Z",
      language: "en-US",
      timeZone: "Europe/Oslo",
      responses: { metno: fixture },
      stored: {
        [PLACES_KEY]: {
          version: 3,
          places: [TROMSO],
          lastViewedPlaceId: TROMSO.id,
          unitSystem: "imperial",
          windSpeedUnit: "mph",
          placeNavigation: "tabs",
        },
      },
    });

    await app.user.click(dayButton(daily, /^Wed, \w+ 25/));
    const panel = within(screen.getByRole("dialog")).getByRole("tabpanel");
    const labels = [...panel.querySelectorAll(".day-chart-mm")].map((node) => ({
      text: node.textContent,
      x: Number(node.getAttribute("x")),
    }));

    expect(labels.map((label) => label.text)).toEqual(["0.01\u20130.05", "0.01\u20130.05", "0\u20130.02"]);
    expect(labels[0]!.x).toBeGreaterThan(32);
    expect(labels[1]!.x - labels[0]!.x).toBeGreaterThanOrEqual(68);
  });
});
