import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapTheme, RadarLayers, RadarMap, RadarMapOptions, RadarMapRenderer } from "./renderer.ts";

export const MAP_STYLES: Readonly<Record<MapTheme, string>> = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

const RADAR_OPACITY = 0.75;
const LAYER_PREFIX = "radar:";
const MAX_PIXEL_RATIO = 2;

function layerId(time: string): string {
  return `${LAYER_PREFIX}${time}`;
}

function markerElement(): HTMLElement {
  const element = document.createElement("div");
  element.className = "radar-marker";
  element.setAttribute("aria-hidden", "true");
  return element;
}

function stillElement(image: HTMLImageElement): HTMLElement {
  const element = document.createElement("div");
  element.className = "radar-still";
  element.append(image, markerElement());
  return element;
}

function sameFrames(a: RadarLayers, b: RadarLayers): boolean {
  return (
    a.tileSize === b.tileSize &&
    a.frames.length === b.frames.length &&
    a.frames.every((frame, index) => frame.urlTemplate === b.frames[index]?.urlTemplate)
  );
}

export const maplibreRadarMap: RadarMapRenderer = (container: HTMLElement, options: RadarMapOptions): RadarMap => {
  let map: MapLibreMap | undefined;
  let loading = false;
  let destroyed = false;
  let still: HTMLElement | undefined;
  let stillUrl: string | undefined;
  let generation = 0;
  let requested = -1;
  let capturing = false;
  let styleReady = false;
  let radar: RadarLayers | undefined;
  let active = -1;
  let preloaded = false;
  let visibleId: string | undefined;
  let theme = options.theme;
  const added = new Set<string>();

  function activeId(): string | undefined {
    const frame = radar?.frames[active];
    return frame ? layerId(frame.time) : undefined;
  }

  function wantedUrls(): Map<string, string> {
    const urls = new Map<string, string>();
    if (!radar) return urls;
    const frames = new Map(radar.frames.map((frame) => [layerId(frame.time), frame.urlTemplate]));
    if (preloaded) return frames;
    for (const id of [visibleId, activeId()]) {
      const url = id && frames.get(id);
      if (id && url) urls.set(id, url);
    }
    return urls;
  }

  function firstLabelLayer(target: MapLibreMap): string | undefined {
    const layers = target.getStyle().layers.filter((layer) => !layer.id.startsWith(LAYER_PREFIX));
    const lastShape = layers.findLastIndex((layer) => layer.type !== "symbol");
    return layers[lastShape + 1]?.id;
  }

  function removeUnwanted(target: MapLibreMap, wanted: Map<string, string>) {
    for (const id of [...added]) {
      if (wanted.has(id)) continue;
      if (target.getLayer(id)) target.removeLayer(id);
      if (target.getSource(id)) target.removeSource(id);
      added.delete(id);
    }
  }

  function nextVisible(target: MapLibreMap): string | undefined {
    const shown = activeId();
    if (shown && added.has(shown) && target.isSourceLoaded(shown)) return shown;
    if (visibleId && added.has(visibleId)) return visibleId;
    return shown;
  }

  function applyOpacity() {
    if (!map || !styleReady) return;
    const target = map;
    const next = nextVisible(target);
    const changed = next !== visibleId;
    visibleId = next;
    for (const id of added) target.setPaintProperty(id, "raster-opacity", id === visibleId ? RADAR_OPACITY : 0);
    if (changed && !preloaded) removeUnwanted(target, wantedUrls());
  }

  function syncLayers() {
    if (!map || !styleReady || !radar) return;
    const target = map;
    const tileSize = radar.tileSize;
    const wanted = wantedUrls();
    removeUnwanted(target, wanted);
    const beforeId = firstLabelLayer(target);
    for (const [id, url] of wanted) {
      if (added.has(id)) continue;
      target.addSource(id, { type: "raster", tiles: [url], tileSize });
      target.addLayer(
        {
          id,
          type: "raster",
          source: id,
          paint: {
            "raster-opacity": 0,
            "raster-opacity-transition": { duration: 0, delay: 0 },
            "raster-fade-duration": 0,
          },
        },
        beforeId,
      );
      added.add(id);
    }
    applyOpacity();
  }

  function clearStill() {
    still?.remove();
    still = undefined;
    if (stillUrl) URL.revokeObjectURL(stillUrl);
    stillUrl = undefined;
  }

  function releaseMap() {
    map?.remove();
    map = undefined;
    styleReady = false;
    visibleId = undefined;
    added.clear();
  }

  function basemapLoaded(target: MapLibreMap): boolean {
    return Object.keys(target.getStyle().sources).every((id) => id.startsWith(LAYER_PREFIX) || target.isSourceLoaded(id));
  }

  async function showStill(blob: Blob, captured: number) {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.alt = "";
    image.src = url;
    const decoded = await image.decode().then(
      () => true,
      () => false,
    );
    if (!decoded || captured !== generation || destroyed || !map) {
      URL.revokeObjectURL(url);
      return;
    }
    clearStill();
    still = stillElement(image);
    stillUrl = url;
    container.append(still);
    releaseMap();
  }

  function stillReady(): boolean {
    return !options.interactive && !preloaded && styleReady && visibleId !== undefined && visibleId === activeId();
  }

  function requestStill(target: MapLibreMap) {
    if (requested === generation || !stillReady()) return;
    requested = generation;
    capturing = true;
    target.triggerRepaint();
  }

  function captureStill(target: MapLibreMap) {
    if (!capturing) return;
    capturing = false;
    if (requested !== generation || !stillReady()) return;
    const captured = generation;
    try {
      target.getCanvas().toBlob((blob) => {
        if (blob) void showStill(blob, captured);
      }, "image/webp");
    } catch {
      return;
    }
  }

  function wake() {
    generation += 1;
    if (map || loading || destroyed) return;
    loading = true;
    void load()
      .catch(() => undefined)
      .finally(() => {
        loading = false;
      });
  }

  async function load() {
    const [maplibre, worker] = await Promise.all([
      import("maplibre-gl"),
      import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
      import("maplibre-gl/dist/maplibre-gl.css"),
    ]);
    if (destroyed) return;
    maplibre.setWorkerUrl(worker.default);
    const created = new maplibre.Map({
      container,
      style: MAP_STYLES[theme],
      center: [options.center.lon, options.center.lat],
      zoom: options.zoom,
      interactive: options.interactive,
      pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
      maxTileCacheZoomLevels: 1,
      fadeDuration: 0,
      renderWorldCopies: false,
      maxPitch: 0,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    created.touchZoomRotate.disableRotation();
    created.on("style.load", () => {
      styleReady = true;
      added.clear();
      visibleId = undefined;
      syncLayers();
    });
    created.on("sourcedata", (event) => {
      if (event.sourceId !== visibleId && event.sourceId === activeId()) applyOpacity();
    });
    created.on("render", () => {
      captureStill(created);
      if (still && preloaded && styleReady && visibleId && created.isSourceLoaded(visibleId) && basemapLoaded(created)) clearStill();
    });
    created.on("idle", () => requestStill(created));
    new maplibre.Marker({ element: markerElement() })
      .setLngLat([options.center.lon, options.center.lat])
      .addTo(created);
    map = created;
  }

  wake();

  return {
    setRadar(next) {
      const unchanged = radar !== undefined && sameFrames(radar, next);
      radar = next;
      if (unchanged) return;
      wake();
      syncLayers();
    },
    showFrame(index) {
      if (index === active) return;
      active = index;
      wake();
      if (preloaded) applyOpacity();
      else syncLayers();
    },
    preload() {
      if (preloaded) return;
      preloaded = true;
      wake();
      syncLayers();
    },
    setTheme(next) {
      if (next === theme) return;
      theme = next;
      wake();
      if (!map) return;
      styleReady = false;
      map.setStyle(MAP_STYLES[next], { diff: false });
    },
    recenter() {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      map?.easeTo({
        center: [options.center.lon, options.center.lat],
        zoom: options.zoom,
        duration: reduced ? 0 : undefined,
      });
    },
    destroy() {
      destroyed = true;
      clearStill();
      releaseMap();
    },
  };
};
