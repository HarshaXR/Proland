import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { islandFont, islandInk } from "@/components/islandcn/theme";
import type { Lyrics, MediaState } from "@/shared/types";
import { mediaPositionAt } from "@/shared/use-app-state";

const HEIGHT = 160;
/** The line being sung, and the lines around it. */
const CURRENT_SIZE = 32;
const OTHER_SIZE = 28;
/** Lead, so a word lights as it is sung rather than just after. */
const LEAD_MS = 120;
/** Unsung text on the current line. */
const UNSUNG = "rgba(255, 255, 255, 0.3)";

/** Which line is sung at `pos`. */
const lineAt = (lines: Lyrics["lines"], pos: number) => {
  let i = -1;
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].t <= pos) i = k;
    else break;
  }
  return i;
};

const share = (pos: number, from: number, to: number) => Math.min(1, Math.max(0, (pos - from) / Math.max(1, to - from)));

const note = (text: string) => (
  <div style={{ height: HEIGHT, display: "grid", placeItems: "center", textAlign: "center", padding: "0 12px", fontFamily: islandFont, fontSize: 15, lineHeight: "21px", color: islandInk.tertiary }}>{text}</div>
);

/** A run of text that fills from the left to `--p`, in white over the dim unsung colour. */
const fill = (accent: string) => ({
  backgroundImage: `linear-gradient(90deg, ${islandInk.primary} calc(var(--p, 0%) - 2%), ${accent} var(--p, 0%), ${UNSUNG} calc(var(--p, 0%) + 4%))`,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
});

/**
 * Synced lyrics. With word timing (Better Lyrics), each word on the current line fills as it is
 * sung, over exactly its own span; with line timing only (LRCLIB), the line fills across its
 * length. The current line sits in the middle, the others fade with distance, and the list glides.
 */
export const LyricsView = ({ lyrics, media, accent }: { lyrics: Lyrics | null; media: MediaState; accent: string }) => {
  const [current, setCurrent] = useState(-1);
  const [offset, setOffset] = useState(HEIGHT / 2);
  const activeLine = useRef<HTMLDivElement | null>(null);
  const wordEls = useRef<(HTMLSpanElement | null)[]>([]);
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const lines = lyrics?.status === "synced" ? lyrics.lines : [];

  useEffect(() => {
    if (!lines.length) return;
    let frame = 0;
    const tick = () => {
      const pos = mediaPositionAt(mediaRef.current, Date.now()) + LEAD_MS;
      const i = lineAt(lines, pos);
      setCurrent((prev) => (prev === i ? prev : i));
      const line = lines[i];
      if (line?.words?.length) {
        line.words.forEach((w, k) => wordEls.current[k]?.style.setProperty("--p", `${Math.round(share(pos, w.t, w.end) * 1000) / 10}%`));
      } else if (line && activeLine.current) {
        const end = line.end ?? lines[i + 1]?.t ?? line.t + 4000;
        activeLine.current.style.setProperty("--p", `${Math.round(share(pos, line.t, end) * 1000) / 10}%`);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [lines]);

  // Centre the current line (after it has grown to its size) in the view.
  useLayoutEffect(() => {
    const el = activeLine.current;
    setOffset(el ? HEIGHT / 2 - (el.offsetTop + el.offsetHeight / 2) : HEIGHT / 2);
  }, [current, lines]);

  const credit = lyrics?.source ? (
    <div style={{ fontFamily: islandFont, fontSize: 10, lineHeight: "12px", color: islandInk.tertiary, textAlign: "right", paddingTop: 4 }}>
      {`Lyrics: ${lyrics.source}${lyrics.status === "synced" && !lyrics.wordSynced ? " · line timing" : ""}`}
    </div>
  ) : null;

  if (!lyrics || lyrics.status === "loading") return note("Finding lyrics…");
  if (lyrics.status === "error") return note("Couldn't reach the lyrics service");
  if (lyrics.status === "none") return note("No lyrics found for this song");
  if (lyrics.status === "plain")
    return (
      <div>
        <div className="proland-scroll" style={{ height: HEIGHT, overflowY: "auto", fontFamily: islandFont, fontSize: OTHER_SIZE, fontWeight: 600, lineHeight: 1.2, color: islandInk.secondary, whiteSpace: "pre-line", paddingRight: 6 }}>
          {lyrics.plain}
        </div>
        {credit}
      </div>
    );

  return (
    <div>
      <div
        style={{
          position: "relative",
          height: HEIGHT,
          overflow: "hidden",
          WebkitMaskImage: "linear-gradient(180deg, transparent, #000 22%, #000 78%, transparent)",
          maskImage: "linear-gradient(180deg, transparent, #000 22%, #000 78%, transparent)",
        }}
      >
        <div style={{ position: "relative", transform: `translateY(${offset}px)`, transition: "transform 560ms cubic-bezier(0.32, 0.72, 0, 1)", display: "grid", gap: 10 }}>
          {lines.map((line, k) => {
            const distance = Math.abs(k - current);
            const isCurrent = k === current;
            const base = {
              fontFamily: islandFont,
              fontSize: isCurrent ? CURRENT_SIZE : OTHER_SIZE,
              fontWeight: 700,
              lineHeight: 1.14,
              letterSpacing: "-0.015em",
              transition: "font-size 320ms ease-out, opacity 320ms ease-out",
              opacity: isCurrent ? 1 : Math.max(0.2, 0.6 - distance * 0.14),
            } as const;
            if (!isCurrent) {
              return (
                <div key={`${line.t}-${k}`} style={{ ...base, color: k < current ? islandInk.secondary : islandInk.secondary }}>
                  {line.text || "♪"}
                </div>
              );
            }
            if (line.words?.length) {
              wordEls.current = [];
              return (
                <div key={`${line.t}-${k}`} ref={activeLine} style={base}>
                  {line.words.map((w, wi) => (
                    <span
                      key={`${w.t}-${wi}`}
                      ref={(el) => {
                        wordEls.current[wi] = el;
                      }}
                      className="proland-word"
                      style={{ ...fill(accent), whiteSpace: "pre-wrap" }}
                    >
                      {w.text}
                    </span>
                  ))}
                </div>
              );
            }
            return (
              <div key={`${line.t}-${k}`} ref={activeLine} style={{ ...base, ...fill(accent) }}>
                {line.text || "♪"}
              </div>
            );
          })}
        </div>
      </div>
      {credit}
    </div>
  );
};
