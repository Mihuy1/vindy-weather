import {
  BRIGHT_SKY_WRAPPER,
  DWD_ATTRIBUTION,
  FMI_ATTRIBUTION,
  METNO_ATTRIBUTION,
  NOMINATIM_ATTRIBUTION,
  NWS_ATTRIBUTION,
  OPEN_METEO_ATTRIBUTION,
  OPEN_METEO_GEOCODING_ATTRIBUTION,
  SMHI_ATTRIBUTION,
  type Attribution,
  type SourceId,
  type WarningsSourceId,
} from "@vindy/core";

export type ServiceUse = "placeSearch" | "currentLocation" | "weatherIcons";

export type Credited =
  | { kind: "source"; id: SourceId; credits: readonly Attribution[] }
  | { kind: "service"; id: "geonames" | "openstreetmap" | "meteocons"; use: ServiceUse; credits: readonly Attribution[] };

export const GEONAMES_ATTRIBUTION: Attribution = {
  text: "GeoNames, CC BY 4.0",
  url: "https://www.geonames.org/",
};

export const METEOCONS_ATTRIBUTION: Attribution = {
  text: "MIT License",
  url: "https://github.com/basmilius/weather-icons",
};

export const BRIGHT_SKY_ATTRIBUTION: Attribution = {
  text: BRIGHT_SKY_WRAPPER.name,
  url: BRIGHT_SKY_WRAPPER.url,
};

export const CREDITED: readonly Credited[] = [
  { kind: "source", id: "fmi", credits: [FMI_ATTRIBUTION] },
  { kind: "source", id: "smhi", credits: [SMHI_ATTRIBUTION] },
  { kind: "source", id: "metno", credits: [METNO_ATTRIBUTION] },
  { kind: "source", id: "nws", credits: [NWS_ATTRIBUTION] },
  { kind: "source", id: "dwd", credits: [DWD_ATTRIBUTION, BRIGHT_SKY_ATTRIBUTION] },
  { kind: "source", id: "openmeteo", credits: [OPEN_METEO_ATTRIBUTION, OPEN_METEO_GEOCODING_ATTRIBUTION] },
  { kind: "service", id: "geonames", use: "placeSearch", credits: [GEONAMES_ATTRIBUTION] },
  { kind: "service", id: "openstreetmap", use: "currentLocation", credits: [NOMINATIM_ATTRIBUTION] },
  { kind: "service", id: "meteocons", use: "weatherIcons", credits: [METEOCONS_ATTRIBUTION] },
];

export function sourceCredits(id: SourceId | WarningsSourceId): readonly Attribution[] {
  return CREDITED.find((entry) => entry.kind === "source" && entry.id === id)?.credits ?? [];
}
