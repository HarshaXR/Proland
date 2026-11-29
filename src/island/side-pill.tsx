import { type ReactNode, useEffect, useRef } from "react";

import { type Activity, useIsland } from "@/lib/island";

import { NOTCH_GROUP, useNotchFront } from "./notch-group";
import { useExpandedId } from "./use-expanded-id";

/** A side pill's size and gap from the notch, as the engine draws its own detached capsule. */
const WIDTH = 62.18;
const GAP = 7.82;
/** How long the pointer rests on a pill before it opens. */
const HOVER_MS = 220;

/** The first shape the engine draws: the notch. */
const pillBox = () => document.querySelector("[data-islandcn] > div > svg > path")?.getBoundingClientRect() ?? null;

/** Sent when a pill opens its activity by hover, so the island folds back when the pointer leaves. */
export const PILL_HOVER_OPEN = "proland:pill-hover-open";

/**
 * One pill beside the notch: the activity's glyph in a black capsule. Resting on it, or pressing it,
 * opens that activity: the pill slides into the notch as the notch grows into it.
 */
const Pill = ({ side, activity }: { side: "right" | "left"; activity: Activity | null }) => {
  const island = useIsland();
  const expandedId = useExpandedId();
  const el = useRef<HTMLButtonElement | null>(null);
  const hoverTimer = useRef(0);

  // What it showed last, so it can merge into the notch as that activity opens.
  const last = useRef<{ id: string; content: ReactNode } | null>(null);
  if (activity) last.current = { id: activity.id, content: activity.content.compact?.leading ?? null };
  const merging = !activity && !!last.current && expandedId === last.current.id;

  useEffect(() => {
    let frame = 0;
    const loop = () => {
      const box = pillBox();
      if (box && el.current) {
        el.current.style.left = side === "right" ? `${box.right + GAP}px` : `${box.left - GAP - WIDTH}px`;
        el.current.style.top = `${box.top}px`;
        el.current.style.height = `${Math.min(box.height, 36.85)}px`;
        // How far it travels to reach the notch's middle, for the merge.
        el.current.style.setProperty("--to-centre", `${(side === "right" ? -1 : 1) * (box.width / 2 + GAP + WIDTH / 2)}px`);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [side]);

  const open = () => {
    if (!activity) return;
    island.expand(activity.id);
  };

  const away = side === "right" ? "-24px" : "24px";
  const transform = activity ? "translateX(0) scale(1)" : merging ? "translateX(var(--to-centre)) scale(0.5, 0.8)" : `translateX(${away}) scale(0.6)`;
  return (
    <button
      ref={el}
      type="button"
      data-activity={activity?.id}
      aria-label={activity ? `${activity.label}. Press to open.` : undefined}
      aria-hidden={activity ? undefined : true}
      tabIndex={activity ? 0 : -1}
      onClick={open}
      onPointerEnter={() => {
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => {
          open();
          window.dispatchEvent(new Event(PILL_HOVER_OPEN));
        }, HOVER_MS);
      }}
      onPointerLeave={() => window.clearTimeout(hoverTimer.current)}
      className="proland-side-pill"
      style={{
        position: "fixed",
        zIndex: 49,
        width: WIDTH,
        border: 0,
        padding: 0,
        borderRadius: 999,
        background: "#000",
        display: "grid",
        placeItems: "center",
        cursor: "pointer",
        pointerEvents: activity ? "auto" : "none",
        opacity: activity ? 1 : 0,
        transform,
        transformOrigin: side === "right" ? "left center" : "right center",
        transition: merging
          ? "transform 340ms cubic-bezier(0.5, 0, 0.75, 0.4), opacity 260ms ease-in 80ms"
          : "transform 460ms cubic-bezier(0.34, 1.3, 0.64, 1), opacity 200ms ease-out",
      }}
    >
      {activity ? activity.content.compact?.leading : merging ? last.current?.content : null}
    </button>
  );
};

/**
 * The island (pill or notch) keeps its place and shape and shows the live activity in front; the
 * others wait in pills beside it, the first on the right, the next on the left.
 */
export const SidePills = () => {
  const island = useIsland();
  const front = useNotchFront();
  const open = island.presentation === "expanded";
  const waiting = open ? [] : island.activities.filter((a) => a.group === NOTCH_GROUP && a.id !== front).sort((a, b) => a.order - b.order);
  return (
    <>
      <Pill side="right" activity={waiting[0] ?? null} />
      <Pill side="left" activity={waiting[1] ?? null} />
    </>
  );
};
