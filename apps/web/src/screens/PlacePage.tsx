import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SourceId } from "@vindy/core";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { CurrentConditions } from "../components/CurrentConditions.tsx";
import { DailyForecast } from "../components/DailyForecast.tsx";
import { GearIcon } from "../components/GearIcon.tsx";
import { HourlyStrip } from "../components/HourlyStrip.tsx";
import { LocationArrow } from "../components/UseMyLocation.tsx";
import { useCurrentLocationStatus, useServices, useFormatter } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { PULL_THRESHOLD_PX, usePullToRefresh } from "../pullToRefresh.ts";
import { forecastQuery, removeUnusedForecastQuery } from "../query.ts";
import { SOURCE_COUNTRY } from "../sources.ts";
import type { Place } from "../store/places.ts";

export interface PlacePageProps {
  place: Place;
  onOpenSettings?: () => void;
  onChangeSource: () => void;
}

function SourceBadge({ source }: { source: SourceId }) {
  const { t } = useTranslation();
  const format = useFormatter();
  const name = t(`source.names.${source}`);
  const country = SOURCE_COUNTRY[source];
  return country ? (
    <span className="badge">{t("source.official", { name, country: format.country(country) })}</span>
  ) : (
    <span className="badge agg">{t("source.aggregator", { name })}</span>
  );
}

function isNotCovered(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 422;
}

function errorSource(error: unknown, t: TFunction): string | undefined {
  return error instanceof ApiError && error.source ? t(`source.names.${error.source}`) : undefined;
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

export function PlacePage({ place, onOpenSettings, onChangeSource }: PlacePageProps) {
  const { t } = useTranslation();
  const { api, now, places, currentLocation } = useServices();
  const queryClient = useQueryClient();
  const { accessOff } = useCurrentLocationStatus();
  const format = useFormatter();
  const clock = useMinuteClock();
  const forecast = useQuery(forecastQuery(api, now, place));
  const refresh = () => void forecast.refetch();
  const { pull, handlers } = usePullToRefresh(refresh);
  const data = forecast.data;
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

  const forecastHeader = (
    <>
      <div className="meta">
        <SourceBadge source={place.source} />
        {data && <time dateTime={data.current.time}>{format.time(data.current.time, data.timeZone)}</time>}
        {data && <span>{ago ? t("place.updated", { ago }) : t("place.updatedJustNow")}</span>}
        {data && (
          <button
            type="button"
            className="link"
            onClick={refresh}
            disabled={forecast.isFetching}
            aria-label={forecast.isFetching ? t("place.refreshing") : t("place.refresh")}
          >
            ↻
          </button>
        )}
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
      {data && <HourlyStrip hourly={data.hourly} timeZone={data.timeZone} />}
      {data && <DailyForecast daily={data.daily} timeZone={data.timeZone} />}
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

  const content = (
    <article className="scroll" aria-labelledby={`place-${place.id}`} {...handlers}>
      {pull > 0 && (
        <div className="pull" aria-hidden="true" style={{ height: Math.min(pull, PULL_THRESHOLD_PX) }}>
          ↻
        </div>
      )}
      <header>
        <h1 id={`place-${place.id}`}>
          {place.isCurrentLocation && <LocationArrow className="place-name-loc" />}
          {place.name}
        </h1>
        {locationOff ? locationOffNotice : forecastHeader}
      </header>
      {!locationOff && forecastBody}
      {((data && !locationOff) || nameCredit) && (
        <footer className="foot">
          {data && !locationOff && (
            <a href={data.attribution.url} target="_blank" rel="noreferrer">
              {data.attribution.text}
            </a>
          )}
          {nameCredit}
        </footer>
      )}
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
