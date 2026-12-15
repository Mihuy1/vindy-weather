import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { Api } from "./api.ts";
import type { CurrentLocation, CurrentLocationStatus } from "./currentLocation.ts";
import { createFormatter, formattingLocale, resolveUnits, type Formatter } from "./format.ts";
import { currentUiLanguage, type UiLanguage } from "./i18n/index.ts";
import type { Navigation, Screen } from "./navigation.ts";
import type { RadarMapRenderer } from "./radar/renderer.ts";
import type { PlacesState, PlacesStore } from "./store/places.ts";

export interface AppServices {
  api: Api;
  now: () => Date;
  geolocation: Geolocation;
  places: PlacesStore;
  language: () => readonly string[];
  timeZone: () => string;
  navigation: Navigation;
  currentLocation: CurrentLocation;
  radarMap: RadarMapRenderer;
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

export function useCurrentLocationStatus(): CurrentLocationStatus {
  const { currentLocation } = useServices();
  return useSyncExternalStore(currentLocation.subscribe, currentLocation.getSnapshot);
}

export function useFormatter(): Formatter {
  const { t, i18n } = useTranslation();
  const { language } = useServices();
  const { unitSystem, windSpeedUnit } = usePlaces();
  const browserLanguage = language()[0];
  const resolved = resolveUnits({ unitSystem, windSpeedUnit }, browserLanguage);
  const locale = formattingLocale(currentUiLanguage(i18n), browserLanguage);

  return useMemo(
    () =>
      createFormatter({
        locale,
        unitSystem: resolved.unitSystem,
        windSpeedUnit: resolved.windSpeedUnit,
        pressureLabels: {
          hpa: t("units.hpa"),
          inHg: t("units.inHg"),
        },
        windDirections: {
          N: t("wind.directions.N"),
          NE: t("wind.directions.NE"),
          E: t("wind.directions.E"),
          SE: t("wind.directions.SE"),
          S: t("wind.directions.S"),
          SW: t("wind.directions.SW"),
          W: t("wind.directions.W"),
          NW: t("wind.directions.NW"),
        },
        windShortDirections: {
          N: t("wind.shortDirections.N"),
          NE: t("wind.shortDirections.NE"),
          E: t("wind.shortDirections.E"),
          SE: t("wind.shortDirections.SE"),
          S: t("wind.shortDirections.S"),
          SW: t("wind.shortDirections.SW"),
          W: t("wind.shortDirections.W"),
          NW: t("wind.shortDirections.NW"),
        },
        spokenRange: (low, high) => t("precipitation.rangeSpoken", { low, high }),
      }),
    [locale, resolved.unitSystem, resolved.windSpeedUnit, t],
  );
}

export function useScreen(): Screen {
  const { navigation } = useServices();
  return useSyncExternalStore(navigation.subscribe, navigation.getSnapshot);
}

export function useUiLanguage(): UiLanguage {
  const { i18n } = useTranslation();
  return currentUiLanguage(i18n);
}
