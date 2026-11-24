import { useQuery } from "@tanstack/react-query";
import type { SourceId } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { useServices, useFormatter } from "../AppContext.tsx";
import { forecastQuery } from "../query.ts";
import { SOURCE_COUNTRY } from "../sources.ts";
import type { Place } from "../store/places.ts";

export interface PlacePageProps {
  place: Place;
  onOpenSettings: () => void;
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

export function PlacePage({ place, onOpenSettings }: PlacePageProps) {
  const { t } = useTranslation();
  const { api, now } = useServices();
  const format = useFormatter();
  const forecast = useQuery(forecastQuery(api, now, place));
  const data = forecast.data;
  const ago = data ? format.ago(data.fetchedAt, now()) : undefined;
  const temperature = data?.current.temperature;

  return (
    <main className="screen">
      <div className="top">
        <span />
        <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label={t("settings.open")}>
          ⚙
        </button>
      </div>
      <article className="scroll" aria-labelledby={`place-${place.id}`}>
        <header>
          <h1 id={`place-${place.id}`}>{place.name}</h1>
          <div className="meta">
            <SourceBadge source={place.source} />
            {data && <time dateTime={data.current.time}>{format.time(data.current.time, data.timeZone)}</time>}
            {data && <span>{ago ? t("place.updated", { ago }) : t("place.updatedJustNow")}</span>}
          </div>
        </header>
        {forecast.isPending && <p className="sub">{t("place.loading")}</p>}
        {forecast.isError && !data && (
          <div className="err" role="alert">
            {forecast.error instanceof ApiError && forecast.error.source
              ? t("place.sourceNotResponding", { source: t(`source.names.${forecast.error.source}`) })
              : t("place.loadFailed")}{" "}
            <button type="button" className="link" onClick={() => forecast.refetch()}>
              {t("place.retry")}
            </button>
          </div>
        )}
        {temperature !== undefined && (
          <p className="big" aria-label={t("place.currentTemperature")}>
            {format.temperature(temperature)}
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
