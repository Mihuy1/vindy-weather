import type { BoundaryDataset } from "./boundaries/format.ts";
import type { Condition } from "./conditions.ts";

export type SourceId = "fmi" | "smhi" | "metno" | "nws" | "dwd" | "metie" | "openmeteo";

export type UiLanguage = "en" | "fi" | "sv" | "nb";

export type WarningsSourceId = "fmi" | "smhi" | "metno" | "nws" | "dwd" | "metie" | `meteoalarm-${string}`;

export interface WarningsSource {
  id: WarningsSourceId;
  name: string;
  country: string;
  wrapper?: Wrapper;
}

export type SourceKind = "official" | "aggregator";

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface PlaceRef {
  country: string;
  coordinates: Coordinates;
}

export interface PlaceSearchResult {
  id: string;
  name: string;
  region?: string;
  country: string;
  countryName?: string;
  coordinates: Coordinates;
  timeZone: string;
}

export interface PlaceSearchResponse {
  results: PlaceSearchResult[];
  attribution: Attribution;
}

export interface PlaceLookupResponse extends PlaceSearchResult {
  attribution: Attribution;
}

export interface ReverseGeocodeResult {
  name: string;
  region?: string;
  country: string;
}

export interface ReverseGeocodeResponse extends ReverseGeocodeResult {
  attribution: Attribution;
}

export interface LookupCache {
  get(key: string): Promise<string | undefined>;
  put(key: string, value: string, expiresAt: Date): Promise<void>;
}

export interface FetchContext {
  fetch: typeof fetch;
  userAgent: string;
  now: () => Date;
  lookupCache?: LookupCache;
}

export interface Attribution {
  text: string;
  url: string;
}

export interface Wrapper {
  name: string;
  url: string;
}

export type IntervalDurationHours = 1 | 3 | 6 | 12;

export interface HourlyPoint {
  time: string;
  condition: Condition;
  isDaylight?: boolean;
  temperature?: number;
  feelsLike?: number;
  dewPoint?: number;
  windSpeed?: number;
  windGust?: number;
  windDirection?: number;
  precipitation?: number;
  precipitationMin?: number;
  precipitationMax?: number;
  precipitationChance?: number;
  humidity?: number;
  pressure?: number;
  cloudCover?: number;
}

export interface ForecastInterval extends HourlyPoint {
  durationHours: IntervalDurationHours;
}

export interface DailyPoint {
  date: string;
  condition: Condition;
  temperatureMin?: number;
  temperatureMax?: number;
  precipitation?: number;
}

export interface SourceForecast {
  source: SourceId;
  coordinates: Coordinates;
  intervals: ForecastInterval[];
  lastModified?: string;
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string;
}

export interface Forecast {
  source: SourceId;
  coordinates: Coordinates;
  timeZone: string;
  current: HourlyPoint;
  hourly: HourlyPoint[];
  daily: DailyPoint[];
  intervals: ForecastInterval[];
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string;
}

export interface SourceAdapter {
  id: SourceId;
  kind: SourceKind;
  attribution: Attribution;
  wrapper?: Wrapper;
  covers(place: PlaceRef): boolean;
  fetchForecast(coordinates: Coordinates, ctx: FetchContext, previous?: SourceForecast): Promise<SourceForecast>;
}

export type WarningLevel = "yellow" | "orange" | "red";

export type WarningRing = [lat: number, lon: number][];

export interface WarningPolygon {
  outer: WarningRing;
  holes?: WarningRing[];
}

export interface WarningText {
  event: string;
  area: string;
  description?: string;
  instruction?: string;
  web: string;
}

export interface Warning extends WarningText {
  id: string;
  replaces?: string[];
  level: WarningLevel;
  onset: string;
  ends?: string;
  issued: string;
}

export interface SourceWarning extends Warning {
  polygons?: WarningPolygon[];
  regionCodes?: string[];
  translations?: Partial<Record<UiLanguage, WarningText>>;
}

export interface SourceWarnings {
  source: WarningsSourceId;
  warnings: SourceWarning[];
  fetchedAt: string;
  expiresAt: string;
}

export interface FeedWarningsAdapter {
  id: WarningsSourceId;
  kind: "feed";
  cacheKey?: string;
  boundaries?: BoundaryDataset;
  mappingsVersion?: string;
  fetchWarnings(ctx: FetchContext): Promise<SourceWarnings>;
}

export interface PointWarningsAdapter {
  id: WarningsSourceId;
  kind: "point";
  requestLanguage?(language: UiLanguage): string;
  fetchWarnings(coordinates: Coordinates, ctx: FetchContext, language?: UiLanguage): Promise<SourceWarnings>;
}

export type WarningsAdapter = FeedWarningsAdapter | PointWarningsAdapter;

export type RadarSourceId = "fmi" | "librewxr";

export interface RadarFrame {
  time: string;
  urlTemplate: string;
}

export interface SourceRadar {
  source: RadarSourceId;
  frames: RadarFrame[];
  tileSize: number;
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string;
}

export interface RadarAdapter {
  id: RadarSourceId;
  attribution: Attribution;
  tileSize: number;
  fetchRadar(ctx: FetchContext): Promise<SourceRadar>;
}
