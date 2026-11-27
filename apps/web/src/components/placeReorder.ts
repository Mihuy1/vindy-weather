import { useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { useServices } from "../AppContext.tsx";
import { isApplePlatform } from "../platform.ts";
import type { Place } from "../store/places.ts";

export interface PlaceDragProps {
  draggable: boolean;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragOver?: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: (event: DragEvent<HTMLElement>) => void;
  onDrop?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}

export interface PlaceDragReorder {
  dragProps(place: Place, index: number): PlaceDragProps;
  dragClassName(place: Place): string;
}

export function usePlaceDragReorder(): PlaceDragReorder {
  const { places: placesStore } = useServices();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  function reset() {
    setDraggedId(null);
    setDropTargetId(null);
  }

  return {
    dragProps(place, index) {
      const onDragLeave = (event: DragEvent<HTMLElement>) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        if (dropTargetId === place.id) setDropTargetId(null);
      };
      if (place.isCurrentLocation) return { draggable: false, onDragLeave, onDragEnd: reset };
      return {
        draggable: true,
        onDragStart(event) {
          setDraggedId(place.id);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", place.id);
        },
        onDragOver(event) {
          if (!draggedId || draggedId === place.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDropTargetId(place.id);
        },
        onDragLeave,
        onDrop(event) {
          event.preventDefault();
          const sourceId = draggedId ?? event.dataTransfer.getData("text/plain");
          if (sourceId) placesStore.movePlace(sourceId, index);
          reset();
        },
        onDragEnd: reset,
      };
    },
    dragClassName(place) {
      const classes = [];
      if (draggedId === place.id) classes.push("dragging");
      if (dropTargetId === place.id && draggedId !== place.id) classes.push("drop-target");
      return classes.join(" ");
    },
  };
}

export interface PlaceKeys {
  previous: "ArrowLeft" | "ArrowUp";
  next: "ArrowRight" | "ArrowDown";
  arrows: string;
}

export const TAB_KEYS: PlaceKeys = { previous: "ArrowLeft", next: "ArrowRight", arrows: "← →" };
export const SIDEBAR_KEYS: PlaceKeys = { previous: "ArrowUp", next: "ArrowDown", arrows: "↑ ↓" };

export function useReorderModifierLabel(): string {
  const { t } = useTranslation();
  return isApplePlatform() ? t("placeReorder.optionKey") : t("placeReorder.altKey");
}

export interface PlaceShortcutProps {
  "aria-keyshortcuts"?: string;
  title?: string;
}

export interface PlaceKeyboardReorder {
  onReorderKey(event: KeyboardEvent<HTMLElement>): boolean;
  shortcutProps(place: Place): PlaceShortcutProps;
}

export function usePlaceKeyboardReorder(places: readonly Place[], keys: PlaceKeys): PlaceKeyboardReorder {
  const { t } = useTranslation();
  const { places: placesStore } = useServices();
  const modifier = useReorderModifierLabel();
  const shortcuts = `Alt+${keys.previous} Alt+${keys.next}`;
  const hint = t("placeReorder.hint", { key: modifier, arrows: keys.arrows });

  return {
    onReorderKey(event) {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      const delta = event.key === keys.previous ? -1 : event.key === keys.next ? 1 : 0;
      if (delta === 0) return false;
      event.preventDefault();
      const id = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-place-id]")?.dataset.placeId;
      const index = places.findIndex((place) => place.id === id);
      if (!id || index === -1) return true;
      const container = event.currentTarget;
      flushSync(() => placesStore.movePlace(id, index + delta));
      container.querySelector<HTMLElement>(`[data-place-id="${CSS.escape(id)}"]`)?.focus();
      return true;
    },
    shortcutProps(place) {
      if (place.isCurrentLocation) return {};
      return { "aria-keyshortcuts": shortcuts, title: hint };
    },
  };
}

export function focusOnClick(event: MouseEvent<HTMLElement>) {
  event.currentTarget.focus({ preventScroll: true });
}
