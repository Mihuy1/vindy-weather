import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, usePlaces, useServices } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { ConditionIcon } from "../components/ConditionIcon.tsx";
import { GearIcon } from "../components/GearIcon.tsx";
import {
  focusOnClick,
  TAB_KEYS,
  usePlaceDragReorder,
  usePlaceKeyboardReorder,
  type PlaceShortcutProps,
} from "../components/placeReorder.ts";
import { LocationArrow } from "../components/UseMyLocation.tsx";
import { currentWarnings } from "../components/WarningPill.tsx";
import { forecastQuery, warningsQuery } from "../query.ts";
import type { Place } from "../store/places.ts";

export const PLACE_PANEL_ID = "place-panel";

export function placeTabId(placeId: string): string {
  return `place-tab-${placeId}`;
}

export interface PlaceNavigationProps {
  activeView: "place" | "add-place" | "settings" | "other";
  onSelectPlace: (place: Place) => void;
  onAddPlace: () => void;
  onOpenSettings: () => void;
}

interface Overflow {
  start: boolean;
  end: boolean;
}

const NO_OVERFLOW: Overflow = { start: false, end: false };
const SCROLL_STEP = 0.8;

interface PlaceTabProps {
  place: Place;
  active: boolean;
  controlsPanel: boolean;
  shortcutProps: PlaceShortcutProps;
  onSelect: () => void;
}

function PlaceTab({ place, active, controlsPanel, shortcutProps, onSelect }: PlaceTabProps) {
  const { t } = useTranslation();
  const { api, now } = useServices();
  const format = useFormatter();
  const clock = useMinuteClock();
  const { data: forecast } = useQuery(forecastQuery(api, now, place));
  const { data: warningsData } = useQuery(warningsQuery(api, now, place));
  const warnings = currentWarnings(warningsData, clock);
  const current = forecast?.current;

  const scrollIntoView = useCallback(
    (node: HTMLButtonElement | null) => {
      if (node && active) node.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    [active],
  );

  const label = [
    place.isCurrentLocation ? t("pager.currentLocation", { name: place.name }) : place.name,
    current && t(`conditions.${current.condition}`),
    current?.temperature !== undefined && format.temperature(current.temperature),
    warnings && t(`warnings.level.${warnings.level}`),
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <button
      ref={scrollIntoView}
      type="button"
      role="tab"
      id={placeTabId(place.id)}
      className="place-tab"
      data-place-id={place.id}
      aria-label={label}
      aria-selected={active}
      aria-controls={controlsPanel ? PLACE_PANEL_ID : undefined}
      tabIndex={active ? 0 : -1}
      {...shortcutProps}
      onClick={(event) => {
        focusOnClick(event);
        onSelect();
      }}
    >
      {place.isCurrentLocation && <LocationArrow className="place-tab-loc" />}
      <span className="place-tab-name">{place.name}</span>
      {current && (
        <ConditionIcon
          className="place-tab-icon"
          condition={current.condition}
          isDaylight={current.isDaylight}
          size={32}
        />
      )}
      {current?.temperature !== undefined && <b className="place-tab-temp">{format.degrees(current.temperature)}</b>}
      {warnings && <span className="place-tab-dot" data-warning-level={warnings.level} aria-hidden="true" />}
    </button>
  );
}

export function PlaceTabs({ activeView, onSelectPlace, onAddPlace, onOpenSettings }: PlaceNavigationProps) {
  const { t } = useTranslation();
  const { places, lastViewedPlaceId } = usePlaces();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState<Overflow>(NO_OVERFLOW);
  const activeId = places.some((place) => place.id === lastViewedPlaceId) ? lastViewedPlaceId : places[0]?.id;
  const drag = usePlaceDragReorder();
  const reorder = usePlaceKeyboardReorder(places, TAB_KEYS);

  const watchOverflow = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    scrollerRef.current = node;
    function update() {
      if (!node) return;
      const start = node.scrollLeft > 1;
      const end = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
      setOverflow((previous) => (previous.start === start && previous.end === end ? previous : { start, end }));
    }
    update();
    node.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : undefined;
    observer?.observe(node);
    if (node.firstElementChild) observer?.observe(node.firstElementChild);
    return () => {
      node.removeEventListener("scroll", update);
      observer?.disconnect();
      scrollerRef.current = null;
    };
  }, []);

  function scrollBy(direction: -1 | 1) {
    const node = scrollerRef.current;
    if (!node) return;
    node.scrollBy({ left: direction * node.clientWidth * SCROLL_STEP, behavior: "smooth" });
  }

  function selectAndFocus(place: Place) {
    onSelectPlace(place);
    scrollerRef.current?.querySelector<HTMLElement>(`#${CSS.escape(placeTabId(place.id))}`)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (reorder.onReorderKey(event)) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const focusedId = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-place-id]")?.dataset.placeId;
    const index = places.findIndex((place) => place.id === (focusedId ?? activeId));
    if (index === -1) return;
    let next: number | undefined;
    if (event.key === "ArrowRight") next = Math.min(places.length - 1, index + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = places.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    const target = places[next];
    if (target && next !== index) selectAndFocus(target);
  }

  return (
    <nav className="place-nav" aria-label={t("pager.places")}>
      <div
        className="place-tabs-area"
        data-overflow-start={overflow.start || undefined}
        data-overflow-end={overflow.end || undefined}
      >
        {overflow.start && (
          <button
            type="button"
            className="place-tabs-scroll place-tabs-scroll-back"
            tabIndex={-1}
            aria-label={t("placeTabs.scrollBack")}
            onClick={() => scrollBy(-1)}
          >
            ‹
          </button>
        )}
        <div className="place-tabs-scroller" ref={watchOverflow}>
          <div className="place-tabs" role="tablist" aria-label={t("pager.places")} onKeyDown={onKeyDown}>
            {places.map((place, index) => (
              <div
                key={place.id}
                role="none"
                className={`place-tab-slot ${drag.dragClassName(place)}`.trimEnd()}
                {...drag.dragProps(place, index)}
              >
                <PlaceTab
                  place={place}
                  active={place.id === activeId}
                  controlsPanel={place.id === activeId && activeView === "place"}
                  shortcutProps={reorder.shortcutProps(place)}
                  onSelect={() => onSelectPlace(place)}
                />
              </div>
            ))}
          </div>
        </div>
        {overflow.end && (
          <button
            type="button"
            className="place-tabs-scroll place-tabs-scroll-forward"
            tabIndex={-1}
            aria-label={t("placeTabs.scrollForward")}
            onClick={() => scrollBy(1)}
          >
            ›
          </button>
        )}
      </div>
      <div className="place-nav-actions">
        <button
          type="button"
          className="place-nav-btn"
          aria-current={activeView === "add-place" ? "page" : undefined}
          onClick={onAddPlace}
        >
          <span aria-hidden="true">＋</span> {t("placeTabs.addPlace")}
        </button>
        <button
          type="button"
          className="place-nav-btn"
          aria-current={activeView === "settings" ? "page" : undefined}
          onClick={onOpenSettings}
        >
          <GearIcon />
          {t("settings.open")}
        </button>
      </div>
    </nav>
  );
}
