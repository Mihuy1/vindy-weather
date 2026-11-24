import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SourceId } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { useFormatter, useServices } from "../AppContext.tsx";
import { removeUnusedForecastQuery, sourcesQuery } from "../query.ts";
import { SOURCE_COUNTRY } from "../sources.ts";
import type { Place } from "../store/places.ts";

export interface SourcePickerProps {
  place: Place;
  onClose?: () => void;
  onSourceChanged?: () => void;
  onRemoved?: () => void;
}

export function SourcePicker({ place, onClose, onSourceChanged, onRemoved }: SourcePickerProps) {
  const { t } = useTranslation();
  const { api, places } = useServices();
  const format = useFormatter();
  const queryClient = useQueryClient();
  const sources = useQuery(sourcesQuery(api, place.country, place.coordinates));

  function selectSource(source: SourceId) {
    places.setPlaceSource(place.id, source);
    places.openPlace(place.id);
    onSourceChanged?.();
  }

  function remove() {
    const removed = places.removePlace(place.id);
    if (removed) {
      removeUnusedForecastQuery(queryClient, removed, places.getSnapshot().places);
    }
    onRemoved?.();
  }

  const headingId = `source-picker-heading-${place.id}`;

  const body = (
    <div className="source-picker">
      <section aria-labelledby={headingId}>
        <h2 id={headingId} className="sect">
          {t("sourcePicker.source")}
        </h2>
        {sources.isPending && <p className="sub">{t("sourcePicker.loading")}</p>}
        {sources.isError && (
          <div className="err" role="alert">
            <p>{t("sourcePicker.loadFailed")}</p>
            <p className="actions">
              <button type="button" className="link" onClick={() => void sources.refetch()}>
                {t("sourcePicker.retry")}
              </button>
            </p>
          </div>
        )}
        {sources.data && (
          <>
            <ul className="list" aria-label={t("sourcePicker.source")}>
              {sources.data.sources.map((source) => {
                const isSelected = source.id === place.source;
                const isDefault = source.id === sources.data.defaultSource;
                const country = SOURCE_COUNTRY[source.id];
                return (
                  <li key={source.id}>
                    <button
                      type="button"
                      className="row source-option"
                      aria-pressed={isSelected}
                      onClick={() => selectSource(source.id)}
                    >
                      <span className="n">
                        <b>{t(`source.names.${source.id}`)}</b>
                        <span className="source-meta">
                          {country ? (
                            <span className="badge">
                              {t("source.officialBadge", { country: format.country(country) })}
                            </span>
                          ) : (
                            <span className="badge agg">{t("source.aggregatorBadge")}</span>
                          )}
                          {isDefault && <span className="source-default">{t("sourcePicker.default")}</span>}
                        </span>
                      </span>
                      {isSelected && (
                        <span className="source-check" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="sub source-picker-note">{t("sourcePicker.note")}</p>
          </>
        )}
      </section>
      <button type="button" className="btn btn-danger" onClick={remove}>
        {t("sourcePicker.remove")}
      </button>
      {place.isCurrentLocation && place.nameAttribution && (
        <p className="foot">
          {t("location.nameCredit")}{" "}
          <a href={place.nameAttribution.url} target="_blank" rel="noreferrer">
            {place.nameAttribution.text}
          </a>
        </p>
      )}
    </div>
  );

  if (!onClose) return body;

  return (
    <main className="screen source-picker-screen">
      <div className="top top-start">
        <button type="button" className="iconbtn" onClick={onClose} aria-label={t("settings.back")}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          </svg>
        </button>
        <h1>{place.name}</h1>
      </div>
      <div className="scroll">{body}</div>
    </main>
  );
}
