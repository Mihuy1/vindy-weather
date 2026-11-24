import { useSyncExternalStore } from "react";
import { useServices } from "./AppContext.tsx";

export const CLOCK_TICK_MS = 30_000;
const MINUTE_MS = 60_000;

function subscribe(onTick: () => void): () => void {
  const interval = setInterval(onTick, CLOCK_TICK_MS);
  globalThis.addEventListener?.("focus", onTick);
  globalThis.document?.addEventListener("visibilitychange", onTick);
  return () => {
    clearInterval(interval);
    globalThis.removeEventListener?.("focus", onTick);
    globalThis.document?.removeEventListener("visibilitychange", onTick);
  };
}

export function useMinuteClock(): Date {
  const { now } = useServices();
  useSyncExternalStore(subscribe, () => Math.floor(now().getTime() / MINUTE_MS));
  return now();
}
