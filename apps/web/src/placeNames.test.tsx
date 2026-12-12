import { act, screen, within } from "@testing-library/react";
import type { Coordinates } from "@vindy/core";
import { describe, expect, it } from "vitest";
import { applyUiLanguage } from "./i18n/index.ts";
import { CURRENT_VERSION, PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, type Fixture } from "./test/fixtures.ts";
import { renderApp } from "./test/harness.tsx";

const MINUTE_MS = 60_000;
const HELSINKI_COORDS: Coordinates = { lat: 60.1699, lon: 24.9384 };
const UTSJOKI_COORDS: Coordinates = { lat: 69.9076, lon: 27.0252 };

const SAVED_STOCKHOLM: Place = {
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

function withNominatimName(base: Fixture, name: string): Fixture {
  const parsed = JSON.parse(base.body) as {
    name: string;
    address: { city?: string; town?: string; village?: string; municipality?: string };
  };
  parsed.name = name;
  if (parsed.address.city !== undefined) parsed.address.city = name;
  else if (parsed.address.town !== undefined) parsed.address.town = name;
  else if (parsed.address.village !== undefined) parsed.address.village = name;
  else if (parsed.address.municipality !== undefined) parsed.address.municipality = name;
  return { meta: base.meta, body: JSON.stringify(parsed) };
}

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

  it("names a new current location from a lang=sv lookup in a Swedish UI", async () => {
    const app = await renderApp({
      language: "sv-SE",
      geolocation: { coordinates: HELSINKI_COORDS },
      responses: {
        nominatim: (url) =>
          url.searchParams.get("accept-language") === "sv,en"
            ? withNominatimName(FIXTURES.nominatim.helsinki, "Helsingfors")
            : FIXTURES.nominatim.helsinki,
      },
    });

    await app.user.click(screen.getByRole("button", { name: "Använd min position" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Helsingfors" })).toBeTruthy();

    expect(app.apiCallsTo("/api/reverse")).toEqual(["/api/reverse?lat=60.17&lon=24.94&lang=sv"]);
    expect(new URL(app.upstream.callsTo("nominatim")[0]!).searchParams.get("accept-language")).toBe("sv,en");
  });

  it("keeps a saved place's name after the UI language changes while search fetches again in the new language", async () => {
    const app = await renderApp({
      language: "en-US",
      stored: {
        [PLACES_KEY]: {
          version: CURRENT_VERSION,
          places: [SAVED_STOCKHOLM],
          lastViewedPlaceId: SAVED_STOCKHOLM.id,
          unitSystem: null,
          windSpeedUnit: null,
          placeNavigation: null,
        },
      },
      responses: {
        search: (url) =>
          withSearchResultName(
            FIXTURES.search.helsinki,
            url.searchParams.get("language") === "fi" ? "Tukholma" : "Stockholm",
          ),
      },
    });

    await screen.findByRole("heading", { level: 1, name: "Stockholm" });
    await app.user.click(screen.getByRole("button", { name: "Settings" }));
    await screen.findByRole("heading", { level: 1, name: "Settings" });

    await app.user.type(screen.getByRole("searchbox", { name: "Search for a place" }), "Stockholm");
    const englishResults = await screen.findByRole("list", { name: "Places found" });
    expect(within(englishResults).getByRole("button", { name: /^Stockholm\s*Stockholm, Sweden$/ })).toBeTruthy();

    await act(async () => {
      await applyUiLanguage("fi");
    });

    const finnishResults = await screen.findByRole("list", { name: "Löydetyt paikat" });
    expect(await within(finnishResults).findByRole("button", { name: /^Tukholma\s*Stockholm, Ruotsi$/ })).toBeTruthy();
    expect(app.apiCallsTo("/api/search")).toEqual([
      "/api/search?q=Stockholm&lang=en",
      "/api/search?q=Stockholm&lang=fi",
    ]);

    const placesList = screen.getByRole("list", { name: "Paikat" });
    expect(within(placesList).getByText("Stockholm")).toBeTruthy();
    expect(within(placesList).queryByText("Tukholma")).toBeNull();
  });

  it("keeps the current location's name after a UI language change until it moves", async () => {
    const app = await renderApp({
      language: "en-US",
      geolocation: { coordinates: HELSINKI_COORDS },
      responses: {
        nominatim: (url) => {
          const lat = Number(url.searchParams.get("lat"));
          const acceptLang = url.searchParams.get("accept-language");
          if (lat === 60.17) {
            return acceptLang === "sv,en"
              ? withNominatimName(FIXTURES.nominatim.helsinki, "Helsingfors")
              : FIXTURES.nominatim.helsinki;
          }
          return acceptLang === "sv,en"
            ? withNominatimName(FIXTURES.nominatim.utsjoki, "Utsjoki (sv)")
            : FIXTURES.nominatim.utsjoki;
        },
      },
    });

    await app.user.click(screen.getByRole("button", { name: "Use my location" }));
    await screen.findByRole("heading", { level: 1, name: "Helsinki" });
    await screen.findByLabelText("Current temperature");

    await act(async () => {
      await applyUiLanguage("sv");
    });

    expect(screen.getByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
    expect(app.apiCallsTo("/api/reverse")).toEqual(["/api/reverse?lat=60.17&lon=24.94&lang=en"]);

    app.geolocation.setting = { coordinates: UTSJOKI_COORDS };
    app.clock.advance(61 * MINUTE_MS);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      window.dispatchEvent(new Event("focus"));
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Utsjoki (sv)" })).toBeTruthy();
    expect(app.apiCallsTo("/api/reverse")).toEqual([
      "/api/reverse?lat=60.17&lon=24.94&lang=en",
      "/api/reverse?lat=69.91&lon=27.03&lang=sv",
    ]);
  });
});
