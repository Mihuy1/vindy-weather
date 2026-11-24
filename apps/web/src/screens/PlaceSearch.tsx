import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PlaceSearchResult } from "@vindy/core";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { useServices } from "../AppContext.tsx";
import { formatCountry } from "../format.ts";
import { searchQuery, sourcesQuery } from "../query.ts";

export const SEARCH_DEBOUNCE_MS = 250;

export interface PlaceSearchProps {
  onPlaceOpened?: () => void;
}

export function PlaceSearch({ onPlaceOpened }: PlaceSearchProps) {
  const { t, i18n } = useTranslation();
  const { api, places } = useServices();
  const queryClient = useQueryClient();
  const inputId = useId();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<{ name: string; failed: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const search = useQuery(searchQuery(api, q));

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
    try {
      const { defaultSource } = await queryClient.fetchQuery(
        sourcesQuery(api, result.country, result.coordinates),
      );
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
    } catch {
      setAdding({ name: result.name, failed: true });
    }
  }

  const showResults = q.length >= 2;
  const data = showResults ? search.data : undefined;
  const failedSource = search.error instanceof ApiError && search.error.source ? search.error.source : "openmeteo";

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
                      {[result.region, result.countryName ?? formatCountry(result.country, i18n.language)]
                        .filter(Boolean)
                        .join(", ")}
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
