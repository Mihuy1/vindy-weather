import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyUiLanguage } from "./i18n/index.ts";
import { CURRENT_VERSION, PLACES_KEY, type Place, type StoredPlaces } from "./store/places.ts";
import { FIXTURES, type Fixture } from "./test/fixtures.ts";
import { renderApp } from "./test/harness.tsx";

const LARGER = 1024;

const SAVED_PRAGUE_FI: Place = {
  id: "place-prague",
  name: "Praha",
  region: "Hlavní město Praha",
  country: "CZ",
  countryName: "Tšekki",
  coordinates: { lat: 50.088, lon: 14.4208 },
  timeZone: "Europe/Prague",
  source: "openmeteo",
  openMeteoId: "3067696",
};

function withSearchResultName(base: Fixture, name: string): Fixture {
  const parsed = JSON.parse(base.body) as {
    results: { name: string; country_code: string; country?: string; admin1?: string; timezone: string }[];
  };
  parsed.results = [
    {
      ...parsed.results[0]!,
      name,
      country_code: "SE",
      country: "Sweden",
      admin1: "Stockholm",
      timezone: "Europe/Stockholm",
    },
  ];
  return { meta: base.meta, body: JSON.stringify(parsed) };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("place names in the UI language", () => {
  it("sends lang=fi for search in a Finnish UI and shows the localised name", async () => {
    const app = await renderApp({
      language: "fi-FI",
      responses: {
        search: (url) =>
          withSearchResultName(
            FIXTURES.search.helsinki,
            url.searchParams.get("language") === "fi" ? "Tukholma" : "Stockholm",
          ),
      },
    });

    await app.user.type(screen.getByRole("searchbox", { name: "Hae paikkaa" }), "Stockholm");
    const results = await screen.findByRole("list", { name: "Löydetyt paikat" });
    expect(within(results).getByRole("button", { name: /^Tukholma\s*Stockholm, Ruotsi$/ })).toBeTruthy();

    expect(app.apiCallsTo("/api/search")).toEqual(["/api/search?q=Stockholm&lang=fi"]);
    expect(new URL(app.upstream.callsTo("search")[0]!).searchParams.get("language")).toBe("fi");
  });

  it("shows a saved place's Swedish name in the page title, tabs, sidebar and places list without overwriting the stored name", async () => {
    const app = await renderApp({
      language: "fi-FI",
      viewportWidth: LARGER,
      stored: {
        [PLACES_KEY]: {
          version: CURRENT_VERSION,
          places: [SAVED_PRAGUE_FI],
          lastViewedPlaceId: SAVED_PRAGUE_FI.id,
          unitSystem: null,
          windSpeedUnit: null,
          placeNavigation: "tabs",
          uiLanguage: null,
        },
      },
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Praha" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Praha/ })).toBeTruthy();

    await act(async () => {
      await applyUiLanguage("sv");
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Prag" })).toBeTruthy();
    expect(await screen.findByRole("tab", { name: /^Prag/ })).toBeTruthy();

    await app.user.click(screen.getByRole("button", { name: "Inställningar" }));
    const placesList = await screen.findByRole("list", { name: "Platser" });
    expect(within(placesList).getByText("Prag")).toBeTruthy();

    await app.user.click(screen.getByRole("radio", { name: "Sidofält" }));
    const sidebar = screen.getByRole("navigation", { name: "Platser" });
    expect(within(sidebar).getByText("Prag")).toBeTruthy();

    await act(async () => {
      await applyUiLanguage("fi");
    });
    expect(await within(sidebar).findByText("Praha")).toBeTruthy();
    expect(app.apiCallsTo("/api/place")).toEqual([
      "/api/place?id=3067696&lang=fi",
      "/api/place?id=3067696&lang=sv",
    ]);

    const stored = (await app.storedPlaces()) as StoredPlaces;
    expect(stored.places[0]!.name).toBe("Praha");
  });

  it("shows the saved name while the lookup is pending and when it fails", async () => {
    let resolveSwedish!: (fixture: Fixture) => void;
    const swedishResponse = new Promise<Fixture>((resolve) => {
      resolveSwedish = resolve;
    });

    const app = await renderApp({
      language: "fi-FI",
      stored: {
        [PLACES_KEY]: {
          version: CURRENT_VERSION,
          places: [SAVED_PRAGUE_FI],
          lastViewedPlaceId: SAVED_PRAGUE_FI.id,
          unitSystem: null,
          windSpeedUnit: null,
          placeNavigation: null,
          uiLanguage: null,
        },
      },
      responses: {
        place: (url) => (url.searchParams.get("language") === "sv" ? swedishResponse : FIXTURES.place.pragueFi),
      },
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Praha" })).toBeTruthy();

    await act(async () => {
      await applyUiLanguage("sv");
    });
    await waitFor(() => expect(app.apiCallsTo("/api/place")).toContain("/api/place?id=3067696&lang=sv"));
    expect(screen.getByRole("heading", { level: 1, name: "Praha" })).toBeTruthy();

    await act(async () => {
      resolveSwedish(FIXTURES.place.pragueSv);
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Prag" })).toBeTruthy();

    app.upstream.fail("place");
    await act(async () => {
      await applyUiLanguage("en");
    });
    await waitFor(() => expect(app.apiCallsTo("/api/place")).toContain("/api/place?id=3067696&lang=en"));
    expect(screen.getByRole("heading", { level: 1, name: "Praha" })).toBeTruthy();
  });

});
