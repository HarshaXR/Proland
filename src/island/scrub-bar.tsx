import { useEffect, useRef, useState } from "react";

import { islandFont } from "@/components/islandcn/theme";
import type { MediaState } from "@/shared/types";
import { dispatch, formatDuration, mediaPositionAt } from "@/shared/use-app-state";

/**
 * A progress bar you can scrub: press or drag anywhere along it to see where you'd land (the bar
 * thickens and a time follows the pointer), let go to jump there. Players that can't seek show the
 * plain bar. Its track is opaque so it can lie over the player's own bar.
 */
export const ScrubBar = ({ media, color = "#fff", height = 6 }: { media: MediaState; color?: string; height?: number }) => {
  const track = useRef<HTMLDivElement | null>(null);
  const fill = useRef<HTMLDivElement | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const scrubRef = useRef<number | null>(null);
  scrubRef.current = scrub;
  const canSeek = media.canSeek && media.duration > 0;

  // The fill follows playback on a timer (animation frames can pause for the island's window).
  useEffect(() => {
    const tick = () => {
      const m = mediaRef.current;
      const at = scrubRef.current ?? mediaPositionAt(m, Date.now());
      if (fill.current) fill.current.style.width = `${m.duration ? Math.min(100, (at / m.duration) * 100) : 0}%`;
    };
    tick();
    const timer = window.setInterval(tick, 50);
    return () => window.clearInterval(timer);
  }, []);

  const positionAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box) return 0;
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * mediaRef.current.duration;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!canSeek || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setScrub(positionAt(e.clientX));
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (scrubRef.current === null) return;
    setScrub(positionAt(e.clientX));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (scrubRef.current === null) return;
    dispatch({ type: "media:seek", position: Math.round(positionAt(e.clientX)) });
    setScrub(null);
  };

  const active = scrub !== null || (hover && canSeek);
  const thick = active ? height + 4 : height;
  const share = scrub !== null && media.duration ? scrub / media.duration : 0;
  return (
    <div
      role={canSeek ? "slider" : undefined}
      aria-label="Song position"
      aria-valuemin={0}
      aria-valuemax={Math.round(media.duration / 1000)}
      aria-valuenow={Math.round((scrub ?? mediaPositionAt(media, Date.now())) / 1000)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setScrub(null)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{ position: "relative", height: 22, display: "flex", alignItems: "center", cursor: canSeek ? "pointer" : "default", touchAction: "none" }}
    >
      <div
        ref={track}
        style={{
          position: "relative",
          width: "100%",
          height: thick,
          borderRadius: thick / 2,
          background: "#333333",
          overflow: "hidden",
          transition: "height 180ms cubic-bezier(0.32, 0.72, 0, 1), border-radius 180ms cubic-bezier(0.32, 0.72, 0, 1)",
        }}
      >
        <div ref={fill} style={{ height: "100%", background: color, borderRadius: "inherit" }} />
      </div>
      {scrub !== null ? (
        <span
          style={{
            position: "absolute",
            left: `${share * 100}%`,
            bottom: 18,
            transform: "translateX(-50%)",
            padding: "2px 6px",
            borderRadius: 6,
            background: "rgba(255,255,255,0.16)",
            fontFamily: islandFont,
            fontSize: 11,
            fontWeight: 600,
            color: "#fff",
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
            pointerEvents: "none",
          }}
        >
          {formatDuration(scrub)}
        </span>
      ) : null}
    </div>
  );
};

const timeStyle = { fontFamily: islandFont, fontSize: 11, lineHeight: "14px", color: "#898989", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;

/**
 * The player's time row: elapsed, the scrubber, remaining. One clock drives all three, so the
 * times and the bar always agree, and they start again from 0:00 with each song.
 */
export const PlayerTimeRow = ({ media }: { media: MediaState }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const pos = mediaPositionAt(media, now);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(34px, max-content) minmax(0, 1fr) minmax(36px, max-content)", alignItems: "center" }}>
      <span style={{ ...timeStyle, paddingRight: 8 }}>{formatDuration(pos)}</span>
      <ScrubBar media={media} />
      <span style={{ ...timeStyle, paddingLeft: 8, textAlign: "right" }}>{media.duration ? `\u2212${formatDuration(Math.max(0, media.duration - pos))}` : "--:--"}</span>
    </div>
  );
};
