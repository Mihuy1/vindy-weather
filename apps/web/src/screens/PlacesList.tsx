import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, usePlaces, useServices } from "../AppContext.tsx";
import { WarningPill } from "../components/WarningPill.tsx";
import type { Place } from "../store/places.ts";

export interface PlacesListProps {
  onSelectPlace?: (place: Place) => void;
}

export function PlacesList({ onSelectPlace }: PlacesListProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const { places } = usePlaces();
  const { places: placesStore } = useServices();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  const currentLocation = places[0]?.isCurrentLocation ? places[0] : undefined;
  const firstSavedIndex = currentLocation ? 1 : 0;

  return (
    <div className="places-list">
      <ul className="list" aria-label={t("settings.places")}>
        {places.map((place, index) => {
          const isCurrent = Boolean(place.isCurrentLocation);
          const sourceName = t(`source.names.${place.source}`);
          const detail = isCurrent ? place.name : (place.countryName ?? format.country(place.country));
          const summary = t("settings.placeSummary", { detail, source: sourceName });
          const isDragging = draggedId === place.id;
          const isDropTarget = dropTargetId === place.id && draggedId !== place.id;

          const labelContent = (
            <span className="n">
              <b>
                {isCurrent ? (
                  <span className="place-current-label">
                    <svg className="loc-inline" viewBox="0 0 12 12" aria-hidden="true">
                      <path d="M11 1L1 5.5l4.5 1.2L6.7 11z" fill="currentColor" />
                    </svg>
                    {t("settings.currentLocation")}
                  </span>
                ) : (
                  place.name
                )}
              </b>
              <span>{summary}</span>
            </span>
          );
          const rowContent = (
            <>
              {labelContent}
              <WarningPill place={place} />
            </>
          );

          return (
            <li
              key={place.id}
              className={`row place-row${isDragging ? " dragging" : ""}${isDropTarget ? " drop-target" : ""}`}
              draggable={!isCurrent}
              onDragStart={
                isCurrent
                  ? undefined
                  : (event) => {
                      setDraggedId(place.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", place.id);
                    }
              }
              onDragOver={
                isCurrent
                  ? undefined
                  : (event) => {
                      if (!draggedId || draggedId === place.id) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setDropTargetId(place.id);
                    }
              }
              onDragLeave={() => {
                if (dropTargetId === place.id) setDropTargetId(null);
              }}
              onDrop={
                isCurrent
                  ? undefined
                  : (event) => {
                      event.preventDefault();
                      const sourceId = draggedId ?? event.dataTransfer.getData("text/plain");
                      if (sourceId) placesStore.movePlace(sourceId, index);
                      setDraggedId(null);
                      setDropTargetId(null);
                    }
              }
              onDragEnd={() => {
                setDraggedId(null);
                setDropTargetId(null);
              }}
            >
              <svg
                className={isCurrent ? "handle handle-hidden" : "handle"}
                width="16"
                height="16"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path d="M3 5h10M3 8h10M3 11h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              {onSelectPlace ? (
                <button type="button" className="place-row-main" onClick={() => onSelectPlace(place)}>
                  {rowContent}
                </button>
              ) : (
                <div className="place-row-main">{rowContent}</div>
              )}
              {!isCurrent && (
                <div className="reorder-btns">
                  <button
                    type="button"
                    className="reorder-btn"
                    aria-label={t("settings.moveUp", { name: place.name })}
                    disabled={index <= firstSavedIndex}
                    onClick={() => placesStore.movePlace(place.id, index - 1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="reorder-btn"
                    aria-label={t("settings.moveDown", { name: place.name })}
                    disabled={index >= places.length - 1}
                    onClick={() => placesStore.movePlace(place.id, index + 1)}
                  >
                    ↓
                  </button>
                </div>
              )}
              {onSelectPlace && (
                <span className="chev" aria-hidden="true">
                  ›
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {currentLocation?.nameAttribution && (
        <p className="foot">
          {t("location.nameCredit")}{" "}
          <a href={currentLocation.nameAttribution.url} target="_blank" rel="noreferrer">
            {currentLocation.nameAttribution.text}
          </a>
        </p>
      )}
    </div>
  );
}
