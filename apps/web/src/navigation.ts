export type Screen =
  | { name: "places" }
  | { name: "settings" }
  | { name: "add-place" }
  | { name: "language" }
  | { name: "attributions" }
  | { name: "source-picker"; placeId: string }
  | { name: "warning"; placeId: string; warningId: string }
  | { name: "radar"; placeId: string };

export interface Navigation {
  getSnapshot(): Screen;
  subscribe(listener: () => void): () => void;
  push(screen: Screen): void;
  replace(screen: Screen): void;
  back(): void;
  closeAll(): void;
}

const STATE_KEY = "vindyScreen";
const DEPTH_KEY = "vindyDepth";
const PLACES_SCREEN: Screen = { name: "places" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readDepth(state: unknown): number {
  if (!isRecord(state)) return 0;
  const candidate = state[DEPTH_KEY];
  return typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 0 ? candidate : 0;
}

function readScreen(state: unknown): Screen {
  if (!isRecord(state)) return PLACES_SCREEN;
  const candidate = state[STATE_KEY];
  if (!isRecord(candidate)) return PLACES_SCREEN;
  if (candidate.name === "settings") return { name: "settings" };
  if (candidate.name === "add-place") return { name: "add-place" };
  if (candidate.name === "language") return { name: "language" };
  if (candidate.name === "attributions") return { name: "attributions" };
  if (candidate.name === "source-picker" && typeof candidate.placeId === "string" && candidate.placeId.length > 0) {
    return { name: "source-picker", placeId: candidate.placeId };
  }
  if (candidate.name === "radar" && typeof candidate.placeId === "string" && candidate.placeId.length > 0) {
    return { name: "radar", placeId: candidate.placeId };
  }
  if (
    candidate.name === "warning" &&
    typeof candidate.placeId === "string" &&
    candidate.placeId.length > 0 &&
    typeof candidate.warningId === "string" &&
    candidate.warningId.length > 0
  ) {
    return { name: "warning", placeId: candidate.placeId, warningId: candidate.warningId };
  }
  return PLACES_SCREEN;
}

function sameScreen(a: Screen, b: Screen): boolean {
  if (a.name !== b.name) return false;
  if (a.name === "source-picker" && b.name === "source-picker") return a.placeId === b.placeId;
  if (a.name === "radar" && b.name === "radar") return a.placeId === b.placeId;
  if (a.name === "warning" && b.name === "warning") return a.placeId === b.placeId && a.warningId === b.warningId;
  return true;
}

export function createHistoryNavigation(target: Window = window): Navigation {
  let current: Screen = readScreen(target.history.state);
  let depth = readDepth(target.history.state);
  let pendingReplace: Screen | null = null;
  const listeners = new Set<() => void>();

  function notify() {
    for (const listener of listeners) listener();
  }

  function onPopState() {
    const nextDepth = readDepth(target.history.state);
    if (nextDepth > depth) {
      target.history.go(depth - nextDepth);
      return;
    }
    depth = nextDepth;
    if (pendingReplace) {
      const next = pendingReplace;
      pendingReplace = null;
      target.history.replaceState({ [STATE_KEY]: next, [DEPTH_KEY]: depth }, "");
      if (sameScreen(current, next)) return;
      current = next;
      notify();
      return;
    }
    const next = readScreen(target.history.state);
    if (sameScreen(current, next)) return;
    current = next;
    notify();
  }

  return {
    getSnapshot: () => current,
    subscribe(listener) {
      if (listeners.size === 0) target.addEventListener("popstate", onPopState);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) target.removeEventListener("popstate", onPopState);
      };
    },
    push(screen) {
      if (sameScreen(current, screen)) return;
      pendingReplace = null;
      current = screen;
      depth += 1;
      target.history.pushState({ [STATE_KEY]: screen, [DEPTH_KEY]: depth }, "");
      notify();
    },
    replace(screen) {
      if (depth > 1) {
        pendingReplace = screen;
        target.history.go(1 - depth);
        return;
      }
      pendingReplace = null;
      current = screen;
      target.history.replaceState({ [STATE_KEY]: screen, [DEPTH_KEY]: depth }, "");
      notify();
    },
    back() {
      pendingReplace = null;
      if (current.name === "places") return;
      if (depth > 0) {
        target.history.back();
        return;
      }
      current = PLACES_SCREEN;
      target.history.replaceState({ [STATE_KEY]: PLACES_SCREEN, [DEPTH_KEY]: 0 }, "");
      notify();
    },
    closeAll() {
      pendingReplace = null;
      if (depth > 0) {
        target.history.go(-depth);
        return;
      }
      if (current.name === "places") return;
      current = PLACES_SCREEN;
      target.history.replaceState({ [STATE_KEY]: PLACES_SCREEN, [DEPTH_KEY]: 0 }, "");
      notify();
    },
  };
}
