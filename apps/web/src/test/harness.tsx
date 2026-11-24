import { act, render, type RenderResult } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { createApp } from "@vindy/api";
import type { Coordinates } from "@vindy/core";
import { startApp } from "../root.tsx";
import { PLACES_KEY } from "../store/places.ts";
import { createIdbStorage, type KeyValueStorage } from "../store/storage.ts";
import { createFakeUpstream, type FakeUpstream } from "./upstream.ts";

export const DEFAULT_NOW = new Date("2026-11-24T08:00:00Z");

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

export interface RenderAppOptions {
  now?: Date | string;
  language?: string;
  geolocation?: GeolocationSetting;
  offline?: boolean;
  stored?: Record<string, unknown>;
}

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
  remount(): Promise<void>;
  unmount(): void;
}

const restorers: (() => void)[] = [];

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

export async function renderApp(options: RenderAppOptions = {}): Promise<AppHarness> {
  const clock = createClock(options.now);
  const upstream = createFakeUpstream();
  const backend = createApp({ config: { contact: "test@example.com" }, fetch: upstream.fetch, now: clock.now });
  const geolocation = createFakeGeolocation(options.geolocation, clock);
  const storage = createTrackedStorage();
  const apiCalls: string[] = [];
  let offline = options.offline ?? false;

  if (options.language) stubLanguage(options.language);
  for (const [key, value] of Object.entries(options.stored ?? {})) await storage.set(key, value);

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(new URL(input instanceof Request ? input.url : String(input), "http://vindy.test"), init);
    const url = new URL(request.url);
    apiCalls.push(url.pathname + url.search);
    if (offline) throw new TypeError("Failed to fetch");
    return backend.request(url.pathname + url.search, { method: request.method, headers: request.headers });
  };

  async function mount(): Promise<RenderResult> {
    const element = await startApp({ fetch, geolocation, now: clock.now, storage });
    let result: RenderResult | undefined;
    await act(async () => {
      result = render(element);
    });
    return result!;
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
      await storage.flush();
      return storage.get(key);
    },
    storedPlaces: async () => {
      await storage.flush();
      return storage.get(PLACES_KEY);
    },
    flushStorage: () => storage.flush(),
    async remount() {
      await storage.flush();
      current.unmount();
      current = await mount();
    },
    unmount() {
      current.unmount();
    },
  };
}
