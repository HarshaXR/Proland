import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { islandFont, islandInk } from "@/components/islandcn/theme";
import type { Lyrics, MediaState } from "@/shared/types";

const HEIGHT = 160;
const SIZE = 28;
/** Lead, so a word lights as it is sung rather than just after. */
const LEAD_MS = 120;
/** How often the highlight moves: a timer, not animation frames, which Windows can pause. */
const TICK_MS = 50;
const DIM = "rgba(255, 255, 255, 0.32)";
const GLOW = "0 0 14px rgba(255, 255, 255, 0.45), 0 0 2px rgba(255, 255, 255, 0.35)";

/**
 * Where the track is now, without the clamp to its length that the progress bar uses: for players
 * that report no length it is looked up, may be a few seconds short, and would stop the lyrics.
 */
const livePosition = (m: MediaState, now: number) => Math.max(0, m.playing ? m.position + (now - m.updated) : m.position);

/** The line sung at `pos` (-1 before the first), and how many of its words have started. */
const where = (lines: Lyrics["lines"], pos: number) => {
  let line = -1;
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].t <= pos) line = k;
    else break;
  }
  const words = lines[line]?.words;
  let word = -1;
  if (words) for (let k = 0; k < words.length && words[k].t <= pos; k++) word = k;
  return { line, word };
};

const note = (text: string) => (
  <div style={{ height: HEIGHT, display: "grid", placeItems: "center", textAlign: "center", padding: "0 12px", fontFamily: islandFont, fontSize: 15, lineHeight: "21px", color: islandInk.tertiary }}>{text}</div>
);

/**
 * Synced lyrics. The line being sung is white with a soft glow and sits in the middle; the others
 * are dim. With word timing, each word turns white as it is sung; with line timing, the whole line
 * does. Every line is the same size, so nothing reflows as the highlight moves.
 */
export const LyricsView = ({ lyrics, media }: { lyrics: Lyrics | null; media: MediaState; accent?: string }) => {
  const [at, setAt] = useState({ line: -1, word: -1 });
  const [offset, setOffset] = useState(HEIGHT / 2);
  const list = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const lines = lyrics?.status === "synced" ? lyrics.lines : [];

  useEffect(() => {
    if (!lines.length) return;
    const tick = () => {
      const next = where(lines, livePosition(mediaRef.current, Date.now()) + LEAD_MS);
      setAt((prev) => (prev.line === next.line && prev.word === next.word ? prev : next));
    };
    tick();
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, [lines]);

  // Centre the current line in the view.
  useLayoutEffect(() => {
    const el = list.current?.children[Math.max(0, at.line)] as HTMLElement | undefined;
    setOffset(el ? HEIGHT / 2 - (el.offsetTop + el.offsetHeight / 2) : HEIGHT / 2);
  }, [at.line, lines]);

  const credit = lyrics?.source ? (
    <div style={{ fontFamily: islandFont, fontSize: 10, lineHeight: "12px", color: islandInk.tertiary, textAlign: "right", paddingTop: 4 }}>
      {`Lyrics: ${lyrics.source}${lyrics.status === "synced" && !lyrics.wordSynced ? ", line timing" : ""}`}
    </div>
  ) : null;

  if (!lyrics || lyrics.status === "loading") return note("Finding lyrics…");
  if (lyrics.status === "error") return note("Couldn't reach the lyrics service");
  if (lyrics.status === "none") return note("No lyrics found for this song");
  if (lyrics.status === "plain")
    return (
      <div>
        <div className="proland-scroll" style={{ height: HEIGHT, overflowY: "auto", fontFamily: islandFont, fontSize: 20, fontWeight: 600, lineHeight: 1.25, color: islandInk.secondary, whiteSpace: "pre-line", paddingRight: 6 }}>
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
          WebkitMaskImage: "linear-gradient(180deg, transparent, #000 24%, #000 76%, transparent)",
          maskImage: "linear-gradient(180deg, transparent, #000 24%, #000 76%, transparent)",
        }}
      >
        <div
          ref={list}
          style={{ position: "relative", display: "grid", gap: 10, transform: `translateY(${offset}px)`, transition: "transform 480ms cubic-bezier(0.32, 0.72, 0, 1)" }}
        >
          {lines.map((line, k) => {
            const current = k === at.line;
            const past = k < at.line;
            const wordTimed = !!line.words?.length;
            return (
              <div
                key={`${line.t}-${k}`}
                style={{
                  fontFamily: islandFont,
                  fontSize: SIZE,
                  fontWeight: 700,
                  lineHeight: 1.16,
                  letterSpacing: "-0.01em",
                  color: current && !wordTimed ? islandInk.primary : DIM,
                  opacity: current ? 1 : past ? 0.55 : 0.8,
                  textShadow: current && !wordTimed ? GLOW : "none",
                  transition: "color 220ms ease-out, opacity 300ms ease-out, text-shadow 300ms ease-out",
                }}
              >
                {current && wordTimed
                  ? line.words!.map((w, wi) => {
                      const sung = wi <= at.word;
                      return (
                        <span key={`${w.t}-${wi}`} style={{ color: sung ? islandInk.primary : DIM, textShadow: sung ? GLOW : "none", transition: "color 160ms ease-out, text-shadow 220ms ease-out" }}>
                          {w.text}
                        </span>
                      );
                    })
                  : line.text || "♪"}
              </div>
            );
          })}
        </div>
      </div>
      {credit}
    </div>
  );
};
