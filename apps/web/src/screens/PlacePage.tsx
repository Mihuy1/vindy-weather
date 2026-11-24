import { useQuery } from "@tanstack/react-query";
import type { SourceId } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { useServices } from "../AppContext.tsx";
import { formatAgo, formatCelsius, formatCountry } from "../format.ts";
import { forecastQuery } from "../query.ts";
import { SOURCE_COUNTRY } from "../sources.ts";
import type { Place } from "../store/places.ts";

export interface PlacePageProps {
  place: Place;
  onOpenSettings?: () => void;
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

export function PlacePage({ place, onOpenSettings }: PlacePageProps) {
  const { t, i18n } = useTranslation();
  const { api, now } = useServices();
  const forecast = useQuery(forecastQuery(api, now, place));
  const data = forecast.data;
  const ago = data ? formatAgo(data.fetchedAt, now(), i18n.language) : undefined;
  const temperature = data?.current.temperature;

  const content = (
    <article className="scroll" aria-labelledby={`place-${place.id}`}>
      <header>
        <h1 id={`place-${place.id}`}>{place.name}</h1>
        <div className="meta">
          <SourceBadge source={place.source} />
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
  );

  if (!onOpenSettings) return content;

  return (
    <main className="screen">
      <div className="top">
        <span />
        <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label={t("settings.open")}>
          ⚙
        </button>
      </div>
      {content}
    </main>
  );
}
