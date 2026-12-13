import { act, screen, within } from "@testing-library/react";
import type { Forecast } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_VERSION, PLACES_KEY, type Place } from "./store/places.ts";
import { renderApp, type AppHarness } from "./test/harness.tsx";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function searchBox() {
  return screen.getByRole("searchbox", { name: "Search for a place" });
}

async function search(app: AppHarness, text: string) {
  const box = searchBox();
  await app.user.clear(box);
  await app.user.type(box, text);
}

async function pickResult(app: AppHarness, name: RegExp) {
  const results = await screen.findByRole("list", { name: "Places found" });
  await app.user.click(within(results).getByRole("button", { name }));
}

async function expectedTemperature(app: AppHarness, query: Record<string, string>): Promise<string> {
  const res = await app.backend.request(`/api/forecast?${new URLSearchParams(query)}`);
  const forecast = (await res.json()) as Forecast;
  const value = forecast.current.temperature!;
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value)}°C`;
}

async function openSettings(app: AppHarness) {
  await app.user.click(screen.getByRole("button", { name: "Settings" }));
}

async function placeHeading(name: string) {
  return screen.findByRole("heading", { level: 1, name });
}

async function browserHistory(step: () => void) {
  await act(async () => {
    step();
  });
}

describe("first run: adding a place", () => {
  it.each([
    {
      country: "a Finnish place gets FMI",
      query: "Helsinki",
      result: /^Helsinki\s*Uusimaa, Finland$/,
      name: "Helsinki",
      stored: { country: "FI", region: "Uusimaa", openMeteoId: "658225", timeZone: "Europe/Helsinki" },
      source: "fmi",
      badge: "FMI · Official · Finland",
      attribution: "Finnish Meteorological Institute, CC BY 4.0",
      forecast: { source: "fmi", lat: "60.1695", lon: "24.9355", tz: "Europe/Helsinki" },
    },
    {
      country: "a place with no national source gets Open-Meteo",
      query: "Helsinki",
      result: /^Helsinkibreen\s*Svalbard, Svalbard (and|&) Jan Mayen$/,
      name: "Helsinkibreen",
      stored: { country: "SJ", region: "Svalbard", openMeteoId: "2730686", timeZone: "Arctic/Longyearbyen" },
      source: "openmeteo",
      badge: "Open-Meteo · Aggregator",
      attribution: "Weather data by Open-Meteo.com",
      forecast: { source: "openmeteo", lat: "78.9558", lon: "16.8351", tz: "Arctic/Longyearbyen" },
    },
  ])("$country", async ({ query, result, name, stored, source, badge, attribution, forecast }) => {
    const app = await renderApp();

    expect(screen.getByRole("heading", { level: 1, name: "Vindy Weather" })).toBeTruthy();
    await search(app, query);
    expect(await screen.findByRole("link", { name: "Place search by Open-Meteo.com (GeoNames)" })).toBeTruthy();
    await pickResult(app, result);

    expect(await placeHeading(name)).toBeTruthy();
    expect(screen.getByText(badge)).toBeTruthy();
    const temperature = await screen.findByLabelText("Current temperature");
    expect(temperature.textContent).toBe(await expectedTemperature(app, forecast));
    expect(screen.getByText("Updated just now")).toBeTruthy();
    expect(screen.getByRole("link", { name: attribution })).toBeTruthy();

    expect(app.apiCallsTo("/api/sources")).toHaveLength(1);
    expect(app.apiCallsTo("/api/forecast")).toEqual([`/api/forecast?${new URLSearchParams(forecast)}`]);
    const saved = (await app.storedPlaces()) as { version: number; places: unknown[]; lastViewedPlaceId: string };
    expect(saved.version).toBe(CURRENT_VERSION);
    expect(saved.places).toEqual([expect.objectContaining({ name, source, ...stored })]);
    expect(saved.lastViewedPlaceId).toBe((saved.places[0] as { id: string }).id);
  });
});

describe("adding a place that is already saved", () => {
  it("opens the existing place instead of adding a copy", async () => {
    const app = await renderApp();
    await search(app, "Helsinki");
    await pickResult(app, /^Helsinki\s*Uusimaa/);
    await placeHeading("Helsinki");

    await openSettings(app);
    await search(app, "Springfield");
    await pickResult(app, /^Springfield\s*Missouri/);
    await placeHeading("Springfield");

    await openSettings(app);
    await search(app, "Helsinki");
    await pickResult(app, /^Helsinki\s*Uusimaa/);

    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(screen.getByText("FMI · Official · Finland")).toBeTruthy();
    expect(app.apiCallsTo("/api/sources")).toHaveLength(2);
    const saved = (await app.storedPlaces()) as { places: { name: string; id: string }[]; lastViewedPlaceId: string };
    expect(saved.places.map((place) => place.name)).toEqual(["Helsinki", "Springfield"]);
    expect(saved.lastViewedPlaceId).toBe(saved.places[0]!.id);
  });
});

describe("place search", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("says when no places match", async () => {
    const app = await renderApp();
    await search(app, "zzznotaplacezzz");

    expect(await screen.findByText("No places found")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Places found" })).toBeNull();
  });

  it("says Open-Meteo isn't responding and searches again on retry", async () => {
    const app = await renderApp();
    app.upstream.fail("search", 1);
    await search(app, "Helsinki");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Open-Meteo isn't responding");
    await app.user.click(within(alert).getByRole("button", { name: "Try again" }));

    const results = await screen.findByRole("list", { name: "Places found" });
    expect(within(results).getByRole("button", { name: /^Helsinki\s*Uusimaa, Finland$/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(app.upstream.callsTo("search")).toHaveLength(2);
  });
});

describe("storage", () => {
  it("keeps places and their cached forecast across a remount", async () => {
    const app = await renderApp();
    await search(app, "Helsinki");
    await pickResult(app, /^Helsinki\s*Uusimaa/);
    const temperature = (await screen.findByLabelText("Current temperature")).textContent;

    app.setOffline(true);
    await app.remount();

    expect(await placeHeading("Helsinki")).toBeTruthy();
    expect(screen.getByText("FMI · Official · Finland")).toBeTruthy();
    expect((await screen.findByLabelText("Current temperature")).textContent).toBe(temperature);
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);
  });

});

describe("units and formatting defaults", () => {
  it("shows °F with navigator.language en-US", async () => {
    const app = await renderApp({ language: "en-US", now: "2026-11-24T13:00:00Z" });
    await search(app, "Helsinki");
    await pickResult(app, /^Helsinki\s*Uusimaa/);

    const temperature = await screen.findByLabelText("Current temperature");
    const res = await app.backend.request(
      `/api/forecast?${new URLSearchParams({ source: "fmi", lat: "60.1695", lon: "24.9355", tz: "Europe/Helsinki" })}`,
    );
    const forecast = (await res.json()) as Forecast;
    const fahrenheit = Math.round((forecast.current.temperature! * 9) / 5 + 32);
    expect(temperature.textContent).toBe(`${fahrenheit}°F`);
    expect(screen.getByText("3:00 PM")).toBeTruthy();
  });

});

const HELSINKI_PLACE: Place = {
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

const SPRINGFIELD_PLACE: Place = {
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

const HELSINKIBREEN_PLACE: Place = {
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

function storedPlacesState(places: Place[], lastViewedPlaceId: string | null = places[0]?.id ?? null) {
  return { [PLACES_KEY]: { version: 1, places, lastViewedPlaceId } };
}

describe("place pager", () => {
  it("changes the visible place and active dot with arrow keys and remembers the place viewed last", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI_PLACE, SPRINGFIELD_PLACE, HELSINKIBREEN_PLACE], HELSINKI_PLACE.id),
    });

    expect(await placeHeading("Helsinki")).toBeTruthy();
    const dotsNav = screen.getByRole("navigation", { name: "Places" });
    expect(within(dotsNav).getByRole("button", { name: "Helsinki" }).getAttribute("aria-current")).toBe("true");
    expect(within(dotsNav).getByRole("button", { name: "Springfield" }).getAttribute("aria-current")).toBeNull();

    await app.user.keyboard("{ArrowRight}");
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(within(dotsNav).getByRole("button", { name: "Springfield" }).getAttribute("aria-current")).toBe("true");
    expect(within(dotsNav).getByRole("button", { name: "Helsinki" }).getAttribute("aria-current")).toBeNull();

    await app.user.keyboard("{ArrowRight}");
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();
    expect(within(dotsNav).getByRole("button", { name: "Helsinkibreen" }).getAttribute("aria-current")).toBe("true");

    await app.remount();
    expect(await placeHeading("Helsinkibreen")).toBeTruthy();
    const remountedDots = screen.getByRole("navigation", { name: "Places" });
    expect(within(remountedDots).getByRole("button", { name: "Helsinkibreen" }).getAttribute("aria-current")).toBe(
      "true",
    );

    await app.user.keyboard("{ArrowLeft}");
    expect(await placeHeading("Springfield")).toBeTruthy();
    expect(within(remountedDots).getByRole("button", { name: "Springfield" }).getAttribute("aria-current")).toBe(
      "true",
    );
  });

  it("updates the visible place, dots and stored last viewed place when IntersectionObserver reports a swipe", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI_PLACE, SPRINGFIELD_PLACE], HELSINKI_PLACE.id),
    });

    expect(await placeHeading("Helsinki")).toBeTruthy();
    app.swipeTo(SPRINGFIELD_PLACE.id);

    expect(await placeHeading("Springfield")).toBeTruthy();
    const dotsNav = screen.getByRole("navigation", { name: "Places" });
    expect(within(dotsNav).getByRole("button", { name: "Springfield" }).getAttribute("aria-current")).toBe("true");
    const saved = (await app.storedPlaces()) as { lastViewedPlaceId: string };
    expect(saved.lastViewedPlaceId).toBe(SPRINGFIELD_PLACE.id);
  });

});

describe("settings screen and history back", () => {
  it("opens settings from a place page and closes it on browser back", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI_PLACE, SPRINGFIELD_PLACE], SPRINGFIELD_PLACE.id),
    });

    expect(await placeHeading("Springfield")).toBeTruthy();
    const lengthBefore = window.history.length;

    await openSettings(app);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(window.history.length).toBeGreaterThanOrEqual(lengthBefore);
    expect(screen.getByRole("heading", { level: 2, name: "Places" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "About" })).toBeTruthy();
    expect(screen.getByText("Open source · MIT")).toBeTruthy();

    await browserHistory(() => window.history.back());

    expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).toBeNull();
    expect(await placeHeading("Springfield")).toBeTruthy();
  });

  it("does not reopen a closed settings screen on browser forward", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI_PLACE], HELSINKI_PLACE.id),
    });

    await openSettings(app);
    await app.user.click(screen.getByRole("button", { name: "Back" }));
    expect(await placeHeading("Helsinki")).toBeTruthy();

    await browserHistory(() => window.history.forward());

    expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).toBeNull();
    expect(await placeHeading("Helsinki")).toBeTruthy();

    await openSettings(app);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    await browserHistory(() => window.history.back());
    expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).toBeNull();
    expect(await placeHeading("Helsinki")).toBeTruthy();
  });

});

describe("places list in settings", () => {

  it("reorders places with move up/down buttons and persists the order", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI_PLACE, SPRINGFIELD_PLACE, HELSINKIBREEN_PLACE], HELSINKI_PLACE.id),
    });

    await openSettings(app);
    const list = screen.getByRole("list", { name: "Places" });

    await app.user.click(within(list).getByRole("button", { name: "Move Helsinkibreen up" }));
    expect(within(list).getAllByRole("listitem").map((el) => el.querySelector("b")?.textContent)).toEqual([
      "Helsinki",
      "Helsinkibreen",
      "Springfield",
    ]);

    await app.user.click(within(list).getByRole("button", { name: "Move Helsinki down" }));
    expect(within(list).getAllByRole("listitem").map((el) => el.querySelector("b")?.textContent)).toEqual([
      "Helsinkibreen",
      "Helsinki",
      "Springfield",
    ]);

    const saved = (await app.storedPlaces()) as { places: Place[] };
    expect(saved.places.map((p) => p.name)).toEqual(["Helsinkibreen", "Helsinki", "Springfield"]);

    await app.remount();
    await openSettings(app);
    const reloadedList = screen.getByRole("list", { name: "Places" });
    expect(within(reloadedList).getAllByRole("listitem").map((el) => el.querySelector("b")?.textContent)).toEqual([
      "Helsinkibreen",
      "Helsinki",
      "Springfield",
    ]);
  });

});
