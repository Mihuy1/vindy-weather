import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { act, screen, within } from "@testing-library/react";
import type { Forecast } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forecastKey, QUERY_CACHE_KEY } from "./query.ts";
import { CURRENT_VERSION, PLACES_KEY, type Place } from "./store/places.ts";
import { renderApp, type AppHarness } from "./test/harness.tsx";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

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

const HELGOLAND: Place = {
  id: "place-helgoland",
  name: "Helgoland",
  region: "Schleswig-Holstein",
  country: "DE",
  countryName: "Germany",
  coordinates: { lat: 54.1823, lon: 7.8857 },
  timeZone: "Europe/Berlin",
  source: "dwd",
  openMeteoId: "2906530",
};

const DUBLIN: Place = {
  id: "place-dublin",
  name: "Dublin",
  region: "Leinster",
  country: "IE",
  countryName: "Ireland",
  coordinates: { lat: 53.3498, lon: -6.2603 },
  timeZone: "Europe/Dublin",
  source: "metie",
  openMeteoId: "2964574",
};

function storedPlacesState(places: Place[], lastViewedPlaceId: string | null = places[0]?.id ?? null) {
  return {
    [PLACES_KEY]: {
      version: CURRENT_VERSION,
      places,
      lastViewedPlaceId,
      unitSystem: null,
      windSpeedUnit: null,
    },
  };
}

async function openSettings(app: AppHarness) {
  await app.user.click(screen.getByRole("button", { name: "Settings" }));
  await screen.findByRole("heading", { level: 1, name: "Settings" });
}

async function openPlaceInSettings(app: AppHarness, name: RegExp) {
  const list = screen.getByRole("list", { name: "Places" });
  await app.user.click(within(list).getByRole("button", { name }));
}

async function expectedTemperature(app: AppHarness, query: Record<string, string>): Promise<string> {
  const res = await app.backend.request(`/api/forecast?${new URLSearchParams(query)}`);
  const forecast = (await res.json()) as Forecast;
  const value = forecast.current.temperature!;
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value)}°C`;
}

describe("source picker", () => {
  it("lists only covering sources with badges and marks the default source", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI, SPRINGFIELD, HELSINKIBREEN], HELSINKI.id),
    });

    await openSettings(app);
    await openPlaceInSettings(app, /^Helsinki\s+Finland/);

    expect(await screen.findByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
    const helsinkiSources = await screen.findByRole("list", { name: "Source" });
    const helsinkiButtons = within(helsinkiSources).getAllByRole("button");
    expect(helsinkiButtons).toHaveLength(3);
    expect(helsinkiButtons[0]!.textContent).toContain("FMI");
    expect(helsinkiButtons[0]!.textContent).toContain("Official · Finland");
    expect(helsinkiButtons[0]!.textContent).toContain("Default");
    expect(helsinkiButtons[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(helsinkiButtons[1]!.textContent).toContain("SMHI");
    expect(helsinkiButtons[1]!.textContent).toContain("Official · Sweden");
    expect(helsinkiButtons[1]!.textContent).not.toContain("Default");
    expect(helsinkiButtons[1]!.getAttribute("aria-pressed")).toBe("false");
    expect(helsinkiButtons[2]!.textContent).toContain("MET Norway");
    expect(helsinkiButtons[2]!.textContent).toContain("Official · Norway");
    expect(helsinkiSources.textContent).not.toContain("NWS");
    expect(helsinkiSources.textContent).not.toContain("Open-Meteo");

    await app.user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();

    await openPlaceInSettings(app, /^Springfield/);
    expect(await screen.findByRole("heading", { level: 1, name: "Springfield" })).toBeTruthy();
    const springfieldSources = await screen.findByRole("list", { name: "Source" });
    const springfieldButtons = within(springfieldSources).getAllByRole("button");
    expect(springfieldButtons).toHaveLength(2);
    expect(springfieldSources.textContent).toContain("MET Norway");
    expect(springfieldSources.textContent).toContain("Official · Norway");
    expect(springfieldSources.textContent).toContain("NWS");
    expect(springfieldSources.textContent).toContain("Official · United States");
    expect(springfieldSources.textContent).not.toContain("FMI");
    expect(springfieldSources.textContent).not.toContain("SMHI");
    expect(springfieldSources.textContent).not.toContain("Open-Meteo");
    const nwsBtn = within(springfieldSources).getByRole("button", { name: /NWS/ });
    expect(nwsBtn.textContent).toContain("Default");
    expect(nwsBtn.getAttribute("aria-pressed")).toBe("true");

    await app.user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();

    await openPlaceInSettings(app, /^Helsinkibreen/);
    expect(await screen.findByRole("heading", { level: 1, name: "Helsinkibreen" })).toBeTruthy();
    const svalbardSources = await screen.findByRole("list", { name: "Source" });
    const svalbardButtons = within(svalbardSources).getAllByRole("button");
    expect(svalbardButtons).toHaveLength(2);
    const openMeteoBtn = within(svalbardSources).getByRole("button", { name: /Open-Meteo/ });
    expect(openMeteoBtn.textContent).toContain("Aggregator");
    expect(openMeteoBtn.textContent).toContain("Default");
    expect(openMeteoBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("labels DWD via Bright Sky with its wrapper in the place header and the source picker, crediting both", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELGOLAND], HELGOLAND.id),
      now: "2026-12-09T18:10:00Z",
    });

    expect(await screen.findByText("DWD · Official · Germany via Bright Sky")).toBeTruthy();
    expect(await screen.findByLabelText("Current temperature")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Based on data from Deutscher Wetterdienst" }).getAttribute("href")).toBe(
      "https://www.dwd.de/EN/service/legal_notice/legal_notice.html",
    );
    expect(screen.getByRole("link", { name: "Bright Sky" }).getAttribute("href")).toBe("https://brightsky.dev/");

    await openSettings(app);
    await openPlaceInSettings(app, /^Helgoland/);
    const sources = await screen.findByRole("list", { name: "Source" });
    const buttons = within(sources).getAllByRole("button");
    expect(buttons.map((button) => button.querySelector("b")?.textContent)).toEqual(["MET Norway", "DWD"]);
    expect(within(buttons[0]!).getByText("Official · Norway")).toBeTruthy();
    expect(within(buttons[1]!).getByText("Official · Germany via Bright Sky")).toBeTruthy();
    expect(buttons[1]!.textContent).toContain("Default");
    expect(buttons[1]!.getAttribute("aria-pressed")).toBe("true");
  });

  it("shows Met Éireann with the Official · Ireland badge, compact forecast footer, and covering sources in Ireland", async () => {
    const app = await renderApp({
      stored: storedPlacesState([DUBLIN], DUBLIN.id),
      now: "2026-12-13T11:30:00Z",
    });

    expect(await screen.findByText("Met Éireann · Official · Ireland")).toBeTruthy();
    expect(await screen.findByLabelText("Current temperature")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Copyright Met Éireann · Source met.ie · Modified from the original" }).getAttribute("href"),
    ).toBe("https://www.met.ie/about-us/specialised-services/open-data");

    await openSettings(app);
    await openPlaceInSettings(app, /^Dublin/);
    const sources = await screen.findByRole("list", { name: "Source" });
    const buttons = within(sources).getAllByRole("button");
    expect(buttons.map((button) => button.querySelector("b")?.textContent)).toEqual(["MET Norway", "Met Éireann"]);
    expect(within(buttons[0]!).getByText("Official · Norway")).toBeTruthy();
    expect(within(buttons[1]!).getByText("Official · Ireland")).toBeTruthy();
    expect(buttons[1]!.textContent).toContain("Default");
    expect(buttons[1]!.getAttribute("aria-pressed")).toBe("true");
  });

  it("switches the place source and fetches and shows the new source's forecast right away", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI], HELSINKI.id),
    });

    expect(await screen.findByText("FMI · Official · Finland")).toBeTruthy();
    await screen.findByLabelText("Current temperature");

    const rootState = { marker: "root" };
    window.history.replaceState(rootState, "");

    await openSettings(app);
    await openPlaceInSettings(app, /^Helsinki\s+Finland/);
    const sourcesList = await screen.findByRole("list", { name: "Source" });
    await app.user.click(within(sourcesList).getByRole("button", { name: /SMHI/ }));

    expect(await screen.findByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
    expect(await screen.findByText("SMHI · Official · Sweden")).toBeTruthy();
    const expectedTemp = await expectedTemperature(app, {
      source: "smhi",
      lat: "60.1695",
      lon: "24.9355",
      tz: "Europe/Helsinki",
    });
    await vi.waitFor(() => {
      expect(screen.getByLabelText("Current temperature").textContent).toBe(expectedTemp);
    });
    expect(screen.getByRole("link", { name: "SMHI, CC BY 4.0" })).toBeTruthy();
    expect(app.apiCallsTo("/api/forecast")).toContainEqual(
      "/api/forecast?source=smhi&lat=60.1695&lon=24.9355&tz=Europe%2FHelsinki",
    );

    const saved = (await app.storedPlaces()) as { places: Place[] };
    expect(saved.places[0]!.source).toBe("smhi");
    expect(window.history.state).toEqual(rootState);

    await app.remount();
    expect(await screen.findByText("SMHI · Official · Sweden")).toBeTruthy();
  });

  it("opens from Change source on an out-of-coverage error and loads the new source's forecast", async () => {
    const newYorkWithFmi: Place = {
      id: "new-york",
      name: "New York",
      country: "US",
      coordinates: { lat: 40.7128, lon: -74.006 },
      timeZone: "America/New_York",
      source: "fmi",
      openMeteoId: "5128581",
    };
    const app = await renderApp({
      stored: storedPlacesState([newYorkWithFmi], newYorkWithFmi.id),
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("FMI doesn't cover this place");

    await app.user.click(within(alert).getByRole("button", { name: "Change source" }));

    expect(await screen.findByRole("heading", { level: 1, name: "New York" })).toBeTruthy();
    const sourcesList = await screen.findByRole("list", { name: "Source" });
    expect(sourcesList.textContent).not.toContain("FMI");
    await app.user.click(within(sourcesList).getByRole("button", { name: /NWS/ }));

    expect(await screen.findByText("NWS · Official · United States")).toBeTruthy();
    expect(await screen.findByLabelText("Current temperature")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes the source picker on browser back", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI, SPRINGFIELD], HELSINKI.id),
    });

    await openSettings(app);
    await openPlaceInSettings(app, /^Helsinki\s+Finland/);
    expect(await screen.findByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Source" })).toBeTruthy();

    await act(async () => {
      window.history.back();
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Source" })).toBeNull();
  });

  it("closes the source picker back to the place page when opened from Change source", async () => {
    const newYorkWithFmi: Place = {
      id: "new-york",
      name: "New York",
      country: "US",
      coordinates: { lat: 40.7128, lon: -74.006 },
      timeZone: "America/New_York",
      source: "fmi",
      openMeteoId: "5128581",
    };
    const app = await renderApp({
      stored: storedPlacesState([newYorkWithFmi], newYorkWithFmi.id),
    });

    await app.user.click(await screen.findByRole("button", { name: "Change source" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Source" })).toBeTruthy();

    await act(async () => {
      window.history.back();
    });

    expect(screen.queryByRole("heading", { level: 2, name: "Source" })).toBeNull();
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("removes a place and deletes its cached forecast", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI, SPRINGFIELD], HELSINKI.id),
    });

    await vi.waitFor(async () => {
      const persisted = (await app.stored(QUERY_CACHE_KEY)) as PersistedClient | undefined;
      const keys = persisted?.clientState.queries.map((q) => JSON.stringify(q.queryKey)) ?? [];
      expect(keys).toContain(
        JSON.stringify(forecastKey(HELSINKI.source, HELSINKI.coordinates, HELSINKI.timeZone)),
      );
      expect(keys).toContain(
        JSON.stringify(forecastKey(SPRINGFIELD.source, SPRINGFIELD.coordinates, SPRINGFIELD.timeZone)),
      );
    });

    await openSettings(app);
    await openPlaceInSettings(app, /^Helsinki\s+Finland/);
    await app.user.click(await screen.findByRole("button", { name: "Remove place" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    const list = screen.getByRole("list", { name: "Places" });
    expect(list.textContent).not.toContain("Helsinki");
    expect(list.textContent).toContain("Springfield");

    const saved = (await app.storedPlaces()) as { places: Place[]; lastViewedPlaceId: string };
    expect(saved.places.map((p) => p.id)).toEqual([SPRINGFIELD.id]);
    expect(saved.lastViewedPlaceId).toBe(SPRINGFIELD.id);

    await vi.waitFor(async () => {
      const persisted = (await app.stored(QUERY_CACHE_KEY)) as PersistedClient | undefined;
      const keys = persisted?.clientState.queries.map((q) => JSON.stringify(q.queryKey)) ?? [];
      expect(keys).not.toContain(
        JSON.stringify(forecastKey(HELSINKI.source, HELSINKI.coordinates, HELSINKI.timeZone)),
      );
      expect(keys).toContain(
        JSON.stringify(forecastKey(SPRINGFIELD.source, SPRINGFIELD.coordinates, SPRINGFIELD.timeZone)),
      );
    });
  });

  it("keeps the cached forecast when another place uses the same forecast key", async () => {
    const currentLocationHelsinki: Place = {
      ...HELSINKI,
      id: "current-helsinki",
      isCurrentLocation: true,
      openMeteoId: undefined,
    };
    const app = await renderApp({
      stored: storedPlacesState([currentLocationHelsinki, HELSINKI], currentLocationHelsinki.id),
    });

    const sharedKey = JSON.stringify(forecastKey(HELSINKI.source, HELSINKI.coordinates, HELSINKI.timeZone));
    await vi.waitFor(async () => {
      const persisted = (await app.stored(QUERY_CACHE_KEY)) as PersistedClient | undefined;
      expect(persisted?.clientState.queries.some((q) => JSON.stringify(q.queryKey) === sharedKey)).toBe(true);
    });

    await openSettings(app);
    await openPlaceInSettings(app, /^Helsinki\s+Finland/);
    await app.user.click(await screen.findByRole("button", { name: "Remove place" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();

    const persisted = (await app.stored(QUERY_CACHE_KEY)) as PersistedClient | undefined;
    expect(persisted?.clientState.queries.some((q) => JSON.stringify(q.queryKey) === sharedKey)).toBe(true);

    app.setOffline(true);
    await app.remount();
    expect(await screen.findByLabelText("Current temperature")).toBeTruthy();
  });

  it("shows the first-run screen after removing the last place", async () => {
    const app = await renderApp({
      stored: storedPlacesState([HELSINKI], HELSINKI.id),
    });

    await screen.findByLabelText("Current temperature");
    await openSettings(app);
    await openPlaceInSettings(app, /^Helsinki\s+Finland/);
    await app.user.click(await screen.findByRole("button", { name: "Remove place" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Vindy Weather" })).toBeTruthy();
    const saved = (await app.storedPlaces()) as { places: Place[]; lastViewedPlaceId: string | null };
    expect(saved.places).toEqual([]);
    expect(saved.lastViewedPlaceId).toBeNull();
  });
});
