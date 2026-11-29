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

const trimmed = new Map<string, string>();

/**
 * An app icon without the empty margin many logos carry, so it fills its badge. Drawn once into a
 * canvas and cropped to its visible pixels.
 */
const useTrimmed = (src: string) => {
  const [out, setOut] = useState(() => trimmed.get(src) ?? src);
  useEffect(() => {
    const hit = trimmed.get(src);
    if (hit) {
      setOut(hit);
      return;
    }
    let live = true;
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx || !w || !h) return;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      let top = h;
      let left = w;
      let right = -1;
      let bottom = -1;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (data[(y * w + x) * 4 + 3] > 16) {
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
      let result = src;
      if (right >= left && bottom >= top) {
        const cw = right - left + 1;
        const ch = bottom - top + 1;
        const side = Math.max(cw, ch);
        const crop = document.createElement("canvas");
        crop.width = side;
        crop.height = side;
        crop.getContext("2d")?.drawImage(canvas, left, top, cw, ch, (side - cw) / 2, (side - ch) / 2, cw, ch);
        result = crop.toDataURL();
      }
      trimmed.set(src, result);
      if (live) setOut(result);
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return out;
};

/** The playing app's icon on the cover's bottom-right corner, outlined in black to sit off the art. */
const AppBadge = ({ src, label, size }: { src: string; label?: string; size: number }) => {
  const icon = useTrimmed(src);
  return (
    <img
      src={icon}
      alt=""
      title={label}
      aria-label={label ? `Playing in ${label}` : undefined}
      draggable={false}
      style={{
        position: "absolute",
        right: -6,
        bottom: -6,
        width: size,
        height: size,
        objectFit: "contain",
        borderRadius: size * 0.24,
        filter: "drop-shadow(0 0 1.5px #000) drop-shadow(0 1px 3px rgba(0,0,0,0.6))",
      }}
    />
  );
};

/**
 * The cover in the expanded player. Paused, it shrinks a little and loses its colour; playing again,
 * it springs back. A new track turns it on its vertical axis: the old cover turns away edge-on, the
 * new one turns in from the other side.
 */
export const AlbumCover = ({
  trackKey,
  seed,
  src,
  playing,
  size = SIZE,
  inset = true,
  badge,
  badgeLabel,
}: {
  trackKey: string;
  seed: string;
  src?: string;
  playing: boolean;
  size?: number;
  inset?: boolean;
  /** The playing app's icon, shown on the cover's corner. */
  badge?: string | null;
  badgeLabel?: string;
}) => {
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
          position: "relative",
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
        {badge ? <AppBadge src={badge} label={badgeLabel} size={Math.round(size * 0.44)} /> : null}
      </div>
    </div>
  );
};
