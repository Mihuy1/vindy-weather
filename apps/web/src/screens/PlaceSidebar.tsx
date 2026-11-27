import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, usePlaces, useServices } from "../AppContext.tsx";
import { ConditionIcon } from "../components/ConditionIcon.tsx";
import { GearIcon } from "../components/GearIcon.tsx";
import {
  focusOnClick,
  SIDEBAR_KEYS,
  usePlaceDragReorder,
  usePlaceKeyboardReorder,
  type PlaceDragProps,
  type PlaceShortcutProps,
} from "../components/placeReorder.ts";
import { LocationArrow } from "../components/UseMyLocation.tsx";
import { WarningPill } from "../components/WarningPill.tsx";
import { forecastQuery, warningsQuery } from "../query.ts";
import type { Place } from "../store/places.ts";
import type { PlaceNavigationProps } from "./PlaceTabs.tsx";

interface PlaceSidebarRowProps {
  place: Place;
  active: boolean;
  onSelect: () => void;
  dragProps: PlaceDragProps;
  dragClassName: string;
  shortcutProps: PlaceShortcutProps;
}

function PlaceSidebarRow({ place, active, onSelect, dragProps, dragClassName, shortcutProps }: PlaceSidebarRowProps) {
  const { t } = useTranslation();
  const { api, now } = useServices();
  const format = useFormatter();
  const { data: forecast } = useQuery(forecastQuery(api, now, place));
  useQuery(warningsQuery(api, now, place));
  const current = forecast?.current;

  const scrollIntoView = useCallback(
    (node: HTMLButtonElement | null) => {
      if (node && active) node.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    [active],
  );

  const subtitle = place.isCurrentLocation ? t("settings.currentLocation") : t(`source.names.${place.source}`);

  return (
    <li className={`place-sidebar-item ${dragClassName}`.trimEnd()} {...dragProps}>
      <button
        ref={scrollIntoView}
        type="button"
        className="place-sidebar-row"
        data-place-id={place.id}
        aria-current={active ? "true" : undefined}
        {...shortcutProps}
        onClick={(event) => {
          focusOnClick(event);
          onSelect();
        }}
      >
        <span className="place-sidebar-main">
          {place.isCurrentLocation && <LocationArrow className="place-sidebar-loc" />}
          <span className="place-sidebar-name">{place.name}</span>
        </span>{" "}
        <span className="place-sidebar-sub">{subtitle}</span>
        {current && (
          <>
            {" "}
            <ConditionIcon
              className="place-sidebar-icon"
              condition={current.condition}
              isDaylight={current.isDaylight}
              size={40}
            />
          </>
        )}
        {current?.temperature !== undefined && (
          <>
            {" "}
            <span className="place-sidebar-temp">{format.degrees(current.temperature)}</span>
          </>
        )}{" "}
        <WarningPill place={place} />
      </button>
    </li>
  );
}

export function PlaceSidebar({ activeView, onSelectPlace, onAddPlace, onOpenSettings }: PlaceNavigationProps) {
  const { t } = useTranslation();
  const { places, lastViewedPlaceId } = usePlaces();
  const listRef = useRef<HTMLUListElement | null>(null);
  const activeId = places.some((place) => place.id === lastViewedPlaceId) ? lastViewedPlaceId : places[0]?.id;
  const drag = usePlaceDragReorder();
  const reorder = usePlaceKeyboardReorder(places, SIDEBAR_KEYS);

  function selectAndFocus(place: Place) {
    onSelectPlace(place);
    listRef.current?.querySelector<HTMLElement>(`[data-place-id="${CSS.escape(place.id)}"]`)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    if (reorder.onReorderKey(event)) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const focusedId = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-place-id]")?.dataset.placeId;
    const index = places.findIndex((place) => place.id === (focusedId ?? activeId));
    if (index === -1) return;
    let next: number | undefined;
    if (event.key === "ArrowDown") next = Math.min(places.length - 1, index + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = places.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    const target = places[next];
    if (target && next !== index) selectAndFocus(target);
  }

  return (
    <aside className="place-sidebar">
      <nav className="place-sidebar-nav" aria-label={t("pager.places")}>
        <ul ref={listRef} className="place-sidebar-list" onKeyDown={onKeyDown}>
          {places.map((place, index) => (
            <PlaceSidebarRow
              key={place.id}
              place={place}
              active={place.id === activeId}
              onSelect={() => onSelectPlace(place)}
              dragProps={drag.dragProps(place, index)}
              dragClassName={drag.dragClassName(place)}
              shortcutProps={reorder.shortcutProps(place)}
            />
          ))}
        </ul>
      </nav>
      <div className="place-sidebar-actions">
        <button
          type="button"
          className="place-sidebar-btn"
          aria-current={activeView === "add-place" ? "page" : undefined}
          onClick={onAddPlace}
        >
          <span aria-hidden="true">＋</span> {t("placeTabs.addPlace")}
        </button>
        <button
          type="button"
          className="place-sidebar-btn"
          aria-current={activeView === "settings" ? "page" : undefined}
          onClick={onOpenSettings}
        >
          <GearIcon />
          {t("settings.open")}
        </button>
      </div>
    </aside>
  );
}
