import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapTheme, RadarLayers, RadarMap, RadarMapOptions, RadarMapRenderer } from "./renderer.ts";

export const MAP_STYLES: Readonly<Record<MapTheme, string>> = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

const RADAR_OPACITY = 0.75;
const LAYER_PREFIX = "radar:";

function layerId(time: string): string {
  return `${LAYER_PREFIX}${time}`;
}

function markerElement(): HTMLElement {
  const element = document.createElement("div");
  element.className = "radar-marker";
  element.setAttribute("aria-hidden", "true");
  return element;
}

export const maplibreRadarMap: RadarMapRenderer = (container: HTMLElement, options: RadarMapOptions): RadarMap => {
  let map: MapLibreMap | undefined;
  let destroyed = false;
  let styleReady = false;
  let radar: RadarLayers | undefined;
  let active = -1;
  let theme = options.theme;
  const added = new Set<string>();

  function wantedIds(): string[] {
    return radar ? radar.frames.map((frame) => layerId(frame.time)) : [];
  }

  function firstLabelLayer(target: MapLibreMap): string | undefined {
    const layers = target.getStyle().layers.filter((layer) => !layer.id.startsWith(LAYER_PREFIX));
    const lastShape = layers.findLastIndex((layer) => layer.type !== "symbol");
    return layers[lastShape + 1]?.id;
  }

  function applyOpacity() {
    if (!map || !styleReady) return;
    const ids = wantedIds();
    ids.forEach((id, index) => {
      if (added.has(id)) map!.setPaintProperty(id, "raster-opacity", index === active ? RADAR_OPACITY : 0);
    });
  }

  function syncLayers() {
    if (!map || !styleReady) return;
    const target = map;
    const ids = wantedIds();
    const wanted = new Set(ids);
    for (const id of [...added]) {
      if (wanted.has(id)) continue;
      if (target.getLayer(id)) target.removeLayer(id);
      if (target.getSource(id)) target.removeSource(id);
      added.delete(id);
    }
    const beforeId = firstLabelLayer(target);
    radar?.frames.forEach((frame, index) => {
      const id = ids[index]!;
      if (added.has(id)) return;
      target.addSource(id, { type: "raster", tiles: [frame.urlTemplate], tileSize: radar!.tileSize });
      target.addLayer(
        {
          id,
          type: "raster",
          source: id,
          paint: {
            "raster-opacity": index === active ? RADAR_OPACITY : 0,
            "raster-opacity-transition": { duration: 0, delay: 0 },
            "raster-fade-duration": 0,
          },
        },
        beforeId,
      );
      added.add(id);
    });
    applyOpacity();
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
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    created.touchZoomRotate.disableRotation();
    created.on("style.load", () => {
      styleReady = true;
      added.clear();
      syncLayers();
    });
    new maplibre.Marker({ element: markerElement() })
      .setLngLat([options.center.lon, options.center.lat])
      .addTo(created);
    map = created;
  }

  void load().catch(() => undefined);

  return {
    setRadar(next) {
      radar = next;
      syncLayers();
    },
    showFrame(index) {
      active = index;
      applyOpacity();
    },
    setTheme(next) {
      if (next === theme) return;
      theme = next;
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
      map?.remove();
      map = undefined;
    },
  };
};
