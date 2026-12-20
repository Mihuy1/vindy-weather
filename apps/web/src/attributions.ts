import {
  BRIGHT_SKY_WRAPPER,
  DWD_ATTRIBUTION,
  FMI_ATTRIBUTION,
  LIBREWXR_ATTRIBUTION,
  METEOALARM_COUNTRIES,
  METEOALARM_WRAPPER,
  meteoalarmWarningsSource,
  METIE_CC_BY_ATTRIBUTION,
  METIE_DISCLAIMER,
  METIE_LICENCE,
  METIE_MODIFICATION_NOTE,
  METIE_WARNINGS_ATTRIBUTION,
  METNO_ATTRIBUTION,
  NOMINATIM_ATTRIBUTION,
  NWS_ATTRIBUTION,
  OPEN_METEO_ATTRIBUTION,
  OPEN_METEO_GEOCODING_ATTRIBUTION,
  SMHI_ATTRIBUTION,
  TAILTE_EIREANN_ATTRIBUTION,
  TAILTE_EIREANN_DISCLAIMER,
  type Attribution,
  type SourceId,
  type WarningsSource,
  type WarningsSourceId,
} from "@vindy/core";

export type ServiceUse =
  | "placeSearch"
  | "currentLocation"
  | "weatherIcons"
  | "warningRegions"
  | "irishCountyBoundaries"
  | "radarComposite"
  | "mapTiles";

interface Credits {
  credits: readonly Attribution[];
  notes?: readonly string[];
}

export type Credited =
  | ({ kind: "source"; id: SourceId } & Credits)
  | ({ kind: "warnings" } & WarningsSource & Credits)
  | ({ kind: "service"; id: "geonames" | "openstreetmap" | "yrWeatherSymbols" | "meteoalarmRegions" | "tailte" | "librewxr" | "openfreemap"; use: ServiceUse } & Credits);

export const GEONAMES_ATTRIBUTION: Attribution = {
  text: "GeoNames, CC BY 4.0",
  url: "https://www.geonames.org/",
};

export const YR_SYMBOLS_ATTRIBUTION: Attribution = {
  text: "Yr/NRK, CC BY 4.0",
  url: "https://github.com/nrkno/yr-weather-symbols",
};

export const YR_SYMBOLS_MODIFICATION_NOTE =
  "Includes 6 adapted condition icons derived from Yr weather symbols.";

export const OPENSTREETMAP_ATTRIBUTION: Attribution = {
  text: "OpenStreetMap",
  url: "https://www.openstreetmap.org/copyright",
};

export const OPENFREEMAP_ATTRIBUTIONS: readonly Attribution[] = [
  { text: "OpenFreeMap", url: "https://openfreemap.org/" },
  { text: "© OpenMapTiles", url: "https://www.openmaptiles.org/" },
  { text: "© OpenStreetMap contributors", url: OPENSTREETMAP_ATTRIBUTION.url },
];

export const CC_BY_4_0_ATTRIBUTION: Attribution = {
  text: "CC BY 4.0",
  url: "https://creativecommons.org/licenses/by/4.0/",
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
  {
    kind: "source",
    id: "metie",
    credits: [METIE_WARNINGS_ATTRIBUTION, METIE_CC_BY_ATTRIBUTION, METIE_LICENCE],
    notes: [METIE_MODIFICATION_NOTE, METIE_DISCLAIMER],
  },
  { kind: "source", id: "openmeteo", credits: [OPEN_METEO_ATTRIBUTION, OPEN_METEO_GEOCODING_ATTRIBUTION] },
  ...METEOALARM_COUNTRIES.map(
    (entry): Credited => ({
      kind: "warnings",
      ...meteoalarmWarningsSource(entry),
      credits: [
        { text: entry.issuer.name, url: entry.issuer.url },
        { text: METEOALARM_WRAPPER.name, url: METEOALARM_WRAPPER.url },
      ],
    }),
  ),
  {
    kind: "service",
    id: "meteoalarmRegions",
    use: "warningRegions",
    credits: [
      { text: "EUMETNET – MeteoAlarm", url: "https://gitlab.com/meteoalarm-pm-group/documents" },
      { text: "CC BY 4.0", url: "https://meteoalarm.org/en/terms-and-conditions" },
      { text: "© OpenStreetMap contributors", url: OPENSTREETMAP_ATTRIBUTION.url },
    ],
  },
  {
    kind: "service",
    id: "tailte",
    use: "irishCountyBoundaries",
    credits: [TAILTE_EIREANN_ATTRIBUTION, CC_BY_4_0_ATTRIBUTION],
    notes: [TAILTE_EIREANN_DISCLAIMER],
  },
  {
    kind: "service",
    id: "librewxr",
    use: "radarComposite",
    credits: [LIBREWXR_ATTRIBUTION, CC_BY_4_0_ATTRIBUTION],
  },
  { kind: "service", id: "openfreemap", use: "mapTiles", credits: OPENFREEMAP_ATTRIBUTIONS },
  { kind: "service", id: "geonames", use: "placeSearch", credits: [GEONAMES_ATTRIBUTION] },
  { kind: "service", id: "openstreetmap", use: "currentLocation", credits: [NOMINATIM_ATTRIBUTION] },
  {
    kind: "service",
    id: "yrWeatherSymbols",
    use: "weatherIcons",
    credits: [YR_SYMBOLS_ATTRIBUTION, CC_BY_4_0_ATTRIBUTION],
    notes: [YR_SYMBOLS_MODIFICATION_NOTE],
  },
];

export function sourceCredits(id: SourceId | WarningsSourceId): readonly Attribution[] {
  return CREDITED.find((entry) => entry.kind !== "service" && entry.id === id)?.credits ?? [];
}
