import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Forecast } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "./i18n/en.json";
import { PLACES_KEY, type Place, type PlaceNavigation } from "./store/places.ts";
import { FIXTURES, withFmiWarnings, type FmiWarningEdit } from "./test/fixtures.ts";
import {
  LINUX_FIREFOX,
  renderApp,
  type AppHarness,
  type NavigatorPlatform,
  type RenderAppOptions,
} from "./test/harness.tsx";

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

const SPRINGFIELD: Place = {
  id: "place-springfield",
  name: "Springfield",
  region: "Missouri",
  country: "US",
  countryName: "United States",
  coordinates: { lat: 37.2153, lon: -93.2982 },
  timeZone: "America/Chicago",
  source: "nws",
  openMeteoId: "4409896",
};

const HELSINKIBREEN: Place = {
  id: "place-helsinkibreen",
  name: "Helsinkibreen",
  region: "Svalbard",
  country: "SJ",
  countryName: "Svalbard & Jan Mayen",
  coordinates: { lat: 78.9558, lon: 16.8351 },
  timeZone: "Arctic/Longyearbyen",
  source: "openmeteo",
  openMeteoId: "2730686",
};

const OULU: Place = {
  id: "place-oulu",
  name: "Oulu",
  region: "North Ostrobothnia",
  country: "FI",
  countryName: "Finland",
  coordinates: { lat: 65.0121, lon: 25.4651 },
  timeZone: "Europe/Helsinki",
  source: "fmi",
  openMeteoId: "643492",
};

const CURRENT_LOCATION: Place = {
  ...HELSINKI,
  id: "current",
  isCurrentLocation: true,
  openMeteoId: undefined,
};

const WIND: FmiWarningEdit = {
  event: "Wind warning",
  level: "orange",
  onset: "2026-11-24T08:00:00+02:00",
  ends: "2026-11-27T06:00:00+02:00",
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function stored(places: Place[], lastViewedPlaceId: string = places[0]!.id, placeNavigation: PlaceNavigation | null = null) {
  return { [PLACES_KEY]: { version: 3, places, lastViewedPlaceId, unitSystem: null, windSpeedUnit: null, placeNavigation } };
}

function openPlaces(places: Place[], options: RenderAppOptions = {}) {
  return renderApp({ viewportWidth: LARGER, ...options, stored: stored(places) });
}

function openSidebarPlaces(places: Place[], options: RenderAppOptions = {}) {
  return renderApp({ viewportWidth: LARGER, ...options, stored: stored(places, places[0]!.id, "sidebar") });
}

function tabList() {
  return screen.getByRole("tablist", { name: "Places" });
}

function tabs() {
  return within(tabList()).getAllByRole("tab");
}

function selectedTab() {
  return within(tabList()).getByRole("tab", { selected: true });
}

function sidebarNav() {
  return screen.getByRole("navigation", { name: "Places" });
}

function sidebarRows() {
  return within(sidebarNav()).getAllByRole("button");
}

function activeSidebarRow() {
  return sidebarRows().find((row) => row.getAttribute("aria-current") === "true")!;
}

function placeHeading(name: string) {
  return screen.findByRole("heading", { level: 1, name });
}

async function expectedForecastSummary(app: AppHarness, place: Place) {
  const query = {
    source: place.source,
    lat: String(place.coordinates.lat),
    lon: String(place.coordinates.lon),
    tz: place.timeZone,
  };
  const res = await app.backend.request(`/api/forecast?${new URLSearchParams(query)}`);
  const { current } = (await res.json()) as Forecast;
  const degrees = `${new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(current.temperature!)}°`;
  return { condition: en.conditions[current.condition], degrees, temperature: `${degrees}C` };
}

async function expectedTabLabel(app: AppHarness, place: Place, name = place.name): Promise<string> {
  const { condition, temperature } = await expectedForecastSummary(app, place);
  return `${name}, ${condition}, ${temperature}`;
}

describe("layout by window width", () => {
  it("shows the place pager below 1024px and place tabs from 1024px, keeping the place across a resize", async () => {
    const app = await renderApp({
      viewportWidth: PHONE,
      stored: stored([HELSINKI, SPRINGFIELD, HELSINKIBREEN], SPRINGFIELD.id),
    });

    expect(await placeHeading("Springfield")).toBeTruthy();
    const pagerDots = screen.getByRole("navigation", { name: "Places" });
    expect(within(pagerDots).getByRole("button", { name: "Springfield" }).getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("tablist")).toBeNull();

    app.resizeTo(LARGER);

    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);
    expect(screen.queryByRole("button", { name: "Helsinki" })).toBeNull();

    await app.user.click(within(tabList()).getByRole("tab", { name: /^Helsinkibreen/ }));
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();

    app.resizeTo(PHONE);

    expect(await placeHeading("Helsinkibreen")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
    const dots = screen.getByRole("navigation", { name: "Places" });
    expect(within(dots).getByRole("button", { name: "Helsinkibreen" }).getAttribute("aria-current")).toBe("true");
  });

  it("switches down to the place pager when starting at 1024px and narrowing below it, keeping the place", async () => {
    const app = await renderApp({
      viewportWidth: LARGER,
      stored: stored([HELSINKI, SPRINGFIELD, HELSINKIBREEN], SPRINGFIELD.id),
    });

    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);

    app.resizeTo(PHONE);

    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
    const dots = screen.getByRole("navigation", { name: "Places" });
    expect(within(dots).getByRole("button", { name: "Springfield" }).getAttribute("aria-current")).toBe("true");

    app.resizeTo(LARGER);

    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);
  });
});

describe("place tabs", () => {
  it("lists every place in the stored order, current location first, with its condition and temperature", async () => {
    const app = await openPlaces([CURRENT_LOCATION, SPRINGFIELD, HELSINKIBREEN], {
      geolocation: { coordinates: HELSINKI.coordinates },
    });

    const expected = [
      await expectedTabLabel(app, CURRENT_LOCATION, "Current location, Helsinki"),
      `${await expectedTabLabel(app, SPRINGFIELD)}, Yellow warning`,
      await expectedTabLabel(app, HELSINKIBREEN),
    ];
    await waitFor(() => expect(tabs().map((tab) => tab.getAttribute("aria-label"))).toEqual(expected));
    expect(tabs()[0]!.textContent).toMatch(/^Helsinki/);
    expect(within(tabs()[1]!).getByRole("img").getAttribute("alt")).toBe(expected[1]!.split(", ")[1]);
    expect(selectedTab()).toBe(tabs()[0]);
  });

  it("shows only the name while a place has no forecast yet", async () => {
    await openPlaces([HELSINKI, SPRINGFIELD], { offline: true });

    expect(tabs().map((tab) => tab.getAttribute("aria-label"))).toEqual(["Helsinki", "Springfield"]);
    expect(within(tabList()).queryByRole("img")).toBeNull();
  });

  it("switches place on click and with the arrow keys, and opens on the place viewed last", async () => {
    const app = await openPlaces([HELSINKI, SPRINGFIELD, HELSINKIBREEN]);
    expect(await placeHeading("Helsinki")).toBeTruthy();

    await app.user.click(within(tabList()).getByRole("tab", { name: /^Springfield/ }));
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);
    expect(document.activeElement).toBe(selectedTab());

    await app.user.keyboard("{ArrowRight}");
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();
    expect(document.activeElement).toBe(selectedTab());
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Helsinkibreen/);

    await app.user.keyboard("{ArrowRight}");
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();

    await app.user.keyboard("{ArrowLeft}");
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(screen.getByRole("tabpanel", { name: /^Springfield/ })).toBeTruthy();

    await app.remount();
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);
    const saved = (await app.storedPlaces()) as { lastViewedPlaceId: string };
    expect(saved.lastViewedPlaceId).toBe(SPRINGFIELD.id);
  });

  it("scrolls the active tab into view when the app opens and when the place changes", async () => {
    const many = Array.from({ length: 12 }, (_, index): Place => ({
      ...HELSINKIBREEN,
      id: `place-${index}`,
      name: `Place ${index}`,
      openMeteoId: String(index),
    }));
    const app = await renderApp({ viewportWidth: LARGER, offline: true, stored: stored(many, "place-9") });

    expect(app.lastScrolledIntoView()).toBe(selectedTab());
    expect(selectedTab().getAttribute("aria-label")).toBe("Place 9");

    await app.user.click(selectedTab());
    await app.user.keyboard("{End}");

    expect(selectedTab().getAttribute("aria-label")).toBe("Place 11");
    expect(app.lastScrolledIntoView()).toBe(selectedTab());
  });

  it("marks a place with warnings by its highest warning level, and nothing for a place without warnings", async () => {
    const app = await openPlaces([OULU, HELSINKI, SPRINGFIELD], {
      language: "en-GB",
      responses: { fmiWarnings: withFmiWarnings(FIXTURES.fmiWarnings, [WIND]) },
    });

    const oulu = within(tabList()).getByRole("tab", { name: /^Oulu/ });
    await waitFor(() => expect(oulu.getAttribute("aria-label")).toMatch(/, Orange warning$/));
    expect(oulu.querySelector("[data-warning-level]")?.getAttribute("data-warning-level")).toBe("orange");
    await vi.waitFor(() => expect(app.apiCallsTo("/api/warnings")).toHaveLength(3));
    const helsinki = within(tabList()).getByRole("tab", { name: /^Helsinki/ });
    expect(helsinki.getAttribute("aria-label")).not.toMatch(/warning/);
    expect(helsinki.querySelector("[data-warning-level]")).toBeNull();
  });

  it("shows no warning dot when the warnings can't be loaded", async () => {
    const down = { meta: { ...FIXTURES.fmiWarnings.meta, status: 503 }, body: "Service Unavailable" };
    const app = await openPlaces([OULU], { responses: { fmiWarnings: down } });

    expect(await screen.findByText("Warnings unavailable · FMI")).toBeTruthy();
    expect(app.apiCallsTo("/api/warnings")).toHaveLength(1);
    expect(selectedTab().getAttribute("aria-label")).not.toMatch(/warning/);
    expect(selectedTab().querySelector("[data-warning-level]")).toBeNull();
  });
});

describe("place page in the larger layout", () => {
  it("shows freshness, current conditions, the warning strips under them and the attribution", async () => {
    const app = await openPlaces([OULU], { language: "en-GB" });

    const conditions = await screen.findByRole("region", { name: "Current conditions" });
    const warnings = await screen.findByRole("region", { name: "Warnings" });
    expect(conditions.compareDocumentPosition(warnings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Updated just now")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Finnish Meteorological Institute, CC BY 4.0" })).toBeTruthy();

    await app.user.click(within(warnings).getByRole("button", { name: "Yellow warning: Traffic weather warning" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();

    await act(async () => window.history.back());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("heading", { level: 1, name: "Oulu" })).toBeTruthy();
  });
});

describe("add place and settings in the larger layout", () => {
  it("opens settings next to the place tabs, and browser back closes it", async () => {
    const app = await openPlaces([HELSINKI, SPRINGFIELD]);
    await placeHeading("Helsinki");

    await app.user.click(screen.getByRole("button", { name: "Settings" }));

    expect(await placeHeading("Settings")).toBeTruthy();
    expect(tabList()).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")).toBe("page");

    await act(async () => window.history.back());

    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).toBeNull();
  });

  it("opens add place next to the place tabs with the search focused, and back closes it", async () => {
    const app = await openPlaces([HELSINKI, SPRINGFIELD]);
    await placeHeading("Helsinki");

    await app.user.click(screen.getByRole("button", { name: "Add place" }));

    expect(await placeHeading("Add place")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Search for a place" }));
    expect(screen.getByRole("button", { name: "Use my location" })).toBeTruthy();
    expect(tabList()).toBeTruthy();

    await act(async () => window.history.back());

    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: "Add place" })).toBeNull();
  });

  it("adds a searched place as a new tab and shows it", async () => {
    const app = await openPlaces([HELSINKI]);
    await placeHeading("Helsinki");

    await app.user.click(screen.getByRole("button", { name: "Add place" }));
    await app.user.type(screen.getByRole("searchbox", { name: "Search for a place" }), "Springfield");
    const results = await screen.findByRole("list", { name: "Places found" });
    await app.user.click(within(results).getByRole("button", { name: /^Springfield\s*Missouri/ }));

    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: "Add place" })).toBeNull();
    expect(tabs().map((tab) => tab.getAttribute("aria-label")?.split(", ")[0])).toEqual(["Helsinki", "Springfield"]);
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);
  });

  it("closes settings and shows the place when a tab is clicked", async () => {
    const app = await openPlaces([HELSINKI, SPRINGFIELD]);
    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    await placeHeading("Settings");

    await app.user.click(within(tabList()).getByRole("tab", { name: /^Springfield/ }));

    expect(await placeHeading("Springfield")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).toBeNull());
  });

  it("returns to the place in one back step after clicking Settings from a nested screen", async () => {
    const app = await openPlaces([HELSINKI]);
    await placeHeading("Helsinki");

    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    await placeHeading("Settings");

    await app.user.click(screen.getByRole("button", { name: "Sources and attributions" }));
    expect(await placeHeading("Sources and attributions")).toBeTruthy();

    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await placeHeading("Settings")).toBeTruthy();

    await act(async () => window.history.back());

    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).toBeNull();
  });
});

describe("place navigation setting", () => {
  it("is hidden below 1024px", async () => {
    const app = await renderApp({ viewportWidth: PHONE, stored: stored([HELSINKI]) });
    await placeHeading("Helsinki");

    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await placeHeading("Settings")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Place navigation" })).toBeNull();
  });

  it("defaults to place tabs, switches immediately to the place sidebar, and survives a remount", async () => {
    const app = await openPlaces([HELSINKI, SPRINGFIELD]);
    await placeHeading("Helsinki");

    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await placeHeading("Settings")).toBeTruthy();

    const setting = screen.getByRole("group", { name: "Place navigation" });
    const tabsOption = within(setting).getByRole("radio", { name: "Place tabs" }) as HTMLInputElement;
    const sidebarOption = within(setting).getByRole("radio", { name: "Place sidebar" }) as HTMLInputElement;
    expect(tabsOption.checked).toBe(true);
    expect(sidebarOption.checked).toBe(false);

    await app.user.click(sidebarOption);

    expect(sidebarOption.checked).toBe(true);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("complementary")).toBeTruthy();
    expect(sidebarNav()).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")).toBe("page");
    expect(await app.storedPlaces()).toMatchObject({ placeNavigation: "sidebar" });

    await app.remount();

    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("complementary")).toBeTruthy();
    expect(sidebarRows()).toHaveLength(2);

    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    const remountedSetting = screen.getByRole("group", { name: "Place navigation" });
    await app.user.click(within(remountedSetting).getByRole("radio", { name: "Place tabs" }));

    expect(tabList()).toBeTruthy();
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(await app.storedPlaces()).toMatchObject({ placeNavigation: "tabs" });
  });
});

describe("place sidebar", () => {
  it("lists every place in the stored order, current location first, with its label, condition icon and temperature", async () => {
    const app = await openSidebarPlaces([CURRENT_LOCATION, SPRINGFIELD, HELSINKIBREEN], {
      geolocation: { coordinates: HELSINKI.coordinates },
    });

    const [helsinkiSummary, springfieldSummary, breenSummary] = await Promise.all([
      expectedForecastSummary(app, CURRENT_LOCATION),
      expectedForecastSummary(app, SPRINGFIELD),
      expectedForecastSummary(app, HELSINKIBREEN),
    ]);

    await waitFor(() => {
      const rows = sidebarRows();
      expect(rows).toHaveLength(3);
      expect(within(rows[0]!).getByRole("img").getAttribute("alt")).toBe(helsinkiSummary.condition);
      expect(within(rows[1]!).getByRole("img").getAttribute("alt")).toBe(springfieldSummary.condition);
      expect(within(rows[2]!).getByRole("img").getAttribute("alt")).toBe(breenSummary.condition);
    });

    const rows = sidebarRows();
    expect(rows[0]!.textContent).toContain("Helsinki");
    expect(rows[0]!.textContent).toContain("Current location");
    expect(rows[0]!.textContent).toContain(helsinkiSummary.degrees);
    expect(rows[1]!.textContent).toContain("Springfield");
    expect(rows[1]!.textContent).toContain("NWS");
    expect(rows[1]!.textContent).toContain(springfieldSummary.degrees);
    expect(rows[2]!.textContent).toContain("Helsinkibreen");
    expect(rows[2]!.textContent).toContain("Open-Meteo");
    expect(rows[2]!.textContent).toContain(breenSummary.degrees);
    expect(activeSidebarRow()).toBe(rows[0]);
  });

  it("omits condition icon and temperature while a place has no forecast yet", async () => {
    await openSidebarPlaces([CURRENT_LOCATION, SPRINGFIELD], { offline: true });

    const rows = sidebarRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Helsinki");
    expect(rows[0]!.textContent).toContain("Current location");
    expect(rows[1]!.textContent).toContain("Springfield");
    expect(rows[1]!.textContent).toContain("NWS");
    expect(within(sidebarNav()).queryByRole("img")).toBeNull();
    expect(sidebarNav().textContent).not.toContain("°");
  });

  it("switches place on click and with ↑ ↓ keys", async () => {
    const app = await openSidebarPlaces([HELSINKI, SPRINGFIELD, HELSINKIBREEN]);
    expect(await placeHeading("Helsinki")).toBeTruthy();

    await app.user.click(within(sidebarNav()).getByRole("button", { name: /^Springfield/ }));
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(activeSidebarRow().textContent).toContain("Springfield");
    expect(document.activeElement).toBe(activeSidebarRow());

    await app.user.keyboard("{ArrowDown}");
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();
    expect(activeSidebarRow().textContent).toContain("Helsinkibreen");
    expect(document.activeElement).toBe(activeSidebarRow());

    await app.user.keyboard("{ArrowDown}");
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();

    await app.user.keyboard("{ArrowUp}");
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(document.activeElement).toBe(activeSidebarRow());

    await app.user.keyboard("{Home}");
    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(document.activeElement).toBe(activeSidebarRow());
  });

  it("shows the warning pill on rows with warnings, and nothing without warnings or when warnings can't be loaded", async () => {
    const app = await openSidebarPlaces([OULU, HELSINKI, SPRINGFIELD], {
      language: "en-GB",
      responses: { fmiWarnings: withFmiWarnings(FIXTURES.fmiWarnings, [WIND]) },
    });

    const oulu = within(sidebarNav()).getByRole("button", { name: /^Oulu/ });
    await waitFor(() => expect(oulu.querySelector("[data-warning-level]")?.getAttribute("data-warning-level")).toBe("orange"));
    expect(oulu.querySelector("[data-warning-level]")?.textContent).toBe("Orange warning: Wind warning");
    expect(oulu.textContent).toMatch(/\sOrange warning: Wind warning$/);
    await vi.waitFor(() => expect(app.apiCallsTo("/api/warnings")).toHaveLength(3));

    const helsinki = within(sidebarNav()).getByRole("button", { name: /^Helsinki/ });
    expect(helsinki.querySelector("[data-warning-level]")).toBeNull();

    const springfield = within(sidebarNav()).getByRole("button", { name: /^Springfield/ });
    expect(springfield.querySelector("[data-warning-level]")?.getAttribute("data-warning-level")).toBe("yellow");
    expect(springfield.querySelector("[data-warning-level]")?.textContent).toBe("Yellow warning: Wind Advisory +1");
  });

  it("shows no warning pill when the warnings can't be loaded", async () => {
    const down = { meta: { ...FIXTURES.fmiWarnings.meta, status: 503 }, body: "Service Unavailable" };
    await openSidebarPlaces([OULU], { responses: { fmiWarnings: down } });

    expect(await screen.findByText("Warnings unavailable · FMI")).toBeTruthy();
    expect(activeSidebarRow().querySelector("[data-warning-level]")).toBeNull();
  });

  it("opens Add place and Settings in the main area next to the sidebar, and back or selecting a place closes them", async () => {
    const app = await openSidebarPlaces([HELSINKI, SPRINGFIELD]);
    await placeHeading("Helsinki");

    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await placeHeading("Settings")).toBeTruthy();
    expect(sidebarNav()).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")).toBe("page");

    await act(async () => window.history.back());
    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).toBeNull();

    await app.user.click(screen.getByRole("button", { name: "Add place" }));
    expect(await placeHeading("Add place")).toBeTruthy();
    expect(sidebarNav()).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add place" }).getAttribute("aria-current")).toBe("page");

    await app.user.click(within(sidebarNav()).getByRole("button", { name: /^Springfield/ }));
    expect(await placeHeading("Springfield")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("heading", { level: 1, name: "Add place" })).toBeNull());
  });
});

function dataTransfer() {
  const data: Record<string, string> = {};
  return {
    effectAllowed: "",
    dropEffect: "",
    setData(type: string, value: string) {
      data[type] = value;
    },
    getData(type: string) {
      return data[type] ?? "";
    },
  };
}

function drag(from: HTMLElement, onto: HTMLElement) {
  const transfer = dataTransfer();
  fireEvent.dragStart(from, { dataTransfer: transfer });
  fireEvent.dragOver(onto, { dataTransfer: transfer });
  fireEvent.drop(onto, { dataTransfer: transfer });
  fireEvent.dragEnd(from, { dataTransfer: transfer });
}

function tabNames() {
  return tabs().map((tab) => tab.getAttribute("aria-label")?.split(", ")[0]);
}

function sidebarNames() {
  return sidebarRows().map((row) => row.textContent?.split(" ")[0]);
}

async function expectOrderInSettingsAndStorage(app: AppHarness, names: string[]) {
  const saved = (await app.storedPlaces()) as { places: Place[] };
  expect(saved.places.map((place) => place.name)).toEqual(names);

  await app.user.click(screen.getByRole("button", { name: "Settings" }));
  const list = await screen.findByRole("list", { name: "Places" });
  expect(within(list).getAllByRole("listitem").map((item) => item.querySelector("b")?.textContent)).toEqual(
    names.map((name, index) => (index === 0 && saved.places[0]!.isCurrentLocation ? "Current location" : name)),
  );
}

const CURRENT_AND_SAVED = [CURRENT_LOCATION, SPRINGFIELD, HELSINKIBREEN, OULU];
const GEOLOCATION = { geolocation: { coordinates: HELSINKI.coordinates } };

describe("reordering places", () => {
  it("drags a saved place to a new position in the place tabs, the same order settings shows and saves", async () => {
    const app = await openPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");
    expect(tabNames()).toEqual(["Current location", "Springfield", "Helsinkibreen", "Oulu"]);

    drag(tabs()[3]!, tabs()[1]!);
    expect(tabNames()).toEqual(["Current location", "Oulu", "Springfield", "Helsinkibreen"]);

    drag(tabs()[1]!, tabs()[3]!);
    expect(tabNames()).toEqual(["Current location", "Springfield", "Helsinkibreen", "Oulu"]);

    await expectOrderInSettingsAndStorage(app, ["Helsinki", "Springfield", "Helsinkibreen", "Oulu"]);
  });

  it("keeps the current location first when dragging in the place tabs", async () => {
    const app = await openPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");

    drag(tabs()[2]!, tabs()[0]!);
    expect(tabNames()).toEqual(["Current location", "Springfield", "Helsinkibreen", "Oulu"]);

    drag(tabs()[0]!, tabs()[2]!);
    expect(tabNames()).toEqual(["Current location", "Springfield", "Helsinkibreen", "Oulu"]);

    const saved = (await app.storedPlaces()) as { places: Place[] };
    expect(saved.places.map((place) => place.id)).toEqual(CURRENT_AND_SAVED.map((place) => place.id));
  });

  it("moves the focused tab's place with Alt + ← →, never past the current location, keeping focus on it", async () => {
    const app = await openPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");

    await app.user.click(within(tabList()).getByRole("tab", { name: /^Helsinkibreen/ }));
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();

    await app.user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(tabNames()).toEqual(["Current location", "Springfield", "Oulu", "Helsinkibreen"]);
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Helsinkibreen/);

    await app.user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(tabNames()).toEqual(["Current location", "Springfield", "Oulu", "Helsinkibreen"]);

    await app.user.keyboard("{Alt>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Alt}");
    expect(tabNames()).toEqual(["Current location", "Helsinkibreen", "Springfield", "Oulu"]);
    expect(document.activeElement).toBe(selectedTab());
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Helsinkibreen/);
    expect(screen.getByRole("heading", { level: 1, name: "Helsinkibreen" })).toBeTruthy();

    await app.user.keyboard("{ArrowRight}");
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(tabNames()).toEqual(["Current location", "Helsinkibreen", "Springfield", "Oulu"]);

    await app.user.keyboard("{Home}{Alt>}{ArrowRight}{/Alt}");
    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(tabNames()).toEqual(["Current location", "Helsinkibreen", "Springfield", "Oulu"]);

    await expectOrderInSettingsAndStorage(app, ["Helsinki", "Helsinkibreen", "Springfield", "Oulu"]);
  });

  it("drags a saved place to a new position in the place sidebar, keeping the current location first", async () => {
    const app = await openSidebarPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");
    expect(sidebarNames()).toEqual(["Helsinki", "Springfield", "Helsinkibreen", "Oulu"]);

    drag(sidebarRows()[3]!, sidebarRows()[1]!);
    expect(sidebarNames()).toEqual(["Helsinki", "Oulu", "Springfield", "Helsinkibreen"]);

    drag(sidebarRows()[2]!, sidebarRows()[0]!);
    drag(sidebarRows()[0]!, sidebarRows()[3]!);
    expect(sidebarNames()).toEqual(["Helsinki", "Oulu", "Springfield", "Helsinkibreen"]);

    await expectOrderInSettingsAndStorage(app, ["Helsinki", "Oulu", "Springfield", "Helsinkibreen"]);
  });

  it("moves the focused sidebar row's place with Alt + ↑ ↓, never past the current location, keeping focus on it", async () => {
    const app = await openSidebarPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");

    await app.user.click(within(sidebarNav()).getByRole("button", { name: /^Oulu/ }));
    expect(await placeHeading("Oulu")).toBeTruthy();

    await app.user.keyboard("{Alt>}{ArrowUp}{ArrowUp}{ArrowUp}{/Alt}");
    expect(sidebarNames()).toEqual(["Helsinki", "Oulu", "Springfield", "Helsinkibreen"]);
    expect(document.activeElement).toBe(activeSidebarRow());
    expect(activeSidebarRow().textContent).toContain("Oulu");

    await app.user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(sidebarNames()).toEqual(["Helsinki", "Springfield", "Oulu", "Helsinkibreen"]);
    expect(document.activeElement).toBe(activeSidebarRow());

    await app.user.keyboard("{ArrowUp}");
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(sidebarNames()).toEqual(["Helsinki", "Springfield", "Oulu", "Helsinkibreen"]);

    await app.user.keyboard("{ArrowUp}{Alt>}{ArrowDown}{/Alt}");
    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(sidebarNames()).toEqual(["Helsinki", "Springfield", "Oulu", "Helsinkibreen"]);

    await expectOrderInSettingsAndStorage(app, ["Helsinki", "Springfield", "Oulu", "Helsinkibreen"]);
  });

  it("focuses a clicked tab, so Alt + ← → moves it in browsers that don't focus buttons on click", async () => {
    const app = await openPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");

    fireEvent.click(within(tabList()).getByRole("tab", { name: /^Oulu/ }));
    expect(await placeHeading("Oulu")).toBeTruthy();
    expect(document.activeElement).toBe(selectedTab());

    await app.user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(tabNames()).toEqual(["Current location", "Springfield", "Oulu", "Helsinkibreen"]);
    expect(document.activeElement).toBe(selectedTab());
  });

  it("focuses a clicked sidebar row, so Alt + ↑ ↓ moves it in browsers that don't focus buttons on click", async () => {
    const app = await openSidebarPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");

    fireEvent.click(within(sidebarNav()).getByRole("button", { name: /^Springfield/ }));
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(document.activeElement).toBe(activeSidebarRow());

    await app.user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(sidebarNames()).toEqual(["Helsinki", "Helsinkibreen", "Springfield", "Oulu"]);
    expect(document.activeElement).toBe(activeSidebarRow());
  });

  it("doesn't move places with Ctrl + arrows, which macOS keeps for switching spaces", async () => {
    const app = await openPlaces(CURRENT_AND_SAVED, GEOLOCATION);
    await placeHeading("Helsinki");
    await app.user.click(within(tabList()).getByRole("tab", { name: /^Springfield/ }));
    expect(await placeHeading("Springfield")).toBeTruthy();

    await app.user.keyboard("{Control>}{ArrowRight}{/Control}");
    expect(tabNames()).toEqual(["Current location", "Springfield", "Helsinkibreen", "Oulu"]);
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);

    await app.user.keyboard("{Control>}{ArrowLeft}{/Control}");
    expect(tabNames()).toEqual(["Current location", "Springfield", "Helsinkibreen", "Oulu"]);
    expect(selectedTab().getAttribute("aria-label")).toMatch(/^Springfield/);

    await app.user.keyboard("{ArrowRight}");
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();
    expect(tabNames()).toEqual(["Current location", "Springfield", "Helsinkibreen", "Oulu"]);
  });
});

describe("reorder shortcut hint", () => {
  const MAC_SAFARI: NavigatorPlatform = { platform: "MacIntel" };
  const MAC_CHROME: NavigatorPlatform = { platform: "MacIntel", userAgentData: { platform: "macOS" } };
  const IPAD_SAFARI: NavigatorPlatform = { platform: "iPad" };
  const WINDOWS_CHROME: NavigatorPlatform = { platform: "Win32", userAgentData: { platform: "Windows" } };

  it.each([
    ["⌥ Option", "Safari on a Mac", MAC_SAFARI],
    ["⌥ Option", "Chrome on a Mac", MAC_CHROME],
    ["⌥ Option", "Safari on an iPad", IPAD_SAFARI],
    ["Alt", "Chrome on Windows", WINDOWS_CHROME],
    ["Alt", "Firefox on Linux", LINUX_FIREFOX],
  ])("names the %s key for %s on saved places' tabs, sidebar rows and in settings", async (key, _, platform) => {
    const app = await openPlaces(CURRENT_AND_SAVED, { ...GEOLOCATION, platform });
    await placeHeading("Helsinki");

    const [current, saved] = tabs();
    expect(current!.getAttribute("aria-keyshortcuts")).toBeNull();
    expect(current!.getAttribute("title")).toBeNull();
    expect(saved!.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowLeft Alt+ArrowRight");
    expect(saved!.getAttribute("title")).toBe(`Drag, or press ${key} + ← →, to move this place`);

    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    const setting = await screen.findByRole("region", { name: "Place navigation" });
    expect(within(setting).getByText(`To move a place, select it in the place tabs and press ${key} + ← →, or drag it.`)).toBeTruthy();

    await app.user.click(within(setting).getByRole("radio", { name: "Place sidebar" }));
    expect(within(setting).getByText(`To move a place, select it in the place sidebar and press ${key} + ↑ ↓, or drag it.`)).toBeTruthy();
    const rows = sidebarRows();
    expect(rows[0]!.getAttribute("aria-keyshortcuts")).toBeNull();
    expect(rows[1]!.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
    expect(rows[1]!.getAttribute("title")).toBe(`Drag, or press ${key} + ↑ ↓, to move this place`);
  });
});
