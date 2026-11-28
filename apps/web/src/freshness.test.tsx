import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOCK_TICK_MS } from "./clock.ts";
import { PULL_THRESHOLD_PX } from "./pullToRefresh.ts";
import { QUERY_CACHE_KEY } from "./query.ts";
import { PLACES_KEY } from "./store/places.ts";
import { createIdbStorage } from "./store/storage.ts";
import { pullDown, renderApp, type AppHarness } from "./test/harness.tsx";

const MINUTE_MS = 60_000;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function addHelsinki(app: AppHarness) {
  await app.user.type(screen.getByRole("searchbox", { name: "Search for a place" }), "Helsinki");
  const results = await screen.findByRole("list", { name: "Places found" });
  await app.user.click(within(results).getByRole("button", { name: /^Helsinki\s*Uusimaa/ }));
  await screen.findByRole("heading", { level: 1, name: "Helsinki" });
}

async function temperature() {
  return (await screen.findByLabelText("Current temperature")).textContent;
}

async function bringToForeground() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    window.dispatchEvent(new Event("focus"));
  });
}

describe("refreshing a forecast", () => {
  it("refetches on focus or when the page is shown only after the cached forecast's expiry", async () => {
    const app = await renderApp();
    await addHelsinki(app);
    await temperature();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);

    app.clock.advance(59 * MINUTE_MS);
    await bringToForeground();
    await app.remount();
    await screen.findByText("Updated 59 minutes ago");
    await bringToForeground();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);
    expect(app.upstream.callsTo("fmi")).toHaveLength(1);

    app.clock.advance(2 * MINUTE_MS);
    await bringToForeground();

    expect(await screen.findByText("Updated just now")).toBeTruthy();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(2);
    expect(app.upstream.callsTo("fmi")).toHaveLength(2);
  });

  it("refetches when the page is shown after the expiry", async () => {
    const app = await renderApp();
    await addHelsinki(app);
    await temperature();

    app.clock.advance(61 * MINUTE_MS);
    await app.remount();

    expect(await screen.findByText("Updated just now")).toBeTruthy();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(2);
  });

  it.each([
    ["an older version", "0"],
    ["no version", ""],
  ])("discards a cached forecast with %s and fetches a fresh forecast before expiry", async (_case, buster) => {
    const app = await renderApp();
    await addHelsinki(app);
    await temperature();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);

    const persisted = (await app.stored(QUERY_CACHE_KEY)) as PersistedClient;
    await createIdbStorage().set(QUERY_CACHE_KEY, { ...persisted, buster });

    app.clock.advance(10 * MINUTE_MS);
    await app.remount();

    expect(await temperature()).toBeTruthy();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(2);
  });

  it('keeps "updated X ago" current while the app stays open', async () => {
    const app = await renderApp();
    await addHelsinki(app);
    await temperature();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await app.remount();
    await screen.findByText("Updated just now");

    app.clock.advance(5 * MINUTE_MS);
    act(() => vi.advanceTimersByTime(CLOCK_TICK_MS));
    expect(screen.getByText("Updated 5 minutes ago")).toBeTruthy();

    app.clock.advance(7 * MINUTE_MS);
    act(() => vi.advanceTimersByTime(CLOCK_TICK_MS));
    expect(screen.getByText("Updated 12 minutes ago")).toBeTruthy();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);
  });

  it("refreshes before the expiry when the page is pulled down from the top", async () => {
    const app = await renderApp();
    await addHelsinki(app);
    await temperature();
    app.clock.advance(10 * MINUTE_MS);
    await bringToForeground();
    expect(screen.getByText("Updated 10 minutes ago")).toBeTruthy();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);
    const page = screen.getByRole("article", { name: "Helsinki" });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    pullDown(page, PULL_THRESHOLD_PX / 2);
    await act(() => vi.runOnlyPendingTimersAsync());
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);

    pullDown(page);
    await act(() => vi.runOnlyPendingTimersAsync());
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(2);
    vi.useRealTimers();
    expect(await temperature()).toBeTruthy();
  });

  it("keeps the old forecast and says why when a refresh fails", async () => {
    const app = await renderApp();
    await addHelsinki(app);
    const shown = await temperature();

    app.clock.advance(2 * 60 * MINUTE_MS);
    app.upstream.fail("fmi", 1);
    await bringToForeground();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't refresh: FMI isn't responding. ");
    expect(await temperature()).toBe(shown);
    expect(screen.getByText("Updated 2 hours ago")).toBeTruthy();

    pullDown(screen.getByRole("article", { name: "Helsinki" }));

    expect(await screen.findByText("Updated just now")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(app.upstream.callsTo("fmi")).toHaveLength(3);
  });
});

describe("a forecast that can't be loaded", () => {
  it("shows the error with a retry when the first fetch fails", async () => {
    const app = await renderApp();
    app.upstream.fail("fmi", 1);
    await addHelsinki(app);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't load the forecast: FMI isn't responding.");
    expect(screen.queryByLabelText("Current temperature")).toBeNull();
    expect(within(alert).getByRole("button", { name: "Change source" })).toBeTruthy();

    await app.user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await temperature()).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(2);
  });

  it("offers to change the source when the first fetch fails", async () => {
    const app = await renderApp();
    app.upstream.fail("fmi");
    await addHelsinki(app);

    await app.user.click(await screen.findByRole("button", { name: "Change source" }));

    expect(screen.getByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Source" })).toBeTruthy();
  });

  it("explains when the place source doesn't cover the place", async () => {
    const newYork = {
      id: "new-york",
      name: "New York",
      country: "US",
      coordinates: { lat: 40.7128, lon: -74.006 },
      timeZone: "America/New_York",
      source: "fmi",
      openMeteoId: "5128581",
    };
    const app = await renderApp({
      stored: { [PLACES_KEY]: { version: 1, places: [newYork], lastViewedPlaceId: newYork.id } },
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("FMI doesn't cover this place. Choose another source for it.");
    expect(within(alert).queryByRole("button", { name: "Try again" })).toBeNull();
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);

    await app.user.click(within(alert).getByRole("button", { name: "Change source" }));

    expect(screen.getByRole("heading", { level: 1, name: "New York" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Source" })).toBeTruthy();
  });
});

describe("offline", () => {
  it("shows the cached forecast after a remount, with how old it is", async () => {
    const app = await renderApp();
    await addHelsinki(app);
    const shown = await temperature();

    app.setOffline(true);
    app.clock.advance(2 * 60 * MINUTE_MS);
    await app.remount();

    expect(await screen.findByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
    expect(await temperature()).toBe(shown);
    expect(screen.getByText("Updated 2 hours ago")).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't refresh the forecast.");
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(2);
    expect(app.upstream.callsTo("fmi")).toHaveLength(1);
  });
});
