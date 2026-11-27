import { useState, type DragEvent, type MouseEvent } from "react";
import { useServices } from "../AppContext.tsx";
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

export function focusOnClick(event: MouseEvent<HTMLElement>) {
  event.currentTarget.focus({ preventScroll: true });
}
