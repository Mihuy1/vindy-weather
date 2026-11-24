import { useQuery } from "@tanstack/react-query";
import type { SourceId } from "@vindy/core";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { useServices } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { formatAgo, formatCelsius, formatCountry } from "../format.ts";
import { PULL_THRESHOLD_PX, usePullToRefresh } from "../pullToRefresh.ts";
import { forecastQuery } from "../query.ts";
import { SOURCE_COUNTRY } from "../sources.ts";
import type { Place } from "../store/places.ts";

export interface PlacePageProps {
  place: Place;
  onOpenSettings: () => void;
  onChangeSource: () => void;
}

function SourceBadge({ source }: { source: SourceId }) {
  const { t, i18n } = useTranslation();
  const name = t(`source.names.${source}`);
  const country = SOURCE_COUNTRY[source];
  return country ? (
    <span className="badge">{t("source.official", { name, country: formatCountry(country, i18n.language) })}</span>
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
  const { t, i18n } = useTranslation();
  const { api, now } = useServices();
  const clock = useMinuteClock();
  const forecast = useQuery(forecastQuery(api, now, place));
  const refresh = () => void forecast.refetch();
  const { pull, handlers } = usePullToRefresh(refresh);
  const data = forecast.data;
  const ago = data ? formatAgo(data.fetchedAt, clock, i18n.language) : undefined;
  const temperature = data?.current.temperature;
  const notCovered = isNotCovered(forecast.error);

  const changeSourceButton = (
    <button type="button" className="link" onClick={onChangeSource}>
      {t("place.changeSource")}
    </button>
  );

  return (
    <main className="screen">
      <div className="top">
        <span />
        <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label={t("settings.open")}>
          ⚙
        </button>
      </div>
      <article className="scroll" aria-labelledby={`place-${place.id}`} {...handlers}>
        {pull > 0 && (
          <div className="pull" aria-hidden="true" style={{ height: Math.min(pull, PULL_THRESHOLD_PX) }}>
            ↻
          </div>
        )}
        <header>
          <h1 id={`place-${place.id}`}>{place.name}</h1>
          <div className="meta">
            <SourceBadge source={place.source} />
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
        </header>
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
        {temperature !== undefined && (
          <p className="big" aria-label={t("place.currentTemperature")}>
            {formatCelsius(temperature, i18n.language)}
          </p>
        )}
        {data && (
          <footer className="foot">
            <a href={data.attribution.url} target="_blank" rel="noreferrer">
              {data.attribution.text}
            </a>
          </footer>
        )}
      </article>
    </main>
  );
}
