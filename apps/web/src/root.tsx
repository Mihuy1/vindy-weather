import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { StrictMode, type ReactElement } from "react";
import { createApi } from "./api.ts";
import { App } from "./App.tsx";
import { createCurrentLocation, deviceTimeZone } from "./currentLocation.ts";
import { AppContext, type AppServices } from "./AppContext.tsx";
import { applyUiLanguage, resolveUiLanguage } from "./i18n/index.ts";
import { createHistoryNavigation, type Navigation } from "./navigation.ts";
import { subscribeToPlaceUpgrades } from "./placeName.ts";
import {
  createQueryClient,
  createQueryPersister,
  FORECAST_CACHE_VERSION,
  FORECAST_GC_TIME_MS,
  isPersistedQuery,
} from "./query.ts";
import { maplibreRadarMap } from "./radar/maplibre.ts";
import type { RadarMapRenderer } from "./radar/renderer.ts";
import { loadPlacesStore, type PlacesStore } from "./store/places.ts";
import { createIdbStorage, type KeyValueStorage } from "./store/storage.ts";

export interface AppDeps {
  fetch: typeof globalThis.fetch;
  geolocation: Geolocation;
  now: () => Date;
  language?: () => readonly string[];
  timeZone?: () => string;
  apiBaseUrl?: string;
  storage?: KeyValueStorage;
  places?: PlacesStore;
  navigation?: Navigation;
  radarMap?: RadarMapRenderer;
}

function browserLanguages(): readonly string[] {
  const nav = globalThis.navigator;
  if (nav?.languages && nav.languages.length > 0) return nav.languages;
  return nav?.language ? [nav.language] : [];
}

export async function startApp({
  fetch,
  geolocation,
  now,
  language = browserLanguages,
  timeZone = deviceTimeZone,
  apiBaseUrl = "/",
  storage = createIdbStorage(),
  places: injectedPlaces,
  navigation = createHistoryNavigation(),
  radarMap = maplibreRadarMap,
}: AppDeps): Promise<ReactElement> {
  const places = injectedPlaces ?? (await loadPlacesStore(storage));
  const initialLanguage = places.getSnapshot().uiLanguage ?? resolveUiLanguage(language());
  await applyUiLanguage(initialLanguage);
  const api = createApi(fetch, apiBaseUrl);
  const queryClient = createQueryClient();
  subscribeToPlaceUpgrades(queryClient, places);
  const currentLocation = createCurrentLocation({ api, geolocation, places, queryClient, now, timeZone });
  const services: AppServices = { api, now, geolocation, places, language, timeZone, navigation, currentLocation, radarMap };
  const persistOptions = {
    persister: createQueryPersister(storage),
    maxAge: FORECAST_GC_TIME_MS,
    buster: FORECAST_CACHE_VERSION,
    dehydrateOptions: { shouldDehydrateQuery: isPersistedQuery },
  };
  return (
    <StrictMode>
      <AppContext value={services}>
        <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
          <App />
        </PersistQueryClientProvider>
      </AppContext>
    </StrictMode>
  );
}
