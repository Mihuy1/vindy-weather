import { useMemo } from "react";

export const PULL_THRESHOLD_PX = 70;
const RESISTANCE_PX = 160;
const HOLD_MS = 350;
const SETTLE_MS = 300;

interface Gesture {
  x: number;
  y: number;
  vertical: boolean | undefined;
  pulled: number;
}

function resisted(distance: number): number {
  return distance / (1 + distance / RESISTANCE_PX);
}

interface Parts {
  icon: HTMLElement;
  glyph: HTMLElement;
  track: HTMLElement;
}

function parts(element: HTMLElement): Parts | null {
  const icon = element.querySelector<HTMLElement>(".pull");
  const glyph = icon?.querySelector<HTMLElement>("span");
  const track = element.querySelector<HTMLElement>(".pull-track");
  return icon && glyph && track ? { icon, glyph, track } : null;
}

function show({ icon, glyph, track }: Parts, distance: number) {
  const offset = resisted(distance);
  const progress = Math.min(distance / PULL_THRESHOLD_PX, 1);
  track.style.transform = `translateY(${offset}px)`;
  icon.style.transform = `translateY(${offset - 44}px)`;
  icon.style.opacity = String(progress);
  glyph.style.transform = `rotate(${progress * 360}deg)`;
}

function hide(element: HTMLElement, found: Parts | null) {
  delete element.dataset.pulling;
  if (!found) return;
  for (const part of [found.icon, found.track]) {
    part.style.removeProperty("transform");
    part.style.removeProperty("opacity");
  }
}

function afterNextPaint(callback: () => void) {
  requestAnimationFrame(() => requestAnimationFrame(callback));
}

function isBusy(element: HTMLElement): boolean {
  return "refreshing" in element.dataset || "settling" in element.dataset;
}

function pullToRefresh(onRefresh: () => Promise<unknown>) {
  return (element: HTMLElement) => {
    let gesture: Gesture | null = null;
    let found: Parts | null = null;

    function refresh() {
      element.dataset.refreshing = "";
      hide(element, found);
      setTimeout(() => {
        void onRefresh().finally(() =>
          afterNextPaint(() => {
            delete element.dataset.refreshing;
            element.dataset.settling = "";
            setTimeout(() => delete element.dataset.settling, SETTLE_MS);
          }),
        );
      }, HOLD_MS);
    }

    function start(event: TouchEvent) {
      if (event.target instanceof Element && event.target.closest("dialog[open]")) {
        gesture = null;
        return;
      }
      const touch = event.touches[0];
      gesture =
        event.touches.length === 1 && touch && element.scrollTop <= 0 && !isBusy(element)
          ? { x: touch.clientX, y: touch.clientY, vertical: undefined, pulled: 0 }
          : null;
    }

    function move(event: TouchEvent) {
      const touch = event.touches[0];
      if (!gesture || !touch) return;
      const dx = touch.clientX - gesture.x;
      const dy = touch.clientY - gesture.y;
      if (gesture.vertical === undefined) {
        if (dx === 0 && dy === 0) return;
        gesture.vertical = dy > 0 && dy > Math.abs(dx);
        if (!gesture.vertical) {
          gesture = null;
          return;
        }
        gesture.y = touch.clientY;
        found = parts(element);
        element.dataset.pulling = "";
      }
      if (event.cancelable) event.preventDefault();
      gesture.pulled = Math.max(0, touch.clientY - gesture.y);
      if (found) show(found, gesture.pulled);
    }

    function end() {
      const pulled = gesture?.vertical ? gesture.pulled : 0;
      gesture = null;
      if (pulled >= PULL_THRESHOLD_PX) refresh();
      else hide(element, found);
    }

    function cancel() {
      gesture = null;
      hide(element, found);
    }

    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end);
    element.addEventListener("touchcancel", cancel);
    return () => {
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", cancel);
    };
  };
}

export function usePullToRefresh(onRefresh: () => Promise<unknown>) {
  return useMemo(() => pullToRefresh(onRefresh), [onRefresh]);
}
