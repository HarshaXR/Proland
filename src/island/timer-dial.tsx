import { useEffect, useRef, useState } from "react";

import { PlayGlyph } from "@/components/islandcn/glyphs";
import { IslandRoundButton } from "@/components/islandcn/island-button";
import { tabularFigures } from "@/components/islandcn/island-text";
import { islandAccent, islandFont, islandInk } from "@/components/islandcn/theme";
import { dispatch, formatDuration } from "@/shared/use-app-state";

import { gradientText } from "./gradient-text";

const MIN = 1;
const MAX = 180;
/** Ruler pixels per minute. */
const PX = 9;
/** Wheel delta that moves the dial one minute (a mouse notch of 100 is a few minutes). */
const DELTA_PER_MINUTE = 36;
/** Quiet time after the last wheel event before the dial settles on the nearest minute. */
const SNAP_AFTER_MS = 120;
/** Share of the remaining distance the dial covers each frame: smooth, then settled. */
const EASE = 0.22;

const RULER_HEIGHT = 50;
const TICK_CENTER = 18;
const orange = islandAccent.orange;

/** The last value picked, so the dial reopens where it was left. */
let lastMinutes = 5;

const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v));
const label = (m: number) => (m % 60 === 0 ? `${m / 60}h` : m > 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}` : String(m));

/** Every tick, drawn once: a line each minute, longer each five, longest (and labelled) each fifteen. */
const Ticks = () => {
  const lines = [];
  for (let m = 0; m <= MAX; m++) {
    const major = m % 15 === 0;
    const mid = m % 5 === 0;
    const h = major ? 24 : mid ? 15 : 9;
    lines.push(<rect key={m} x={m * PX - (major ? 1 : 0.75)} y={TICK_CENTER - h / 2} width={major ? 2 : 1.5} height={h} rx={1} fill={major ? islandInk.primary : mid ? islandInk.secondary : islandInk.tertiary} />);
    if (major && m > 0) {
      lines.push(
        <text key={`l${m}`} x={m * PX} y={RULER_HEIGHT - 4} textAnchor="middle" fontSize={10} fontWeight={600} fontFamily={islandFont} fill={islandInk.secondary}>
          {label(m)}
        </text>,
      );
    }
  }
  return (
    <svg width={MAX * PX + 2} height={RULER_HEIGHT} style={{ display: "block", overflow: "visible" }} aria-hidden="true">
      {lines}
    </svg>
  );
};

/**
 * The Timer applet's dial: the length on the left, a ruler that scrolls under a fixed orange pin
 * in the middle, and Start on the right. Scroll (either direction) or drag the ruler; it glides and
 * settles on whole minutes.
 */
export const TimerDial = ({
  accent = orange,
  noun = "timer",
  onStart,
  initial,
}: {
  /** The pin, the figure and Start take this colour. */
  accent?: string;
  /** What Start begins, for its label: "timer", "focus session". */
  noun?: string;
  /** Starts it; a timer by default. */
  onStart?: (minutes: number) => void;
  /** Minutes to open on; else where the dial was left. */
  initial?: number;
} = {}) => {
  const [minutes, setMinutes] = useState(initial ?? lastMinutes);
  const root = useRef<HTMLDivElement | null>(null);
  const ruler = useRef<HTMLDivElement | null>(null);
  const strip = useRef<HTMLDivElement | null>(null);
  const motion = useRef({ pos: initial ?? lastMinutes, target: initial ?? lastMinutes, frame: 0, snap: 0 });

  useEffect(() => {
    const m = motion.current;
    const draw = () => {
      const width = ruler.current?.clientWidth ?? 0;
      if (strip.current) strip.current.style.transform = `translateX(${width / 2 - m.pos * PX}px)`;
      const whole = clamp(Math.round(m.pos));
      lastMinutes = whole;
      setMinutes((prev) => (prev === whole ? prev : whole));
    };
    const step = () => {
      m.pos += (m.target - m.pos) * EASE;
      if (Math.abs(m.target - m.pos) < 0.002) m.pos = m.target;
      draw();
      m.frame = m.pos === m.target ? 0 : requestAnimationFrame(step);
    };
    const run = () => {
      if (!m.frame) m.frame = requestAnimationFrame(step);
    };
    const settleSoon = () => {
      window.clearTimeout(m.snap);
      m.snap = window.setTimeout(() => {
        m.target = clamp(Math.round(m.target));
        run();
      }, SNAP_AFTER_MS);
    };

    // Up and right add time; down and left take it away.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY;
      m.target = clamp(m.target + delta / DELTA_PER_MINUTE);
      run();
      settleSoon();
    };

    // Dragging moves the ruler under the finger: drag left for more time, as on a tape.
    let drag: { x: number; from: number } | null = null;
    const onDown = (e: PointerEvent) => {
      drag = { x: e.clientX, from: m.target };
      ruler.current?.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      m.target = clamp(drag.from - (e.clientX - drag.x) / PX);
      run();
    };
    const onUp = () => {
      if (!drag) return;
      drag = null;
      settleSoon();
    };

    const el = root.current;
    const r = ruler.current;
    el?.addEventListener("wheel", onWheel, { passive: false });
    r?.addEventListener("pointerdown", onDown);
    r?.addEventListener("pointermove", onMove);
    r?.addEventListener("pointerup", onUp);
    r?.addEventListener("pointercancel", onUp);
    draw();
    return () => {
      el?.removeEventListener("wheel", onWheel);
      r?.removeEventListener("pointerdown", onDown);
      r?.removeEventListener("pointermove", onMove);
      r?.removeEventListener("pointerup", onUp);
      r?.removeEventListener("pointercancel", onUp);
      cancelAnimationFrame(m.frame);
      window.clearTimeout(m.snap);
    };
  }, []);

  const start = () => (onStart ? onStart(minutes) : dispatch({ type: "timer:add", label: `${minutes} min timer`, duration: minutes * 60_000 }));
  const long = minutes >= 60;

  return (
    <div ref={root} data-dial="" style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <span
        aria-live="polite"
        style={{
          ...tabularFigures,
          flex: "none",
          width: 104,
          fontFamily: islandFont,
          fontSize: long ? 26 : 34,
          fontWeight: 600,
          letterSpacing: -0.5,
          ...gradientText(accent),
          lineHeight: "40px",
        }}
      >
        {formatDuration(minutes * 60_000)}
      </span>
      <div
        ref={ruler}
        role="slider"
        aria-label="Timer length in minutes"
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={minutes}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          e.stopPropagation();
          const m = motion.current;
          m.target = clamp(Math.round(m.target) + (e.key === "ArrowUp" ? 1 : -1));
          m.pos = m.target;
          if (strip.current && ruler.current) strip.current.style.transform = `translateX(${ruler.current.clientWidth / 2 - m.pos * PX}px)`;
          lastMinutes = m.target;
          setMinutes(m.target);
        }}
        style={{
          position: "relative",
          flex: 1,
          minWidth: 0,
          height: RULER_HEIGHT,
          overflow: "hidden",
          cursor: "ew-resize",
          touchAction: "none",
          outline: "none",
          WebkitMaskImage: "linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent)",
          maskImage: "linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent)",
        }}
      >
        <div ref={strip} style={{ position: "absolute", top: 0, left: 0, willChange: "transform" }}>
          <Ticks />
        </div>
        <div
          aria-hidden="true"
          style={{ position: "absolute", left: "50%", top: TICK_CENTER - 17, width: 3, height: 34, marginLeft: -1.5, borderRadius: 2, background: accent, boxShadow: `0 0 10px ${accent}` }}
        />
      </div>
      <IslandRoundButton label={`Start a ${minutes} minute ${noun}`} size={48} color={accent} iconColor="#000" onPress={start}>
        <PlayGlyph size={22} />
      </IslandRoundButton>
    </div>
  );
};
