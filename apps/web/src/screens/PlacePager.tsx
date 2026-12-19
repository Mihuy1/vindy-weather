import type { Warning } from "@vindy/core";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePlaces, useServices } from "../AppContext.tsx";
import { usePlaceName } from "../placeName.ts";
import type { Place } from "../store/places.ts";
import type { ForecastWindow } from "../components/ForecastSummary.tsx";
import { GearIcon } from "../components/GearIcon.tsx";
import { PlacePage } from "./PlacePage.tsx";

export interface PlacePagerProps {
  onOpenSettings: () => void;
  onChangeSource: (place: Place) => void;
  onOpenWarning?: (place: Place, warning: Warning) => void;
  onOpenRadar?: (place: Place) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

function PlaceDot({ place, isActive, onSelect }: { place: Place; isActive: boolean; onSelect: () => void }) {
  const { t } = useTranslation();
  const placeName = usePlaceName(place);
  const label = place.isCurrentLocation ? t("pager.currentLocation", { name: placeName }) : placeName;
  return (
    <button
      type="button"
      className={isActive ? "dot-btn on" : "dot-btn"}
      aria-label={label}
      aria-current={isActive ? "true" : undefined}
      onClick={onSelect}
    >
      {place.isCurrentLocation ? (
        <svg className="loc" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M11 1L1 5.5l4.5 1.2L6.7 11z" fill="currentColor" />
        </svg>
      ) : (
        <span className="dot" aria-hidden="true" />
      )}
    </button>
  );
}

export function PlacePager({ onOpenSettings, onChangeSource, onOpenWarning, onOpenRadar }: PlacePagerProps) {
  const { t } = useTranslation();
  const { places, lastViewedPlaceId } = usePlaces();
  const { places: placesStore } = useServices();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeIndex = Math.max(
    0,
    places.findIndex((place) => place.id === lastViewedPlaceId),
  );
  const activePlace = places[activeIndex];
  const placeIdsKey = places.map((place) => place.id).join(",");
  const [summaryWindow, setSummaryWindow] = useState<{ placeId: string; window: ForecastWindow }>({
    placeId: activePlace?.id ?? "",
    window: "next-24-hours",
  });
  const activeWindow: ForecastWindow =
    activePlace && summaryWindow.placeId === activePlace.id ? summaryWindow.window : "next-24-hours";

  const goToIndex = useCallback(
    (index: number, behavior: ScrollBehavior) => {
      const { places: list, lastViewedPlaceId: savedId } = placesStore.getSnapshot();
      const target = list[index];
      if (!target) return;
      if (target.id !== savedId) setSummaryWindow({ placeId: target.id, window: "next-24-hours" });
      placesStore.openPlace(target.id);
      const container = containerRef.current;
      if (!container || container.clientWidth <= 0) return;
      const left = index * container.clientWidth;
      if (behavior === "instant" || typeof container.scrollTo !== "function") {
        container.scrollLeft = left;
      } else {
        container.scrollTo({ left, behavior });
      }
    },
    [placesStore],
  );

  const pagerRef = useCallback(
    (container: HTMLDivElement | null) => {
      if (!container) return;
      containerRef.current = container;
      const { places: list, lastViewedPlaceId: savedId } = placesStore.getSnapshot();
      const initialIndex = Math.max(
        0,
        list.findIndex((place) => place.id === savedId),
      );
      if (container.clientWidth > 0) {
        container.scrollLeft = initialIndex * container.clientWidth;
      }

      if (typeof IntersectionObserver === "undefined") {
        return () => {
          containerRef.current = null;
        };
      }

      const observer = new IntersectionObserver(
        (entries) => {
          let best: IntersectionObserverEntry | undefined;
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
              if (!best || entry.intersectionRatio > best.intersectionRatio) {
                best = entry;
              }
            }
          }
          const placeId = (best?.target as HTMLElement | undefined)?.dataset.placeId;
          if (placeId) {
            if (placeId !== placesStore.getSnapshot().lastViewedPlaceId) {
              setSummaryWindow({ placeId, window: "next-24-hours" });
            }
            placesStore.openPlace(placeId);
          }
        },
        { root: container, threshold: 0.5 },
      );

      for (const slide of container.querySelectorAll<HTMLElement>("[data-place-id]")) {
        observer.observe(slide);
      }

      return () => {
        observer.disconnect();
        containerRef.current = null;
      };
    },
    [placeIdsKey, placesStore],
  );

  const screenRef = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      function onKeyDown(event: KeyboardEvent) {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
        if (isEditableTarget(event.target)) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const { places: list, lastViewedPlaceId: savedId } = placesStore.getSnapshot();
        if (list.length <= 1) return;
        const currentIndex = Math.max(
          0,
          list.findIndex((place) => place.id === savedId),
        );
        const nextIndex =
          event.key === "ArrowRight" ? Math.min(list.length - 1, currentIndex + 1) : Math.max(0, currentIndex - 1);
        if (nextIndex === currentIndex) return;
        event.preventDefault();
        goToIndex(nextIndex, "smooth");
      }
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
    [goToIndex, placesStore],
  );

  if (!activePlace) return null;

  return (
    <main className="screen pager-screen" ref={screenRef}>
      <div className="top">
        <nav className="dots" aria-label={t("pager.places")}>
          {places.map((place, index) => (
            <PlaceDot
              key={place.id}
              place={place}
              isActive={place.id === activePlace.id}
              onSelect={() => goToIndex(index, "smooth")}
            />
          ))}
        </nav>
        <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label={t("settings.open")}>
          <GearIcon />
        </button>
      </div>
      <div className="pager" ref={pagerRef}>
        {places.map((place) => {
          const isActive = place.id === activePlace.id;
          return (
            <div
              key={place.id}
              className="pager-slide"
              data-place-id={place.id}
              aria-hidden={!isActive}
              inert={!isActive}
            >
              <PlacePage
                place={place}
                isActive={isActive}
                activeWindow={isActive ? activeWindow : "next-24-hours"}
                onWindowChange={isActive ? (window) => setSummaryWindow({ placeId: place.id, window }) : undefined}
                onChangeSource={() => onChangeSource(place)}
                onOpenWarning={onOpenWarning && ((warning) => onOpenWarning(place, warning))}
                onOpenRadar={onOpenRadar && (() => onOpenRadar(place))}
              />
            </div>
          );
        })}
      </div>
    </main>
  );
}
