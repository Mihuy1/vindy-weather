import { createContext, useContext, useSyncExternalStore } from "react";
import type { Api } from "./api.ts";
import type { Navigation, Screen } from "./navigation.ts";
import type { PlacesState, PlacesStore } from "./store/places.ts";

export interface AppServices {
  api: Api;
  now: () => Date;
  geolocation: Geolocation;
  places: PlacesStore;
  navigation: Navigation;
}

export const AppContext = createContext<AppServices | null>(null);

export function useServices(): AppServices {
  const services = useContext(AppContext);
  if (!services) throw new Error("useServices must be used inside the app root");
  return services;
}

export function usePlaces(): PlacesState {
  const { places } = useServices();
  return useSyncExternalStore(places.subscribe, places.getSnapshot);
}

export function useScreen(): Screen {
  const { navigation } = useServices();
  return useSyncExternalStore(navigation.subscribe, navigation.getSnapshot);
}
