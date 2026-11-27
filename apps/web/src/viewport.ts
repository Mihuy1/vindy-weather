import { useSyncExternalStore } from "react";

export const LARGER_SCREEN_MIN_WIDTH_PX = 1024;
const LARGER_SCREEN_QUERY = `(min-width: ${LARGER_SCREEN_MIN_WIDTH_PX}px)`;

function largerScreenQuery(): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(LARGER_SCREEN_QUERY) : undefined;
}

function subscribe(onChange: () => void): () => void {
  const query = largerScreenQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

function getSnapshot(): boolean {
  return largerScreenQuery()?.matches ?? false;
}

export function useLargerScreen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
