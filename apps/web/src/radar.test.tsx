import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FRAME_INTERVAL_MS } from "./radar/loop.ts";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { pullDown, renderApp, type AppHarness, type RenderAppOptions } from "./test/harness.tsx";

const MINUTE_MS = 60_000;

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

const UPPSALA: Place = {
  id: "place-uppsala",
  name: "Uppsala",
  region: "Uppsala",
  country: "SE",
  countryName: "Sweden",
  coordinates: { lat: 59.8586, lon: 17.6389 },
  timeZone: "Europe/Stockholm",
  source: "smhi",
  openMeteoId: "2666199",
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function openPlace(place: Place, options: RenderAppOptions = {}) {
  const app = await renderApp({
    language: "en-GB",
    ...options,
    stored: { [PLACES_KEY]: { version: 1, places: [place], lastViewedPlaceId: place.id } },
  });
  await screen.findByRole("heading", { level: 1, name: place.name });
  return app;
}

function radarCard(name = "Rain radar") {
  return screen.findByRole("region", { name });
}

async function shownMap(app: AppHarness, card: HTMLElement) {
  await within(card).findByRole("img", { name: /radar map/i });
  return vi.waitFor(() => {
    const map = app.radarMapIn(card);
    if (!map || map.frames.length === 0) throw new Error("The radar map has no frames yet");
    return map;
  });
}

function frameTime(card: HTMLElement) {
  return card.querySelector("time")?.textContent;
}

function tick(times = 1) {
  act(() => vi.advanceTimersByTime(FRAME_INTERVAL_MS * times));
}

async function bringToForeground() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    window.dispatchEvent(new Event("focus"));
  });
}

describe("compact radar map", () => {
  it("sits below the daily forecast, locked against pan and zoom, showing the latest FMI frame without playing", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = await openPlace(OULU);

    const card = await radarCard();
    const daily = screen.getByRole("region", { name: /days/ });
    expect(daily.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const map = await shownMap(app, card);
    expect(map.options).toMatchObject({ center: OULU.coordinates, interactive: false });
    expect(map.shownFrameUrl()).toContain("time=2026-12-15T13:50:00.000Z");
    expect(frameTime(card)).toBe("15:50");

    tick(5);
    expect(map.shownFrameUrl()).toContain("time=2026-12-15T13:50:00.000Z");
    expect(within(card).getByRole("button", { name: "Play radar loop" })).toBeTruthy();
    expect(within(card).getByRole("link", { name: "FMI" })).toBeTruthy();
    expect(within(card).getByRole("link", { name: "OpenStreetMap" })).toBeTruthy();
  });

  it("plays the LibreWXR radar loop in order with each frame's time in the place's time zone, and pauses", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = await openPlace(UPPSALA, { timeZone: "America/New_York" });
    const card = await radarCard();
    const map = await shownMap(app, card);
    expect(frameTime(card)).toBe("14:40");
    expect(within(card).getByRole("link", { name: "LibreWXR" }).getAttribute("href")).toBe("https://librewxr.net/");

    await app.user.click(within(card).getByRole("button", { name: "Play radar loop" }));
    expect(frameTime(card)).toBe("13:40");
    expect(map.shownFrameUrl()).toBe(map.frames[0]!.urlTemplate);
    tick();
    expect(frameTime(card)).toBe("13:50");
    expect(map.shownFrameUrl()).toBe(map.frames[1]!.urlTemplate);

    await app.user.click(within(card).getByRole("button", { name: "Pause radar loop" }));
    tick(3);
    expect(frameTime(card)).toBe("13:50");
    expect(within(card).getByRole("button", { name: "Play radar loop" })).toBeTruthy();
  });

  it("shows Finnish radar text in a Finnish UI", async () => {
    await openPlace(OULU, { language: "fi-FI" });

    const card = await radarCard("Sadetutka");
    expect(within(card).getByRole("button", { name: "Toista tutka-animaatio" })).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Ilmatieteen laitos" })).toBeTruthy();
  });
});

describe("radar freshness", () => {
  it('says "Radar unavailable" naming FMI when FMI fails, without falling back to another radar source', async () => {
    const app = await openPlace(OULU, {
      responses: { fmiRadar: { meta: { url: "https://openwms.fmi.fi/", status: 503, headers: {} }, body: "" } },
    });

    const card = await radarCard();
    expect(await within(card).findByText("Radar unavailable · FMI")).toBeTruthy();
    expect(within(card).queryByRole("img")).toBeNull();
    expect(app.upstream.callsTo("librewxr")).toHaveLength(0);
  });

  it("is unavailable offline after a restart instead of showing the last radar", async () => {
    const app = await openPlace(OULU);
    await shownMap(app, await radarCard());

    app.setOffline(true);
    await app.remount();

    const card = await radarCard();
    expect(await within(card).findByText("Radar unavailable · FMI")).toBeTruthy();
    expect(within(card).queryByRole("img")).toBeNull();
  });

  it("refreshes after five minutes when the app comes back to the foreground, and on pull-to-refresh", async () => {
    const app = await openPlace(OULU);
    await shownMap(app, await radarCard());
    expect(app.upstream.callsTo("fmiRadar")).toHaveLength(1);

    app.clock.advance(4 * MINUTE_MS);
    await bringToForeground();
    expect(app.apiCallsTo("/api/radar")).toHaveLength(1);

    app.clock.advance(MINUTE_MS);
    await bringToForeground();
    await waitFor(() => expect(app.upstream.callsTo("fmiRadar")).toHaveLength(2));

    pullDown(screen.getByRole("article", { name: "Oulu" }));
    await waitFor(() => expect(app.apiCallsTo("/api/radar")).toHaveLength(3));
  });
});
