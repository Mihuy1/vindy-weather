import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import type { WarningsResponse } from "@vindy/api";
import {
  describeForecast,
  roundCoordinates,
  selectNext24Hours,
  SOURCE_NAMES,
  warningsSource,
  WARNINGS_MAX_AGE,
  type SourceId,
  type Warning,
  type WarningsSource,
} from "@vindy/core";
import { Fragment, useCallback, useMemo, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { sourceCredits } from "../attributions.ts";
import { CurrentConditions } from "../components/CurrentConditions.tsx";
import { DailyForecast } from "../components/DailyForecast.tsx";
import { ForecastSummary, tomorrowIntervals, type ForecastWindow } from "../components/ForecastSummary.tsx";
import { localDateKey } from "../format.ts";
import { GearIcon } from "../components/GearIcon.tsx";
import { HourlyChart } from "../components/HourlyChart.tsx";
import { HourlyStrip } from "../components/HourlyStrip.tsx";
import { RadarCard, radarState } from "../components/RadarCard.tsx";
import { SourceBadge } from "../components/SourceBadge.tsx";
import { LocationArrow } from "../components/UseMyLocation.tsx";
import { Warnings, type WarningsState } from "../components/Warnings.tsx";
import { useCurrentLocationStatus, useScreen, useServices, useFormatter, useUiLanguage } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { usePlaceName } from "../placeName.ts";
import { usePullToRefresh } from "../pullToRefresh.ts";
import { forecastQuery, radarQuery, removeUnusedForecastQuery, roundToArea, warningsQuery } from "../query.ts";
import { SOURCE_WRAPPER } from "../sources.ts";
import { SUMMARY_RENDERERS, SUMMARY_WINDOW_LABELS } from "../summary/renderer.ts";
import { useLargerScreen } from "../viewport.ts";
import type { Place } from "../store/places.ts";

export interface PlacePageProps {
  place: Place;
  isActive?: boolean | undefined;
  activeWindow?: ForecastWindow | undefined;
  onWindowChange?: ((window: ForecastWindow) => void) | undefined;
  onOpenSettings?: () => void;
  onChangeSource: () => void;
  onOpenWarning?: ((warning: Warning) => void) | undefined;
  onOpenRadar?: (() => void) | undefined;
}

function isNotCovered(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 422;
}

function errorSource(error: unknown, t: TFunction): string | undefined {
  if (!(error instanceof ApiError) || !error.source) return undefined;
  return Object.hasOwn(SOURCE_NAMES, error.source) ? t(`source.names.${error.source as SourceId}`) : undefined;
}

function refreshErrorText(error: unknown, t: TFunction): string {
  const source = errorSource(error, t);
  if (isNotCovered(error) && source) return t("place.refreshNotCovered", { source });
  if (source) return t("place.refreshSourceNotResponding", { source });
  return t("place.refreshFailed");
}

function loadErrorText(error: unknown, t: TFunction): string {
  const source = errorSource(error, t);
  if (isNotCovered(error) && source) return t("place.notCovered", { source });
  if (source) return t("place.sourceNotResponding", { source });
  return t("place.loadFailed");
}

function warningsState(
  source: WarningsSource | undefined,
  query: UseQueryResult<WarningsResponse>,
  now: Date,
): WarningsState {
  if (!source) return { kind: "none" };
  const data = query.data;
  const fresh = data && "fetchedAt" in data && now.getTime() < Date.parse(data.fetchedAt) + WARNINGS_MAX_AGE;
  const failed = query.isError || query.fetchStatus === "paused";
  if (failed && !fresh) return { kind: "unavailable", source };
  return data ? { kind: "shown", warnings: data.warnings } : { kind: "none" };
}

export function PlacePage({
  place,
  isActive = true,
  activeWindow,
  onWindowChange,
  onOpenSettings,
  onChangeSource,
  onOpenWarning,
  onOpenRadar,
}: PlacePageProps) {
  const { t } = useTranslation();
  const radarOpen = useScreen().name === "radar";
  const { api, now, places, currentLocation } = useServices();
  const queryClient = useQueryClient();
  const { accessOff } = useCurrentLocationStatus();
  const format = useFormatter();
  const clock = useMinuteClock();
  const largerScreen = useLargerScreen();
  const [ownWindow, setOwnWindow] = useState<ForecastWindow>("next-24-hours");
  const forecast = useQuery(forecastQuery(api, now, place));
  const placeWarningsSource = warningsSource(place.country);
  const lang = useUiLanguage();
  const placeName = usePlaceName(place);
  const warnings = useQuery(warningsQuery(api, now, place, lang));
  const radar = useQuery(radarQuery(api, now, place.country));
  const refresh = () => void forecast.refetch();
  const refetchForecast = forecast.refetch;
  const refetchWarnings = warnings.refetch;
  const refetchRadar = radar.refetch;
  const refreshAll = useCallback(
    () => Promise.all([refetchForecast(), placeWarningsSource && refetchWarnings(), refetchRadar()]),
    [refetchForecast, refetchWarnings, refetchRadar, placeWarningsSource],
  );
  const pullRef = usePullToRefresh(refreshAll);
  const data = forecast.data;
  const intervals = data?.intervals;
  const hourly = data?.hourly;
  const timeZone = data?.timeZone;
  const summaryLabels = SUMMARY_RENDERERS[lang] ? SUMMARY_WINDOW_LABELS[lang] : undefined;
  const todayDate = summaryLabels && timeZone ? localDateKey(clock.toISOString(), timeZone) : "";
  const tomorrow = useMemo(
    () =>
      summaryLabels && timeZone && todayDate
        ? tomorrowIntervals(intervals, todayDate, timeZone)
        : { date: "", intervals: [] },
    [summaryLabels, intervals, timeZone, todayDate],
  );
  const clockMs = clock.getTime();
  const next24 = useMemo(() => {
    if (!summaryLabels || !hourly) return [];
    const oneHourIntervals = intervals?.filter((interval) => interval.durationHours === 1);
    const source = oneHourIntervals && oneHourIntervals.length > 0 ? oneHourIntervals : hourly;
    return selectNext24Hours(source, new Date(clockMs));
  }, [summaryLabels, intervals, hourly, clockMs]);
  const next24Description = useMemo(
    () => (summaryLabels && timeZone ? describeForecast(next24, new Date(clockMs), timeZone) : undefined),
    [summaryLabels, next24, clockMs, timeZone],
  );
  const hasTomorrow = tomorrow.intervals.length > 0;
  const summaryCardVisible = Boolean(summaryLabels && (hasTomorrow || next24Description));
  const effectiveWindow: ForecastWindow = hasTomorrow ? (activeWindow ?? ownWindow) : "next-24-hours";
  const setForecastWindow = onWindowChange ?? setOwnWindow;
  const pairedHourly = data
    ? summaryLabels
      ? effectiveWindow === "tomorrow"
        ? tomorrow.intervals
        : next24
      : data.hourly
    : [];
  const pairedWindow =
    data && summaryLabels
      ? {
          window: effectiveWindow,
          label: summaryLabels.hourlyLabel(effectiveWindow),
          timeZoneLabel: summaryLabels.hourlyTimeZone(format.timeZoneName(data.timeZone)),
          chartLabel: summaryLabels.chartLabel(effectiveWindow),
          ...(summaryCardVisible ? undefined : { heading: summaryLabels.next24Hours }),
        }
      : undefined;
  const ago = data ? format.ago(data.fetchedAt, clock) : undefined;
  const notCovered = isNotCovered(forecast.error);
  const locationOff = Boolean(place.isCurrentLocation) && accessOff;

  function removePlace() {
    const removed = places.removePlace(place.id);
    if (removed) removeUnusedForecastQuery(queryClient, removed, places.getSnapshot().places);
  }

  function retryLocation() {
    void currentLocation.refresh();
    refresh();
  }

  const changeSourceButton = (
    <button type="button" className="link" onClick={onChangeSource}>
      {t("place.changeSource")}
    </button>
  );

  const locationOffNotice = (
    <div className="err location-off" role="alert">
      <p>
        <b>{t("location.accessOff")}</b>
      </p>
      <p>{t("location.accessOffHelp")}</p>
      <p className="actions">
        <button type="button" className="link" onClick={retryLocation}>
          {t("location.retry")}
        </button>
      </p>
      <button type="button" className="btn btn-danger" onClick={removePlace}>
        {t("location.remove")}
      </button>
    </div>
  );

  const roundedCoordinates = roundCoordinates(place.coordinates);
  const areaKey = `${roundToArea(place.coordinates.lat)},${roundToArea(place.coordinates.lon)}`;
  const forecastHeader = (
    <>
      <div className="meta">
        <SourceBadge source={place.source} withName />
        {data && <time dateTime={data.current.time}>{format.time(data.current.time, data.timeZone)}</time>}
        {data && <span>{ago ? t("place.updated", { ago }) : t("place.updatedJustNow")}</span>}
      </div>
      {data && forecast.isError && !forecast.isFetching && (
        <div className="err" role="alert">
          {refreshErrorText(forecast.error, t)} {notCovered && changeSourceButton}
        </div>
      )}
    </>
  );

  const forecastBody = (
    <>
      {forecast.isPending && <p className="sub">{t("place.loading")}</p>}
      {forecast.isError && !data && (
        <div className="err" role="alert">
          <p>{loadErrorText(forecast.error, t)}</p>
          <p className="actions">
            {!notCovered && (
              <button type="button" className="link" onClick={refresh} disabled={forecast.isFetching}>
                {t("place.retry")}
              </button>
            )}
            {changeSourceButton}
          </p>
        </div>
      )}
      {data && <CurrentConditions current={data.current} today={data.daily[0]} />}
      <Warnings
        key={`${place.country}:${areaKey}`}
        state={warningsState(placeWarningsSource, warnings, clock)}
        timeZone={place.timeZone}
        now={clock}
        onOpen={onOpenWarning}
      />
      {data && (
        <ForecastSummary
          next24Description={next24Description}
          tomorrowDate={tomorrow.date}
          tomorrowHours={tomorrow.intervals}
          timeZone={data.timeZone}
          activeWindow={effectiveWindow}
          onWindowChange={setForecastWindow}
          isActive={isActive}
        />
      )}
      {data &&
        (largerScreen ? (
          <HourlyChart
            key={pairedWindow ? effectiveWindow : "48h"}
            hourly={pairedHourly}
            timeZone={data.timeZone}
            paired={pairedWindow}
          />
        ) : (
          <HourlyStrip hourly={pairedHourly} timeZone={data.timeZone} paired={pairedWindow} />
        ))}
      {data && (
        <DailyForecast
          key={place.id}
          daily={data.daily}
          intervals={data.intervals}
          timeZone={data.timeZone}
          now={clock}
        />
      )}
      <RadarCard
        key={areaKey}
        state={radarState(place.country, radar, clock)}
        center={roundedCoordinates}
        timeZone={place.timeZone}
        isActive={isActive}
        isCovered={radarOpen}
        onExpand={onOpenRadar}
      />
    </>
  );

  const nameCredit = place.isCurrentLocation && place.nameAttribution && (
    <p>
      {t("location.nameCredit")}{" "}
      <a href={place.nameAttribution.url} target="_blank" rel="noreferrer">
        {place.nameAttribution.text}
      </a>
    </p>
  );

  const wrapper = data ? SOURCE_WRAPPER[data.source] : null;
  const warningsCreditSource =
    !locationOff && warnings.data && "source" in warnings.data && warnings.data.source !== place.source
      ? warnings.data.source
      : undefined;
  const warningsCredit = warningsCreditSource && (
    <p>
      {t("warnings.credit")}{" "}
      {sourceCredits(warningsCreditSource).map((credit, index) => (
        <Fragment key={credit.url}>
          {index > 0 && " · "}
          <a href={credit.url} target="_blank" rel="noreferrer">
            {credit.text}
          </a>
        </Fragment>
      ))}
    </p>
  );

  const content = (
    <article className="scroll" aria-labelledby={`place-${place.id}`} ref={pullRef}>
      <div className="pull" aria-hidden="true">
        <span>↻</span>
      </div>
      <div className="pull-track">
        <header>
          <div className="place-title">
            <h1 id={`place-${place.id}`}>
              {place.isCurrentLocation && <LocationArrow className="place-name-loc" />}
              {placeName}
            </h1>
            {!place.isCurrentLocation && place.region && <span className="place-name-region">{place.region}</span>}
          </div>
          {locationOff ? locationOffNotice : forecastHeader}
        </header>
        {!locationOff && forecastBody}
        {((data && !locationOff) || warningsCredit || nameCredit) && (
          <footer className="foot">
            {data && !locationOff && (
              <a href={data.attribution.url} target="_blank" rel="noreferrer">
                {data.attribution.text}
              </a>
            )}
            {data && !locationOff && wrapper && (
              <>
                {" · "}
                <a href={wrapper.url} target="_blank" rel="noreferrer">
                  {wrapper.name}
                </a>
              </>
            )}
            {warningsCredit}
            {nameCredit}
          </footer>
        )}
      </div>
    </article>
  );

  if (!onOpenSettings) return content;

  return (
    <main className="screen">
      <div className="top">
        <span />
        <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label={t("settings.open")}>
          <GearIcon />
        </button>
      </div>
      {content}
    </main>
  );
}
