import { useRef, useState, type TouchEvent } from "react";

export const PULL_THRESHOLD_PX = 70;

export interface PullToRefresh {
  pull: number;
  handlers: {
    onTouchStart(event: TouchEvent<HTMLElement>): void;
    onTouchMove(event: TouchEvent<HTMLElement>): void;
    onTouchEnd(): void;
    onTouchCancel(): void;
  };
}

export function usePullToRefresh(onRefresh: () => void): PullToRefresh {
  const startY = useRef<number | null>(null);
  const [pull, setPull] = useState(0);

  function reset() {
    startY.current = null;
    setPull(0);
  }

  return {
    pull,
    handlers: {
      onTouchStart(event) {
        const touch = event.touches[0];
        startY.current = event.currentTarget.scrollTop <= 0 && touch ? touch.clientY : null;
      },
      onTouchMove(event) {
        const touch = event.touches[0];
        if (startY.current === null || !touch) return;
        setPull(Math.max(0, touch.clientY - startY.current));
      },
      onTouchEnd() {
        const pulled = pull >= PULL_THRESHOLD_PX;
        reset();
        if (pulled) onRefresh();
      },
      onTouchCancel: reset,
    },
  };
}
