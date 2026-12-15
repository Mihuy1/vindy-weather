import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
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
  app.scrollIntoView(card);
  return mapIn(app, card);
}

function mapIn(app: AppHarness, element: HTMLElement) {
  return vi.waitFor(() => {
    const map = app.radarMapIn(element);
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
  it("sits below the daily forecast, starts its map once scrolled near, locked against pan and zoom, showing the latest FMI frame without playing", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = await openPlace(OULU);

    const card = await radarCard();
    const daily = screen.getByRole("region", { name: /days/ });
    expect(daily.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await within(card).findByRole("img", { name: "Rain radar map" });
    expect(app.radarMapIn(card)).toBeUndefined();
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

async function openFullscreen(app: AppHarness, card: HTMLElement) {
  await app.user.click(within(card).getByRole("button", { name: "Expand rain radar map" }));
  const dialog = await screen.findByRole("dialog", { name: "Rain radar" });
  return { dialog, map: await mapIn(app, dialog) };
}

describe("fullscreen radar map", () => {
  it("opens from Expand with pan and zoom, autoplays the radar loop and releases the compact card's map until closed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = await openPlace(UPPSALA, { timeZone: "America/New_York" });
    const card = await radarCard();
    const compact = await shownMap(app, card);
    await app.user.click(within(card).getByRole("button", { name: "Play radar loop" }));
    tick();

    const { dialog, map } = await openFullscreen(app, card);
    expect(compact.destroyed).toBe(true);
    expect(map.options).toMatchObject({ center: UPPSALA.coordinates, interactive: true });
    expect(map.shownFrameUrl()).toBe(map.frames[0]!.urlTemplate);
    expect(frameTime(dialog)).toBe("13:40");
    expect(within(dialog).getByRole("button", { name: "Pause radar loop" })).toBeTruthy();
    expect(within(dialog).getByText("Light")).toBeTruthy();
    expect(within(dialog).getByText("Heavy")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "LibreWXR" })).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "OpenStreetMap" })).toBeTruthy();

    tick(2);
    expect(map.shownFrameUrl()).toBe(map.frames[2]!.urlTemplate);
    expect(frameTime(dialog)).toBe("14:00");

    await app.user.click(within(dialog).getByRole("button", { name: "Close rain radar map" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await mapIn(app, card)).shownFrameUrl()).toBe(compact.shownFrameUrl());
  });

  it("selects a radar frame with the scrubber in the place's time zone, and re-centres the map", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = await openPlace(UPPSALA, { timeZone: "America/New_York" });
    const { dialog, map } = await openFullscreen(app, await radarCard());

    const scrubber = within(dialog).getByRole("slider", { name: "Radar image" });
    fireEvent.change(scrubber, { target: { value: "4" } });
    expect(map.shownFrameUrl()).toBe(map.frames[4]!.urlTemplate);
    expect(frameTime(dialog)).toBe("14:20");
    expect(scrubber.getAttribute("aria-valuetext")).toBe("14:20");
    tick(3);
    expect(map.shownFrameUrl()).toBe(map.frames[4]!.urlTemplate);
    expect(within(dialog).getByRole("button", { name: "Play radar loop" })).toBeTruthy();

    await app.user.click(within(dialog).getByRole("button", { name: "Re-centre map" }));
    expect(map.recenters).toBe(1);
  });

  it("opens by tapping the compact map, and Close, Escape and browser back each return to the place page", async () => {
    const app = await openPlace(OULU);
    const card = await radarCard();
    await shownMap(app, card);
    const before = window.history.state;

    await app.user.click(within(card).getByRole("img", { name: "Rain radar map" }));
    const tapped = await screen.findByRole("dialog", { name: "Rain radar" });
    const map = await mapIn(app, tapped);
    await app.user.click(within(tapped).getByRole("button", { name: "Close rain radar map" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(map.destroyed).toBe(true);
    expect(window.history.state).toEqual(before);

    const expand = within(card).getByRole("button", { name: "Expand rain radar map" });
    await openFullscreen(app, card);
    await app.user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(expand);
    expect(window.history.state).toEqual(before);

    await openFullscreen(app, card);
    await act(async () => window.history.back());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("heading", { level: 1, name: OULU.name })).toBeTruthy();
    expect(window.history.state).toEqual(before);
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

  it("shows Radar unavailable once the five-minute expiry passes without a refresh", async () => {
    const app = await openPlace(OULU);
    const card = await radarCard();
    await shownMap(app, card);

    app.setOffline(true);
    app.clock.advance(5 * MINUTE_MS);
    await bringToForeground();

    expect(await within(card).findByText("Radar unavailable · FMI")).toBeTruthy();
    expect(within(card).queryByRole("img")).toBeNull();
  });

  it("mounts only the active slide's radar map in the phone pager", async () => {
    const app = await renderApp({
      language: "en-GB",
      stored: { [PLACES_KEY]: { version: 1, places: [OULU, UPPSALA], lastViewedPlaceId: OULU.id } },
    });
    const ouluSlide = document.querySelector<HTMLElement>(`[data-place-id="${OULU.id}"]`)!;
    const uppsalaSlide = document.querySelector<HTMLElement>(`[data-place-id="${UPPSALA.id}"]`)!;
    const ouluMap = await shownMap(app, await within(ouluSlide).findByRole("region", { name: "Rain radar" }));
    expect(app.radarMapIn(uppsalaSlide)).toBeUndefined();

    await app.user.click(screen.getByRole("button", { name: UPPSALA.name }));
    await waitFor(() => expect(ouluMap.destroyed).toBe(true));
    await shownMap(app, await within(uppsalaSlide).findByRole("region", { name: "Rain radar" }));
  });
});
