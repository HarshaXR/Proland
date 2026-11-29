import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { TimerActivity } from "@/components/islandcn/timer-activity";
import { useIslandContext } from "@/lib/island/context";
import { Island, type IslandMetricsOverrides, islandMotion, type IslandMotionOverrides, IslandProvider, useIsland } from "@/lib/island";
import type { AppState } from "@/shared/types";
import { dispatch, useAppState } from "@/shared/use-app-state";

import { HomeIsland } from "./home-island";
import { HOVER_EVENT, hoverTarget, type IslandLayout, LayoutContext } from "./layout-context";
import { NetworkIsland } from "./network-island";
import { NotchJoin } from "./notch-join";
import { SidePills } from "./side-pill";
import { OsdIsland } from "./osd-island";
import { RingingIsland } from "./ringing-island";
import { StopwatchIsland } from "./stopwatch-island";
import { BatteryIsland, BluetoothIsland, CapsIsland, FocusIsland } from "./live-islands";
import { TrayDropIsland, trayDrag } from "./tray-island";
import { useSwipeClose, useSwipeToClose } from "./swipe-close";
import { useExpandedId } from "./use-expanded-id";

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
      const next = hovering || catcher.on || trayDrag.active;
      if (next === interactive) return;
      interactive = next;
      window.proland.setInteractive(next);
    };
    catcher.refresh = apply;
    trayDrag.onChange = () => {
      window.proland.setDragging(trayDrag.active);
      apply();
    };
    const setHit = (hit: boolean) => {
      if (hit !== hovering) {
        hovering = hit;
        window.dispatchEvent(new CustomEvent(HOVER_EVENT, { detail: hit }));
      }
      apply();
    };
    // A file dragged towards the island: with the button held near the top centre, take the mouse
    // so Windows offers the drop to this window (it skips windows that ignore the mouse).
    const nearIsland = (e: MouseEvent) => (e.buttons & 1) === 1 && e.clientY < 150 && Math.abs(e.clientX - window.innerWidth / 2) < 280;
    const onMove = (e: MouseEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      hoverTarget.el = el;
      setHit((el !== null && el !== document.body && el !== document.documentElement && el.id !== "root") || nearIsland(e));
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

/** The island, drawn larger while it is open by the Island settings' "Opened size". */
const ScaledIsland = ({ keyline, scale }: { keyline: "off" | "auto"; scale: number }) => {
  useSwipeToClose();
  const swipe = useSwipeClose();
  const open = useExpandedId() !== null;
  const s = open ? Math.max(1, Math.min(1.6, scale)) : 1;
  // A swipe up shrinks the open island toward the top, in step with the fingers.
  const pulled = open ? s * (1 - 0.32 * swipe.pull) : s;
  return (
    <Island
      placement="viewport"
      label="Proland island"
      keyline={keyline}
      style={{
        transform: `scale(${pulled})`,
        transformOrigin: "50% 0",
        opacity: open ? 1 - 0.35 * swipe.pull : 1,
        transition: swipe.live ? "none" : "transform 420ms cubic-bezier(0.32, 0.72, 0, 1), opacity 300ms ease-out",
      }}
    />
  );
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
      {state.settings.liveNetwork === false ? null : <NetworkIsland net={state.net} peek={state.netPeek} />}
      <TrayDropIsland tray={state.tray} />
      <FocusIsland focus={state.focus} />
      {state.settings.liveCaps === false ? null : <CapsIsland caps={state.caps} />}
      {state.settings.liveBluetooth === false ? null : <BluetoothIsland bluetooth={state.bluetooth} />}
      <BatteryIsland enabled={state.settings.liveBattery !== false} />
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

/** Where opened content starts in notch style: below the notch, 36.84 pt tall, with 7 pt of air. */
const NOTCH_CONTENT_TOP = 36.84 + 7;
/** How much lower that is than the engine's own start (18.18). */
const NOTCH_CLEARANCE = NOTCH_CONTENT_TOP - 18.18;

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
const TALL = { ...NORMAL, maxHeight: 336 };

export const IslandApp = () => {
  const state = useAppState();
  const [layout, setLayout] = useState<IslandLayout>("normal");
  const layoutApi = useMemo(() => ({ setLayout }), []);
  useClickThrough();

  const settings = state?.settings;
  const notch = settings?.shape === "notch";
  const protrusion = settings?.notchProtrusion ?? 0;
  // The resting width (the sensor's width in compact too) and, for the pill, its height on screen.
  const restWidth = Math.max(60, (notch ? settings?.notchWidth : settings?.pillWidth) ?? 95);
  const top = notch ? protrusion : (settings?.pillTop ?? 14);
  const shadow = Math.max(0, Math.min(2, settings?.shadowStrength ?? 1));
  const metrics = useMemo<IslandMetricsOverrides>(() => {
    const base = layout === "wide" ? WIDE : layout === "tall" ? TALL : { ...NORMAL, maxHeight: EXPANDED_MAX };
    // In notch style the notch stays put over the top of the opened island: start the content
    // below it (its 36.84 pt height and a little air) instead of beside it, and let the island
    // grow by as much so nothing at the bottom is cut.
    const expanded = notch ? { ...base, maxHeight: base.maxHeight + NOTCH_CLEARANCE, padding: { top: NOTCH_CONTENT_TOP } } : base;
    return {
      screen: { width: STAGE_WIDTH },
      top,
      idle: { width: restWidth },
      compact: { sensorWidth: restWidth },
      // No camera to hide on a PC screen: the engine's black sensor capsule, drawn over everything,
      // only showed against the glow (and covered content at wider notch and pill widths).
      sensor: { opacity: 0 },
      // The opened island's shadow, scaled from its usual 0.3533 by the Shadow setting.
      expanded: { ...expanded, top, shadow: { opacity: 0.3533 * shadow } },
    };
  }, [top, restWidth, layout, shadow, notch]);

  const openSpeed = settings?.openSpeed ?? 1;
  const motion = useMemo(() => openingMotion(openSpeed), [openSpeed]);

  if (!state) return null;
  return (
    <LayoutContext.Provider value={layoutApi}>
      <IslandProvider metrics={metrics} motion={motion}>
        {notch ? <NotchJoin radius={state.settings.notchRadius} /> : null}
        <SidePills />
        <ScaledIsland keyline={notch ? "off" : "auto"} scale={state.settings.expandedScale ?? 1} />
        <OutsideCatcher />
        <Activities state={state} />
      </IslandProvider>
    </LayoutContext.Provider>
  );
};
