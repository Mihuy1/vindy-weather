import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { usePlaces, useServices } from "../AppContext.tsx";
import type { Place } from "../store/places.ts";
import { PlacePage } from "./PlacePage.tsx";

export interface PlacePagerProps {
  onOpenSettings: () => void;
  onChangeSource: (place: Place) => void;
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

export function PlacePager({ onOpenSettings, onChangeSource }: PlacePagerProps) {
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

  const goToIndex = useCallback(
    (index: number, behavior: ScrollBehavior) => {
      const list = placesStore.getSnapshot().places;
      const target = list[index];
      if (!target) return;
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
          if (placeId) placesStore.openPlace(placeId);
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
          {places.map((place, index) => {
            const isActive = place.id === activePlace.id;
            const label = place.isCurrentLocation
              ? t("pager.currentLocation", { name: place.name })
              : place.name;
            return (
              <button
                key={place.id}
                type="button"
                className={isActive ? "dot-btn on" : "dot-btn"}
                aria-label={label}
                aria-current={isActive ? "true" : undefined}
                onClick={() => goToIndex(index, "smooth")}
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
          })}
        </nav>
        <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label={t("settings.open")}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
            <path
              d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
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
              <PlacePage place={place} onChangeSource={() => onChangeSource(place)} />
            </div>
          );
        })}
      </div>
    </main>
  );
}
