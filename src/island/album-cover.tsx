import { useEffect, useRef, useState } from "react";

import { Artwork } from "@/components/islandcn/artwork";
import { useIslandReducedMotion } from "@/lib/island";

/** The expanded player's cover: 59.5 pt with 14 pt corners, inset as the preset's cover is. */
const SIZE = 59.5;
const RADIUS = 14;
const INSET = { x: 3.2, y: 3.72 };

/** A spring with a little overshoot, as CSS. */
const SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const FLIP_OUT_MS = 180;
const FLIP_IN_MS = 560;

interface Shown {
  trackKey: string;
  seed: string;
  src?: string;
}

/**
 * The cover last drawn, kept outside the component: the island rebuilds its content (opening,
 * turning pages, the lyrics view), and a fresh cover must still know what it is turning from.
 */
let lastShown: Shown | null = null;

/**
 * The cover in the expanded player. Paused, it shrinks a little and loses its colour; playing again,
 * it springs back. A new track turns it on its vertical axis: the old cover turns away edge-on, the
 * new one turns in from the other side.
 */
export const AlbumCover = ({ trackKey, seed, src, playing, size = SIZE, inset = true }: { trackKey: string; seed: string; src?: string; playing: boolean; size?: number; inset?: boolean }) => {
  const reduced = useIslandReducedMotion();
  const [shown, setShownState] = useState<Shown>(() => lastShown ?? { trackKey, seed, src });
  const card = useRef<HTMLDivElement | null>(null);
  const latest = useRef<Shown>({ trackKey, seed, src });
  latest.current = { trackKey, seed, src };
  const shownKey = useRef(shown.trackKey);
  const flipping = useRef(false);

  const setShown = (next: Shown) => {
    lastShown = next;
    shownKey.current = next.trackKey;
    setShownState(next);
  };

  // A new track (or a cover mounting after the track changed): turn away, swap, turn in.
  useEffect(() => {
    if (trackKey === shownKey.current) return;
    const el = card.current;
    if (!el || reduced || typeof el.animate !== "function") {
      setShown(latest.current);
      return;
    }
    flipping.current = true;
    el.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(90deg)" }], { duration: FLIP_OUT_MS, easing: "cubic-bezier(0.5, 0, 1, 1)", fill: "forwards" })
      .finished.then(() => {
        // Art often lands a moment after the title: take whatever is newest at the turn.
        setShown(latest.current);
        return el.animate([{ transform: "rotateY(-90deg)" }, { transform: "rotateY(0deg)" }], { duration: FLIP_IN_MS, easing: SPRING, fill: "forwards" }).finished;
      })
      .catch(() => undefined)
      .finally(() => {
        flipping.current = false;
        // A track that changed again mid-turn gets its own turn.
        if (latest.current.trackKey !== shownKey.current) setShown(latest.current);
      });
  }, [trackKey, reduced]);

  // The same track's art arriving (or changing) swaps in place, without a turn.
  useEffect(() => {
    if (!flipping.current && trackKey === shownKey.current && (src !== shown.src || seed !== shown.seed)) setShown({ trackKey, seed, src });
  }, [trackKey, seed, src, shown.src, shown.seed]);

  return (
    <div style={{ paddingLeft: inset ? INSET.x : 0, paddingTop: inset ? INSET.y : 0, perspective: 400 }}>
      <div
        style={{
          width: size,
          height: size,
          transform: `scale(${playing ? 1 : 0.86})`,
          filter: playing ? "saturate(1) brightness(1)" : "saturate(0.15) brightness(0.8)",
          transition: reduced ? "filter 200ms linear" : `transform 560ms ${SPRING}, filter 420ms ease-out`,
        }}
      >
        <div ref={card} style={{ width: size, height: size, transformStyle: "preserve-3d", willChange: "transform" }}>
          <Artwork seed={shown.seed} src={shown.src} size={size} radius={RADIUS * (size / SIZE)} />
        </div>
      </div>
    </div>
  );
};
