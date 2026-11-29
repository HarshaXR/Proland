import { useEffect, useSyncExternalStore } from "react";

import { useIslandActions } from "@/lib/island";

/** Upward travel, in wheel delta, at which the island has shrunk all it will and closes on release. */
const FULL = 220;
/** Share of `FULL` past which letting go closes the island; short of it, it springs back. */
const CLOSE_AT = 0.42;
/** Quiet after the last wheel event that ends the swipe. */
const END_MS = 140;

/** How far a two-finger swipe up has pulled the open island closed: 0 to 1, and whether it's live. */
let state = { pull: 0, live: false };
const listeners = new Set<() => void>();
const set = (next: typeof state) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useSwipeClose = () => useSyncExternalStore(subscribe, () => state, () => state);

/**
 * A two-finger swipe up on the open island closes it, following the fingers: the further the swipe,
 * the further the island shrinks toward the top. Let go past about two fifths and it closes; short
 * of that it springs back open. Lists that scroll (lyrics, the to-do list, the tray) keep their own
 * vertical scrolling.
 */
export const useSwipeToClose = () => {
  const island = useIslandActions();
  useEffect(() => {
    let travel = 0;
    let quiet = 0;
    const end = () => {
      const pull = Math.min(1, travel / FULL);
      travel = 0;
      if (pull >= CLOSE_AT) island.collapse();
      set({ pull: 0, live: false });
    };
    const onWheel = (e: WheelEvent) => {
      if (island.presentation !== "expanded") return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      if ((e.target as Element | null)?.closest?.("[data-dial], .proland-scroll, input, textarea")) return;
      // Fingers moving up scroll the page down: a positive delta. A swipe back down undoes it.
      travel = Math.max(0, travel + e.deltaY);
      window.clearTimeout(quiet);
      quiet = window.setTimeout(end, END_MS);
      set({ pull: Math.min(1, travel / FULL), live: true });
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.clearTimeout(quiet);
    };
  }, [island]);
};
