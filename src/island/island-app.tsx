import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { TimerActivity } from "@/components/islandcn/timer-activity";
import { useIslandContext } from "@/lib/island/context";
import { Island, type IslandMetricsOverrides, islandMotion, type IslandMotionOverrides, IslandProvider, useIsland } from "@/lib/island";
import type { AppState } from "@/shared/types";
import { dispatch, useAppState } from "@/shared/use-app-state";

import { HomeIsland } from "./home-island";
import { HOVER_EVENT, type IslandLayout, LayoutContext } from "./layout-context";
import { NetworkIsland } from "./network-island";
import { NotchJoin } from "./notch-join";
import { OsdIsland } from "./osd-island";
import { RingingIsland } from "./ringing-island";
import { StopwatchIsland } from "./stopwatch-island";

/**
 * The window is transparent and ignores the mouse, so clicks reach the desktop. While the cursor
 * is over something the island can be pressed on, the window takes the mouse.
 */
/** While the user has the island open, the window takes every press so one outside can close it. */
const catcher = { on: false, refresh: () => undefined as void };

const useClickThrough = () => {
  useEffect(() => {
    let hovering = false;
    let interactive = false;
    const apply = () => {
      const next = hovering || catcher.on;
      if (next === interactive) return;
      interactive = next;
      window.proland.setInteractive(next);
    };
    catcher.refresh = apply;
    const setHit = (hit: boolean) => {
      if (hit !== hovering) {
        hovering = hit;
        window.dispatchEvent(new CustomEvent(HOVER_EVENT, { detail: hit }));
      }
      apply();
    };
    const onMove = (e: MouseEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      setHit(el !== null && el !== document.body && el !== document.documentElement && el.id !== "root");
    };
    const onLeave = () => setHit(false);
    window.addEventListener("mousemove", onMove);
    document.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, []);
};

/**
 * When the user opens the island (a press, a hover, a key; not an alert), it catches the next
 * press anywhere on screen and takes the keyboard; when it closes, it lets both go again.
 */
const OutsideCatcher = () => {
  const context = useIslandContext();
  const store = context?.store;
  const reason = useSyncExternalStore(
    (cb) => store?.subscribe(cb) ?? (() => undefined),
    () => store?.getSnapshot().expanded?.reason ?? null,
    () => null,
  );
  useEffect(() => {
    catcher.on = reason === "user";
    catcher.refresh();
    if (reason === "user") window.proland.focusIsland();
    else if (reason === null) window.proland.releaseIsland();
  }, [reason]);
  return null;
};

/** A press on the desktop is a press outside the island: fold it back. */
const useCollapseOnBlur = () => {
  const island = useIsland();
  useEffect(() => window.proland.onBlur(() => island.collapse()), [island]);
};

/** Two short beeps a second while anything rings. */
const useRingSound = (active: boolean) => {
  useEffect(() => {
    if (!active) return;
    const ctx = new AudioContext();
    const beep = (at: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.25, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.18);
    };
    const burst = () => {
      const t = ctx.currentTime + 0.02;
      beep(t);
      beep(t + 0.22);
    };
    burst();
    const timer = window.setInterval(burst, 1000);
    return () => {
      window.clearInterval(timer);
      void ctx.close();
    };
  }, [active]);
};

const Activities = ({ state }: { state: AppState }) => {
  useCollapseOnBlur();
  useRingSound(state.ringing.length > 0);
  return (
    <>
      {state.timers.map((t) => (
        <TimerActivity
          key={t.id}
          id={`timer-${t.id}`}
          priority={1}
          state={t.state}
          duration={t.duration}
          label={t.label}
          onToggle={() => dispatch({ type: "timer:toggle", id: t.id })}
          onCancel={() => dispatch({ type: "timer:cancel", id: t.id })}
        />
      ))}
      {state.stopwatch ? <StopwatchIsland stopwatch={state.stopwatch} /> : null}
      <HomeIsland state={state} />
      <OsdIsland osd={state.osd} />
      <NetworkIsland net={state.net} peek={state.netPeek} />
      {state.ringing.map((r) => (
        <RingingIsland key={r.id} ringing={r} />
      ))}
    </>
  );
};

/** The transitions that open the island; the opening-speed setting scales their springs. */
const OPENING = ["expand", "pressExpand", "appearExpand"] as const;

/** Spring and timing overrides that run the opening transitions `speed` times as fast. */
const openingMotion = (speed: number): IslandMotionOverrides | undefined => {
  if (!speed || speed === 1) return undefined;
  const scale = (group: "shape" | "body" | "corner") =>
    Object.fromEntries(
      OPENING.map((k) => {
        const base = islandMotion[group][k] as { response: number; delay?: number };
        return [k, { response: base.response / speed, ...(base.delay !== undefined ? { delay: base.delay / speed } : {}) }];
      }),
    );
  return { shape: scale("shape"), body: scale("body"), corner: scale("corner") } as IslandMotionOverrides;
};

/** Expanded height cap: a little past the engine's 180, for the Agents page's reply row. */
const EXPANDED_MAX = 196;
/**
 * The engine snaps (no spring) whenever its stage width changes, so the stage is always as wide as
 * the widest page and the pages differ only in how far the expanded island is inset from its sides.
 * A change of inset (and of corner radius) is an ordinary new target, which the island springs to:
 * the Agents page morphs wider and back like any other change of size.
 */
const STAGE_WIDTH = 560;
/** The engine's own expanded width (402 wide screen, 13.83 in from each side). */
const NORMAL_EXPANDED_WIDTH = 402 - 2 * 13.83;
const NORMAL = { sideInset: (STAGE_WIDTH - NORMAL_EXPANDED_WIDTH) / 2 };
/** The wide island (Agents page): wider, taller, flatter corners. */
const WIDE = { sideInset: 14, radius: 30, maxHeight: 262 };
/** The tall island (Camera applet): the usual width, room for a 16:9 preview. */
const TALL = { ...NORMAL, maxHeight: 290 };

export const IslandApp = () => {
  const state = useAppState();
  const [layout, setLayout] = useState<IslandLayout>("normal");
  const layoutApi = useMemo(() => ({ setLayout }), []);
  useClickThrough();

  const settings = state?.settings;
  const notch = settings?.shape === "notch";
  const protrusion = settings?.notchProtrusion ?? 0;
  const metrics = useMemo<IslandMetricsOverrides>(() => {
    const expanded = layout === "wide" ? WIDE : layout === "tall" ? TALL : { ...NORMAL, maxHeight: EXPANDED_MAX };
    return {
      screen: { width: STAGE_WIDTH },
      ...(notch ? { top: protrusion } : {}),
      expanded: notch ? { ...expanded, top: protrusion } : expanded,
    };
  }, [notch, protrusion, layout]);

  const openSpeed = settings?.openSpeed ?? 1;
  const motion = useMemo(() => openingMotion(openSpeed), [openSpeed]);

  if (!state) return null;
  return (
    <LayoutContext.Provider value={layoutApi}>
      <IslandProvider metrics={metrics} motion={motion}>
        {notch ? <NotchJoin radius={state.settings.notchRadius} /> : null}
        <Island placement="viewport" label="Proland island" keyline={notch ? "off" : "auto"} />
        <OutsideCatcher />
        <Activities state={state} />
      </IslandProvider>
    </LayoutContext.Provider>
  );
};
