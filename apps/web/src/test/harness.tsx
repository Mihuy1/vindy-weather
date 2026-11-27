import { act, fireEvent, render, type RenderResult } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { createApp } from "@vindy/api";
import type { Coordinates } from "@vindy/core";
import { PULL_THRESHOLD_PX } from "../pullToRefresh.ts";
import { startApp } from "../root.tsx";
import { loadPlacesStore, PLACES_KEY, type PlacesStore } from "../store/places.ts";
import { createIdbStorage, type KeyValueStorage } from "../store/storage.ts";
import { createFakeUpstream, type FakeUpstream, type UpstreamResponses } from "./upstream.ts";

export const DEFAULT_NOW = new Date("2026-11-24T08:00:00Z");
export const PHONE_VIEWPORT = { width: 390, height: 844 };

export interface TestClock {
  now(): Date;
  set(time: Date | string): void;
  advance(ms: number): void;
}

export function createClock(start: Date | string = DEFAULT_NOW): TestClock {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    set(time) {
      current = new Date(time).getTime();
    },
    advance(ms) {
      current += ms;
    },
  };
}

export type GeolocationSetting = { coordinates: Coordinates } | "denied" | "unavailable";

export interface FakeGeolocation extends Geolocation {
  setting: GeolocationSetting;
  requests: number;
}

function positionError(code: 1 | 2): GeolocationPositionError {
  return {
    code,
    message: code === 1 ? "User denied Geolocation" : "Position unavailable",
    PERMISSION_DENIED: 1,
    POSITION_UNAVAILABLE: 2,
    TIMEOUT: 3,
  } as GeolocationPositionError;
}

export function createFakeGeolocation(setting: GeolocationSetting = "denied", clock?: TestClock): FakeGeolocation {
  const geolocation: FakeGeolocation = {
    setting,
    requests: 0,
    getCurrentPosition(success, error) {
      geolocation.requests += 1;
      const current = geolocation.setting;
      queueMicrotask(() => {
        if (current === "denied") return error?.(positionError(1));
        if (current === "unavailable") return error?.(positionError(2));
        const { lat, lon } = current.coordinates;
        const coords = {
          latitude: lat,
          longitude: lon,
          accuracy: 20,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        };
        success({
          coords: { ...coords, toJSON: () => coords },
          timestamp: (clock?.now() ?? new Date()).getTime(),
          toJSON: () => ({ coords }),
        });
      });
    },
    watchPosition(success, error) {
      geolocation.getCurrentPosition(success, error);
      return 0;
    },
    clearWatch() {},
  };
  return geolocation;
}

export interface TrackedStorage extends KeyValueStorage {
  flush(): Promise<void>;
}

export function createTrackedStorage(): TrackedStorage {
  const idb = createIdbStorage();
  const pending = new Set<Promise<unknown>>();
  function track<T>(promise: Promise<T>): Promise<T> {
    pending.add(promise);
    const done = () => pending.delete(promise);
    promise.then(done, done);
    return promise;
  }
  return {
    get: (key) => track(idb.get(key)),
    set: (key, value) => track(idb.set(key, value)),
    del: (key) => track(idb.del(key)),
    async flush() {
      while (pending.size > 0) await Promise.allSettled([...pending]);
    },
  };
}

export function pullDown(page: HTMLElement, distance = PULL_THRESHOLD_PX + 10) {
  fireEvent.touchStart(page, { touches: [{ clientX: 50, clientY: 100 }] });
  fireEvent.touchMove(page, { touches: [{ clientX: 50, clientY: 110 }] });
  fireEvent.touchMove(page, { touches: [{ clientX: 50, clientY: 110 + distance }] });
  fireEvent.touchEnd(page);
}

export interface RenderAppOptions {
  now?: Date | string;
  language?: string;
  geolocation?: GeolocationSetting;
  offline?: boolean;
  stored?: Record<string, unknown>;
  responses?: UpstreamResponses;
  timeZone?: string;
  nominatimUrl?: string | null;
  viewportWidth?: number;
  platform?: NavigatorPlatform;
}

export interface NavigatorPlatform {
  platform: string;
  userAgentData?: { platform: string };
}

export const LINUX_FIREFOX: NavigatorPlatform = { platform: "Linux x86_64" };

export interface AppHarness {
  user: UserEvent;
  clock: TestClock;
  upstream: FakeUpstream;
  geolocation: FakeGeolocation;
  apiCalls: string[];
  apiCallsTo(pathname: string): string[];
  backend: ReturnType<typeof createApp>;
  setOffline(offline: boolean): void;
  stored(key: string): Promise<unknown>;
  storedPlaces(): Promise<unknown>;
  flushStorage(): Promise<void>;
  swipeTo(placeIdOrIndex: string | number): void;
  resizeTo(width: number): void;
  lastScrolledIntoView(): Element | undefined;
  remount(): Promise<void>;
  unmount(): void;
}

interface FakeObserverRecord {
  callback: IntersectionObserverCallback;
  targets: Set<Element>;
}

function stubIntersectionObserver() {
  const Original = globalThis.IntersectionObserver;
  const observers = new Set<FakeObserverRecord>();

  class FakeIntersectionObserver implements IntersectionObserver {
    readonly root: Element | Document | null;
    readonly rootMargin: string;
    readonly scrollMargin: string = "0px";
    readonly thresholds: ReadonlyArray<number>;
    readonly #record: FakeObserverRecord;

    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
      this.root = options.root ?? null;
      this.rootMargin = options.rootMargin ?? "0px";
      const t = options.threshold ?? 0;
      this.thresholds = Array.isArray(t) ? t : [t];
      this.#record = { callback, targets: new Set() };
      observers.add(this.#record);
    }

    observe(target: Element) {
      this.#record.targets.add(target);
    }

    unobserve(target: Element) {
      this.#record.targets.delete(target);
    }

    disconnect() {
      this.#record.targets.clear();
      observers.delete(this.#record);
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  Object.defineProperty(globalThis, "IntersectionObserver", {
    configurable: true,
    writable: true,
    value: FakeIntersectionObserver,
  });

  restorers.push(() => {
    Object.defineProperty(globalThis, "IntersectionObserver", {
      configurable: true,
      writable: true,
      value: Original,
    });
  });

  return {
    swipeTo(placeIdOrIndex: string | number) {
      act(() => {
        for (const record of observers) {
          const targets = [...record.targets];
          const target =
            typeof placeIdOrIndex === "number"
              ? targets[placeIdOrIndex]
              : targets.find((el) => (el as HTMLElement).dataset.placeId === placeIdOrIndex);
          if (!target) continue;
          const entries = targets.map(
            (el) =>
              ({
                target: el,
                isIntersecting: el === target,
                intersectionRatio: el === target ? 1 : 0,
              }) as IntersectionObserverEntry,
          );
          record.callback(entries, {} as IntersectionObserver);
        }
      });
    },
  };
}

const restorers: (() => void)[] = [];

interface HappyDomWindow {
  happyDOM?: { setViewport(viewport: { width?: number; height?: number }): void };
}

function setViewport(viewport: { width?: number; height?: number }) {
  const happyDOM = (window as unknown as HappyDomWindow).happyDOM;
  if (!happyDOM) throw new Error("The web app tests need happy-dom to set the window size");
  happyDOM.setViewport(viewport);
}

interface TrackedMediaQuery {
  real: MediaQueryList;
  matches: boolean;
  listeners: Set<EventListenerOrEventListenerObject>;
  onchange: ((this: MediaQueryList, event: MediaQueryListEvent) => unknown) | null;
  wrapper: MediaQueryList;
}

function stubViewport(width: number) {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const originalMatchMedia = window.matchMedia;
  const tracked = new Set<TrackedMediaQuery>();

  function syncTrack(entry: TrackedMediaQuery) {
    if (entry.listeners.size > 0 || entry.onchange !== null) {
      if (!tracked.has(entry)) entry.matches = entry.real.matches;
      tracked.add(entry);
    } else {
      tracked.delete(entry);
    }
  }

  function onResize() {
    for (const entry of [...tracked]) {
      const next = entry.real.matches;
      if (next === entry.matches) continue;
      entry.matches = next;
      const event =
        typeof MediaQueryListEvent === "function"
          ? new MediaQueryListEvent("change", { matches: next, media: entry.real.media })
          : (Object.assign(new Event("change"), { matches: next, media: entry.real.media }) as MediaQueryListEvent);
      entry.onchange?.call(entry.wrapper, event);
      for (const listener of [...entry.listeners]) {
        if (typeof listener === "function") listener.call(entry.wrapper, event);
        else listener.handleEvent(event);
      }
    }
  }

  function matchMedia(query: string): MediaQueryList {
    const real = originalMatchMedia.call(window, query);
    const entry: TrackedMediaQuery = {
      real,
      matches: real.matches,
      listeners: new Set(),
      onchange: null,
      wrapper: null as unknown as MediaQueryList,
    };
    const wrapper = {
      get matches() {
        return real.matches;
      },
      get media() {
        return real.media;
      },
      get onchange() {
        return entry.onchange;
      },
      set onchange(handler: ((this: MediaQueryList, event: MediaQueryListEvent) => unknown) | null) {
        entry.onchange = handler;
        syncTrack(entry);
      },
      addEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
        if (type === "change" && listener) {
          entry.listeners.add(listener);
          syncTrack(entry);
        }
      },
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
        if (type === "change" && listener) {
          entry.listeners.delete(listener);
          syncTrack(entry);
        }
      },
      addListener(listener: ((this: MediaQueryList, event: MediaQueryListEvent) => unknown) | null) {
        if (listener) {
          entry.listeners.add(listener as unknown as EventListener);
          syncTrack(entry);
        }
      },
      removeListener(listener: ((this: MediaQueryList, event: MediaQueryListEvent) => unknown) | null) {
        if (listener) {
          entry.listeners.delete(listener as unknown as EventListener);
          syncTrack(entry);
        }
      },
      dispatchEvent(event: Event) {
        return real.dispatchEvent(event);
      },
    } as MediaQueryList;
    entry.wrapper = wrapper;
    return wrapper;
  }

  setViewport({ width, height: PHONE_VIEWPORT.height });
  window.addEventListener("resize", onResize);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: matchMedia,
  });
  restorers.push(() => {
    window.removeEventListener("resize", onResize);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    setViewport(originalViewport);
  });
  return {
    resizeTo(nextWidth: number) {
      act(() => setViewport({ width: nextWidth }));
    },
  };
}

function stubScrollIntoView() {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  let last: Element | undefined;
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value(this: Element) {
      last = this;
    },
  });
  restorers.push(() => {
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
  });
  return { lastScrolledIntoView: () => last };
}

export function resetHarness() {
  while (restorers.length > 0) restorers.pop()!();
}

function stubLanguage(language: string) {
  const navigator = globalThis.navigator;
  Object.defineProperty(navigator, "language", { configurable: true, get: () => language });
  Object.defineProperty(navigator, "languages", { configurable: true, get: () => [language] });
  restorers.push(() => {
    Reflect.deleteProperty(navigator, "language");
    Reflect.deleteProperty(navigator, "languages");
  });
}

function stubPlatform({ platform, userAgentData }: NavigatorPlatform) {
  const navigator = globalThis.navigator;
  Object.defineProperty(navigator, "platform", { configurable: true, get: () => platform });
  Object.defineProperty(navigator, "userAgentData", { configurable: true, get: () => userAgentData });
  restorers.push(() => {
    Reflect.deleteProperty(navigator, "platform");
    Reflect.deleteProperty(navigator, "userAgentData");
  });
}

export async function renderApp(options: RenderAppOptions = {}): Promise<AppHarness> {
  const clock = createClock(options.now);
  const upstream = createFakeUpstream(options.responses);
  const config = {
    contact: "test@example.com",
    ...(options.nominatimUrl !== undefined && { nominatimUrl: options.nominatimUrl }),
  };
  const backend = createApp({ config, fetch: upstream.fetch, now: clock.now });
  const timeZone = options.timeZone ?? "Europe/Helsinki";
  const geolocation = createFakeGeolocation(options.geolocation, clock);
  const storage = createTrackedStorage();
  const apiCalls: string[] = [];
  let offline = options.offline ?? false;

  stubLanguage(options.language ?? "en");
  stubPlatform(options.platform ?? LINUX_FIREFOX);
  const observerStub = stubIntersectionObserver();
  const viewport = stubViewport(options.viewportWidth ?? PHONE_VIEWPORT.width);
  const scrolling = stubScrollIntoView();
  window.history.replaceState(null, "");
  restorers.push(() => {
    window.history.replaceState(null, "");
  });
  for (const [key, value] of Object.entries(options.stored ?? {})) await storage.set(key, value);

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(new URL(input instanceof Request ? input.url : String(input), "http://vindy.test"), init);
    const url = new URL(request.url);
    apiCalls.push(url.pathname + url.search);
    if (offline) throw new TypeError("Failed to fetch");
    return backend.request(url.pathname + url.search, { method: request.method, headers: request.headers });
  };

  let placesStore!: PlacesStore;

  async function mount(): Promise<RenderResult> {
    placesStore = await loadPlacesStore(storage);
    const element = await startApp({
      fetch,
      geolocation,
      now: clock.now,
      storage,
      places: placesStore,
      timeZone: () => timeZone,
    });
    let result: RenderResult | undefined;
    await act(async () => {
      result = render(element);
    });
    return result!;
  }

  async function flushAll(): Promise<void> {
    let saved: Promise<void>;
    do {
      saved = placesStore.whenSaved();
      await saved;
      await storage.flush();
    } while (placesStore.whenSaved() !== saved);
  }

  let current = await mount();

  return {
    user: userEvent.setup(),
    clock,
    upstream,
    geolocation,
    apiCalls,
    apiCallsTo: (pathname) => apiCalls.filter((call) => new URL(call, "http://vindy.test").pathname === pathname),
    backend,
    setOffline(value) {
      offline = value;
    },
    stored: async (key) => {
      await flushAll();
      return storage.get(key);
    },
    storedPlaces: async () => {
      await flushAll();
      return storage.get(PLACES_KEY);
    },
    flushStorage: flushAll,
    swipeTo: observerStub.swipeTo,
    resizeTo: viewport.resizeTo,
    lastScrolledIntoView: scrolling.lastScrolledIntoView,
    async remount() {
      await flushAll();
      current.unmount();
      window.history.replaceState(null, "");
      current = await mount();
    },
    unmount() {
      current.unmount();
    },
  };
}
