import { act, screen, within } from "@testing-library/react";
import type { Forecast } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_DEBOUNCE_MS } from "./screens/PlaceSearch.tsx";
import { CURRENT_VERSION, PLACES_KEY } from "./store/places.ts";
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
      country: "a US place gets NWS",
      query: "Springfield",
      result: /^Springfield\s*Missouri, United States$/,
      name: "Springfield",
      stored: { country: "US", region: "Missouri", openMeteoId: "4409896", timeZone: "America/Chicago" },
      source: "nws",
      badge: "NWS · Official · United States",
      attribution: "National Weather Service",
      forecast: { source: "nws", lat: "37.2153", lon: "-93.2982", tz: "America/Chicago" },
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

  it("shows how old the forecast is as the clock moves on", async () => {
    const app = await renderApp();
    await search(app, "Helsinki");
    await pickResult(app, /^Helsinki\s*Uusimaa/);
    await screen.findByLabelText("Current temperature");

    app.clock.advance(12 * 60_000);
    await app.remount();

    expect(await screen.findByText("Updated 12 minutes ago")).toBeTruthy();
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
  it("does nothing for a single character", async () => {
    const app = await renderApp();
    await search(app, "H");
    await act(() => sleep(SEARCH_DEBOUNCE_MS * 2));

    expect(screen.queryByRole("list", { name: "Places found" })).toBeNull();
    expect(screen.queryByText("No places found")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(app.apiCallsTo("/api/search")).toHaveLength(0);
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

  it("migrates a version 1 stored list on load", async () => {
    const app = await renderApp({
      language: "en-FI",
      stored: {
        [PLACES_KEY]: {
          version: 1,
          places: [
            {
              id: "p1",
              name: "Helsinki",
              region: "Uusimaa",
              country: "FI",
              coordinates: { lat: 60.1695, lon: 24.9355 },
              timeZone: "Europe/Helsinki",
              source: "fmi",
              openMeteoId: "658225",
            },
          ],
          lastViewedPlaceId: "p1",
        },
      },
    });

    expect(await placeHeading("Helsinki")).toBeTruthy();
    const temperature = await screen.findByLabelText("Current temperature");
    expect(temperature.textContent).toBe(
      await expectedTemperature(app, { source: "fmi", lat: "60.1695", lon: "24.9355", tz: "Europe/Helsinki" }),
    );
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

  it("shows °C and a 24-hour clock with navigator.language en-FI", async () => {
    const app = await renderApp({ language: "en-FI", now: "2026-11-24T13:00:00Z" });
    await search(app, "Helsinki");
    await pickResult(app, /^Helsinki\s*Uusimaa/);

    const temperature = await screen.findByLabelText("Current temperature");
    expect(temperature.textContent).toBe(
      await expectedTemperature(app, { source: "fmi", lat: "60.1695", lon: "24.9355", tz: "Europe/Helsinki" }),
    );
    expect(screen.getByText("15.00")).toBeTruthy();
  });
});
