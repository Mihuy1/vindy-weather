import type { Coordinates, RadarFrame } from "@vindy/core";

export type MapTheme = "light" | "dark";

export interface RadarMapOptions {
  center: Coordinates;
  zoom: number;
  interactive: boolean;
  theme: MapTheme;
}

export interface RadarLayers {
  tileSize: number;
  frames: readonly RadarFrame[];
}

export interface RadarMap {
  setRadar(radar: RadarLayers): void;
  showFrame(index: number): void;
  preload(): void;
  setTheme(theme: MapTheme): void;
  recenter(): void;
  destroy(): void;
}

export type RadarMapRenderer = (container: HTMLElement, options: RadarMapOptions) => RadarMap;

const DARK_QUERY = "(prefers-color-scheme: dark)";

function darkQuery(): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : undefined;
}

export function systemTheme(): MapTheme {
  return darkQuery()?.matches ? "dark" : "light";
}

export function onSystemThemeChange(listener: (theme: MapTheme) => void): () => void {
  const query = darkQuery();
  const handle = () => listener(systemTheme());
  query?.addEventListener("change", handle);
  return () => query?.removeEventListener("change", handle);
}
