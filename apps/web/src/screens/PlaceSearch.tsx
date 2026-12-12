import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SOURCE_NAMES, type PlaceSearchResult, type SourceId } from "@vindy/core";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { useFormatter, useServices } from "../AppContext.tsx";
import { currentUiLanguage } from "../i18n/index.ts";
import { searchQuery, sourcesQuery } from "../query.ts";

export const SEARCH_DEBOUNCE_MS = 250;

export interface PlaceSearchProps {
  onPlaceOpened?: () => void;
  autoFocus?: boolean;
}

export function PlaceSearch({ onPlaceOpened, autoFocus }: PlaceSearchProps) {
  const { t, i18n } = useTranslation();
  const { api, places } = useServices();
  const format = useFormatter();
  const queryClient = useQueryClient();
  const inputId = useId();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<{ name: string; failed: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const search = useQuery(searchQuery(api, q, currentUiLanguage(i18n)));

  function onChange(value: string) {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setQ(value.trim().replace(/\s+/g, " ")), SEARCH_DEBOUNCE_MS);
  }

  async function pick(result: PlaceSearchResult) {
    const existing = places.findByOpenMeteoId(result.id);
    if (existing) {
      places.openPlace(existing.id);
      onPlaceOpened?.();
      return;
    }
    setAdding({ name: result.name, failed: false });
    let defaultSource;
    try {
      ({ defaultSource } = await queryClient.fetchQuery(sourcesQuery(api, result.country, result.coordinates)));
    } catch {
      setAdding({ name: result.name, failed: true });
      return;
    }
    places.addPlace({
      name: result.name,
      ...(result.region !== undefined && { region: result.region }),
      country: result.country,
      ...(result.countryName !== undefined && { countryName: result.countryName }),
      coordinates: result.coordinates,
      timeZone: result.timeZone,
      source: defaultSource,
      openMeteoId: result.id,
    });
    onPlaceOpened?.();
  }

  const showResults = q.length >= 2;
  const data = showResults ? search.data : undefined;
  const failedSource: SourceId =
    search.error instanceof ApiError && search.error.source && Object.hasOwn(SOURCE_NAMES, search.error.source)
      ? (search.error.source as SourceId)
      : "openmeteo";

  return (
    <div className="place-search">
      <label className="visually-hidden" htmlFor={inputId}>
        {t("search.label")}
      </label>
      <input
        id={inputId}
        className="search"
        type="search"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={t("search.placeholder")}
        value={text}
        onChange={(event) => onChange(event.target.value)}
      />
      {showResults && search.isError && (
        <div className="err" role="alert">
          {t("search.failed", { source: t(`source.names.${failedSource}`) })}{" "}
          <button type="button" className="link" onClick={() => search.refetch()}>
            {t("search.retry")}
          </button>
        </div>
      )}
      {adding && (
        <p className={adding.failed ? "err" : "sub"} role="status">
          {adding.failed ? t("search.addFailed", { name: adding.name }) : t("search.adding", { name: adding.name })}
        </p>
      )}
      {data && data.results.length === 0 && <p className="sub">{t("search.noResults")}</p>}
      {data && data.results.length > 0 && (
        <>
          <ul className="list results" aria-label={t("search.results")}>
            {data.results.map((result) => (
              <li key={result.id}>
                <button type="button" className="row" onClick={() => pick(result)}>
                  <span className="n">
                    <b>{result.name}</b>
                    <span>
                      {[result.region, format.country(result.country)].filter(Boolean).join(", ")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="foot">
            <a href={data.attribution.url} target="_blank" rel="noreferrer">
              {data.attribution.text}
            </a>
          </p>
        </>
      )}
    </div>
  );
}
