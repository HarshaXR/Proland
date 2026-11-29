import { useEffect, useState } from "react";

import type { Action, AppState } from "./types";

/** The app state the main process broadcasts, or null until the first one arrives. */
export const useAppState = (): AppState | null => {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    let live = true;
    window.proland.getState().then((s) => live && setState(s));
    const off = window.proland.onState(setState);
    return () => {
      live = false;
      off();
    };
  }, []);
  return state;
};

export const dispatch = (action: Action) => window.proland.dispatch(action);

export const formatDuration = (ms: number) => {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
};

export const formatAlarmTime = (hour: number, minute: number) => {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

/** Where the media is now, from the last report. */
export const mediaPositionAt = (m: { playing: boolean; position: number; updated: number; duration: number }, now: number) => {
  const pos = m.playing ? m.position + (now - m.updated) : m.position;
  return Math.max(0, m.duration > 0 ? Math.min(pos, m.duration) : pos);
};
