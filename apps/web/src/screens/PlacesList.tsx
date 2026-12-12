import { useTranslation } from "react-i18next";
import { useFormatter, usePlaces, useServices } from "../AppContext.tsx";
import { usePlaceDragReorder, type PlaceDragProps } from "../components/placeReorder.ts";
import { WarningPill } from "../components/WarningPill.tsx";
import { usePlaceName } from "../placeName.ts";
import type { Place } from "../store/places.ts";

export interface PlacesListProps {
  onSelectPlace?: (place: Place) => void;
}

interface PlacesListRowProps {
  place: Place;
  index: number;
  firstSavedIndex: number;
  totalPlaces: number;
  dragClassName: string;
  dragProps: PlaceDragProps;
  onSelectPlace?: ((place: Place) => void) | undefined;
}

function PlacesListRow({
  place,
  index,
  firstSavedIndex,
  totalPlaces,
  dragClassName,
  dragProps,
  onSelectPlace,
}: PlacesListRowProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const { places: placesStore } = useServices();
  const placeName = usePlaceName(place);
  const isCurrent = Boolean(place.isCurrentLocation);
  const sourceName = t(`source.names.${place.source}`);
  const detail = isCurrent ? placeName : format.country(place.country);
  const summary = t("settings.placeSummary", { detail, source: sourceName });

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
          placeName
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
    <li className={`row place-row ${dragClassName}`.trimEnd()} {...dragProps}>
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
            aria-label={t("settings.moveUp", { name: placeName })}
            disabled={index <= firstSavedIndex}
            onClick={() => placesStore.movePlace(place.id, index - 1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="reorder-btn"
            aria-label={t("settings.moveDown", { name: placeName })}
            disabled={index >= totalPlaces - 1}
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
}

export function PlacesList({ onSelectPlace }: PlacesListProps) {
  const { t } = useTranslation();
  const { places } = usePlaces();
  const drag = usePlaceDragReorder();

  const currentLocation = places[0]?.isCurrentLocation ? places[0] : undefined;
  const firstSavedIndex = currentLocation ? 1 : 0;

  return (
    <div className="places-list">
      <ul className="list" aria-label={t("settings.places")}>
        {places.map((place, index) => (
          <PlacesListRow
            key={place.id}
            place={place}
            index={index}
            firstSavedIndex={firstSavedIndex}
            totalPlaces={places.length}
            dragClassName={drag.dragClassName(place)}
            dragProps={drag.dragProps(place, index)}
            onSelectPlace={onSelectPlace}
          />
        ))}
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
