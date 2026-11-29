import { type CSSProperties, useEffect, useRef, useState } from "react";

import { islandFont } from "@/components/islandcn/theme";
import { useIslandReducedMotion } from "@/lib/island";

export type ClockSource = { kind: "remaining"; until: number } | { kind: "elapsed"; since: number } | { kind: "fixed"; ms: number };

/** "4:59", "1:02:03": hours only when there are some. */
const format = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};

const read = (source: ClockSource, now: number) =>
  source.kind === "fixed" ? source.ms : source.kind === "remaining" ? Math.ceil(Math.max(0, source.until - now) / 1000) * 1000 : now - source.since;

/** The clock's text, changing on the second (a timer, which keeps going where frames may pause). */
const useClockText = (source: ClockSource) => {
  const key = source.kind === "fixed" ? `f${source.ms}` : source.kind === "remaining" ? `r${source.until}` : `e${source.since}`;
  const [text, setText] = useState(() => format(read(source, Date.now())));
  useEffect(() => {
    if (source.kind === "fixed") {
      setText(format(source.ms));
      return;
    }
    let timer = 0;
    const tick = () => {
      const now = Date.now();
      setText(format(read(source, now)));
      const anchor = source.kind === "remaining" ? source.until : source.since;
      const into = (((now - anchor) % 1000) + 1000) % 1000;
      timer = window.setTimeout(tick, Math.max(16, 1000 - into + 4));
    };
    tick();
    return () => window.clearTimeout(timer);
    // `key` holds everything about the source that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return text;
};

/**
 * One digit's place. When its digit changes, the old one slides out and the new one rolls in from
 * the other side with a little overshoot, as Apple's counting digits do: down for a countdown (the
 * new digit comes from above), up for a count that rises.
 */
const Place = ({ char, down, reduced }: { char: string; down: boolean; reduced: boolean }) => {
  const [layers, setLayers] = useState<{ char: string; id: number; out: boolean }[]>([{ char, id: 0, out: false }]);
  const next = useRef(1);
  const last = useRef(char);
  useEffect(() => {
    if (char === last.current) return;
    last.current = char;
    const id = next.current++;
    setLayers((ls) => [...ls.filter((l) => !l.out).map((l) => ({ ...l, out: true })), { char, id, out: false }].slice(-3));
    const t = window.setTimeout(() => setLayers((ls) => ls.filter((l) => !l.out || l.id > id)), 700);
    return () => window.clearTimeout(t);
  }, [char]);

  const dir = down ? "down" : "up";
  return (
    <span style={{ position: "relative", display: "inline-block", overflow: "hidden", verticalAlign: "bottom", lineHeight: 1.18, padding: "0.04em 0" }}>
      {/* Holds the place's width and height; the moving digits are drawn over it. */}
      <span style={{ visibility: "hidden" }}>{char}</span>
      {layers.map((l) => (
        <span
          key={l.id}
          className={reduced ? undefined : l.out ? `proland-roll-out-${dir}` : l.id === 0 ? undefined : `proland-roll-in-${dir}`}
          style={{ position: "absolute", left: 0, right: 0, top: "0.04em", textAlign: "center", opacity: reduced && l.out ? 0 : undefined }}
        >
          {l.char}
        </span>
      ))}
    </span>
  );
};

/**
 * A clock whose digits roll as they change. Places are matched from the right, so the seconds stay
 * the seconds when an hour appears or goes. `shade` darkens the figures toward the bottom, through a
 * mask, which moves with the digits (a text-clipped gradient left old digits stamped on new ones).
 */
export const RollingClock = ({ source, style, shade = true }: { source: ClockSource; style?: CSSProperties; shade?: boolean }) => {
  const reduced = useIslandReducedMotion();
  const text = useClockText(source);
  const down = source.kind === "remaining";
  const chars = text.split("");
  return (
    <span
      aria-label={text}
      style={{
        display: "inline-flex",
        fontFamily: islandFont,
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap",
        ...(shade ? { WebkitMaskImage: "linear-gradient(180deg, #000 30%, rgba(0,0,0,0.5) 100%)", maskImage: "linear-gradient(180deg, #000 30%, rgba(0,0,0,0.5) 100%)" } : null),
        ...style,
      }}
    >
      {chars.map((c, i) => {
        const fromRight = chars.length - i;
        return c === ":" ? (
          <span key={`c${fromRight}`} aria-hidden="true">
            :
          </span>
        ) : (
          <Place key={`d${fromRight}`} char={c} down={down} reduced={reduced} />
        );
      })}
    </span>
  );
};
