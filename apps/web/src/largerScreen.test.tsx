import { act, screen, waitFor, within } from "@testing-library/react";
import type { Forecast } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "./i18n/en.json";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiWarnings, type FmiWarningEdit } from "./test/fixtures.ts";
import { renderApp, type AppHarness, type RenderAppOptions } from "./test/harness.tsx";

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

function stored(places: Place[], lastViewedPlaceId: string = places[0]!.id) {
  return { [PLACES_KEY]: { version: 1, places, lastViewedPlaceId } };
}

function openPlaces(places: Place[], options: RenderAppOptions = {}) {
  return renderApp({ viewportWidth: LARGER, ...options, stored: stored(places) });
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

function placeHeading(name: string) {
  return screen.findByRole("heading", { level: 1, name });
}

async function expectedTabLabel(app: AppHarness, place: Place, name = place.name): Promise<string> {
  const query = {
    source: place.source,
    lat: String(place.coordinates.lat),
    lon: String(place.coordinates.lon),
    tz: place.timeZone,
  };
  const res = await app.backend.request(`/api/forecast?${new URLSearchParams(query)}`);
  const { current } = (await res.json()) as Forecast;
  const temperature = new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(current.temperature!);
  return `${name}, ${en.conditions[current.condition]}, ${temperature}°C`;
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
});
