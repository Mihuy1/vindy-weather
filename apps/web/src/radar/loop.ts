import { onSystemThemeChange, systemTheme, type RadarLayers, type RadarMap, type RadarMapOptions, type RadarMapRenderer } from "./renderer.ts";

export const FRAME_INTERVAL_MS = 600;
export const LAST_FRAME_HOLD_TICKS = 3;

export interface RadarLoopState {
  index: number;
  count: number;
  playing: boolean;
}

export interface RadarLoop {
  attach(container: HTMLElement, options: Omit<RadarMapOptions, "theme">): () => void;
  setRadar(radar: RadarLayers): void;
  play(): void;
  pause(): void;
  select(index: number): void;
  recenter(): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): RadarLoopState;
}

export function createRadarLoop(renderer: RadarMapRenderer): RadarLoop {
  let state: RadarLoopState = { index: -1, count: 0, playing: false };
  let map: RadarMap | undefined;
  let radar: RadarLayers | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let held = 0;
  const listeners = new Set<() => void>();

  function update(next: RadarLoopState) {
    const frameChanged = next.index !== state.index;
    state = next;
    if (frameChanged) map?.showFrame(state.index);
    for (const listener of [...listeners]) listener();
  }

  function stopTimer() {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    held = 0;
  }

  function tick() {
    if (state.index < state.count - 1) {
      update({ ...state, index: state.index + 1 });
      return;
    }
    if (held < LAST_FRAME_HOLD_TICKS - 1) {
      held += 1;
      return;
    }
    held = 0;
    update({ ...state, index: 0 });
  }

  function pause() {
    stopTimer();
    if (state.playing) update({ ...state, playing: false });
  }

  return {
    attach(container, options) {
      const created = renderer(container, { ...options, theme: systemTheme() });
      map = created;
      if (radar) created.setRadar(radar);
      if (state.playing) created.preload();
      if (state.index >= 0) created.showFrame(state.index);
      const stopTheme = onSystemThemeChange((theme) => created.setTheme(theme));
      return () => {
        stopTheme();
        pause();
        created.destroy();
        if (map === created) map = undefined;
      };
    },
    setRadar(next) {
      radar = next;
      map?.setRadar(next);
      const count = next.frames.length;
      const index = state.playing ? Math.min(Math.max(state.index, 0), count - 1) : count - 1;
      if (count < 2) stopTimer();
      update({ index, count, playing: state.playing && count >= 2 });
    },
    play() {
      if (state.playing || state.count < 2) return;
      const index = state.index >= state.count - 1 ? 0 : state.index;
      map?.preload();
      update({ ...state, index, playing: true });
      timer = setInterval(tick, FRAME_INTERVAL_MS);
    },
    pause,
    select(index) {
      if (state.count === 0) return;
      stopTimer();
      update({ ...state, index: Math.min(Math.max(Math.round(index), 0), state.count - 1), playing: false });
    },
    recenter() {
      map?.recenter();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
  };
}
