import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { StrictMode, type ReactElement } from "react";
import { createApi } from "./api.ts";
import { App } from "./App.tsx";
import { AppContext, type AppServices } from "./AppContext.tsx";
import "./i18n/index.ts";
import { createHistoryNavigation, type Navigation } from "./navigation.ts";
import { createQueryClient, createQueryPersister, FORECAST_GC_TIME_MS, isPersistedQuery } from "./query.ts";
import { loadPlacesStore } from "./store/places.ts";
import { createIdbStorage, type KeyValueStorage } from "./store/storage.ts";

export interface AppDeps {
  fetch: typeof globalThis.fetch;
  geolocation: Geolocation;
  now: () => Date;
  language?: () => string;
  timeZone?: () => string;
  apiBaseUrl?: string;
  storage?: KeyValueStorage;
  navigation?: Navigation;
}

export async function startApp({
  fetch,
  geolocation,
  now,
  language = () => globalThis.navigator?.language ?? "",
  timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  apiBaseUrl = "/",
  storage = createIdbStorage(),
  navigation = createHistoryNavigation(),
}: AppDeps): Promise<ReactElement> {
  const places = await loadPlacesStore(storage);
  const services: AppServices = {
    api: createApi(fetch, apiBaseUrl),
    now,
    geolocation,
    places,
    language,
    timeZone,
    navigation,
  };
  const queryClient = createQueryClient();
  const persistOptions = {
    persister: createQueryPersister(storage),
    maxAge: FORECAST_GC_TIME_MS,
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
