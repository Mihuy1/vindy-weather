import { useCallback, useRef, type PointerEvent } from "react";

const TOUCH_INTENT_THRESHOLD_PX = 6;

export interface ChartScrub {
  start: (event: PointerEvent<Element>) => void;
  stop: () => void;
  isActive: () => boolean;
}

export function useChartScrub(onScrub: (clientX: number) => void): ChartScrub {
  const cleanupRef = useRef<(() => void) | null>(null);
  const stop = useCallback(() => cleanupRef.current?.(), []);
  const isActive = useCallback(() => cleanupRef.current !== null, []);

  function start(event: PointerEvent<Element>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    stop();

    const pointerId = event.pointerId;
    const isMouse = event.pointerType === "mouse";
    const startX = event.clientX;
    const startY = event.clientY;
    let engaged = isMouse;
    let cancelled = false;

    if (isMouse) onScrub(event.clientX);

    const onWindowMove = (moveEvent: globalThis.PointerEvent) => {
      if (moveEvent.pointerId !== pointerId || cancelled) return;
      if (!engaged) {
        const dx = Math.abs(moveEvent.clientX - startX);
        const dy = Math.abs(moveEvent.clientY - startY);
        if (Math.max(dx, dy) < TOUCH_INTENT_THRESHOLD_PX) return;
        if (dy > dx) {
          cancelled = true;
          return;
        }
        engaged = true;
      }
      moveEvent.preventDefault();
      onScrub(moveEvent.clientX);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onWindowMove);
      window.removeEventListener("pointerup", onWindowEnd);
      window.removeEventListener("pointercancel", onWindowEnd);
      cleanupRef.current = null;
    };

    const onWindowEnd = (endEvent: globalThis.PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return;
      cleanup();
      if (!isMouse && !engaged && !cancelled && endEvent.type === "pointerup") {
        onScrub(endEvent.clientX);
      }
    };

    cleanupRef.current = cleanup;
    window.addEventListener("pointermove", onWindowMove, { passive: false });
    window.addEventListener("pointerup", onWindowEnd);
    window.addEventListener("pointercancel", onWindowEnd);
  }

  return { start, stop, isActive };
}
