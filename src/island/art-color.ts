import { useEffect, useState } from "react";

import { artworkColors } from "@/components/islandcn/artwork";

const cache = new Map<string, string>();

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Lifts a colour until it reads on the black island, keeping its hue. */
const readable = (r: number, g: number, b: number) => {
  const max = Math.max(r, g, b);
  const lift = max < 200 ? 200 / Math.max(max, 1) : 1;
  return toHex(Math.min(255, r * lift), Math.min(255, g * lift), Math.min(255, b * lift));
};

/**
 * The cover's most vivid colour: the average of its most saturated, reasonably bright pixels,
 * brightened for the black island. Covers with no colour (black and white) fall back to the
 * colour the generated art would use.
 */
const sample = (src: string) =>
  new Promise<string | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const size = 32;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, size, size);
      const data = ctx.getImageData(0, 0, size, size).data;
      const scored: { s: number; r: number; g: number; b: number }[] = [];
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        const val = max / 255;
        // Vivid and not too dark; very light near-whites score low through their saturation.
        scored.push({ s: sat * (val < 0.25 ? val * 2 : 1), r, g, b });
      }
      scored.sort((a, b) => b.s - a.s);
      const top = scored.slice(0, Math.max(8, Math.floor(scored.length * 0.12)));
      if (!top.length || top[0].s < 0.18) return resolve(null);
      const avg = top.reduce((acc, p) => ({ r: acc.r + p.r, g: acc.g + p.g, b: acc.b + p.b }), { r: 0, g: 0, b: 0 });
      resolve(readable(avg.r / top.length, avg.g / top.length, avg.b / top.length));
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** The colour the visualiser and accents take from the current cover. */
export const useArtColor = (src: string | null | undefined, seed: string) => {
  const fallback = artworkColors(seed).accent;
  const [color, setColor] = useState(() => (src ? (cache.get(src) ?? fallback) : fallback));
  useEffect(() => {
    if (!src) {
      setColor(fallback);
      return;
    }
    const hit = cache.get(src);
    if (hit) {
      setColor(hit);
      return;
    }
    let live = true;
    void sample(src).then((c) => {
      const value = c ?? fallback;
      cache.set(src, value);
      if (live) setColor(value);
    });
    return () => {
      live = false;
    };
  }, [src, fallback]);
  return color;
};

const paletteCache = new Map<string, string[]>();

/**
 * Up to three of the cover's strongest colours, each from a different part of the colour wheel,
 * strongest first, brightened for the black island. Used for the light behind the player.
 */
const samplePalette = (src: string) =>
  new Promise<string[] | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const size = 40;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, size, size);
      const data = ctx.getImageData(0, 0, size, size).data;
      // Twelve hue buckets, each pixel weighted by how vivid it is.
      const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        const val = max / 255;
        if (sat < 0.15 || val < 0.15) continue;
        let hue = 0;
        const d = max - min;
        if (max === r) hue = ((g - b) / d) % 6;
        else if (max === g) hue = (b - r) / d + 2;
        else hue = (r - g) / d + 4;
        const bucket = buckets[Math.floor((((hue * 60) % 360) + 360) % 360 / 30)];
        const w = sat * val;
        bucket.w += w;
        bucket.r += r * w;
        bucket.g += g * w;
        bucket.b += b * w;
      }
      const ranked = buckets.filter((x) => x.w > 0.5).sort((a, b) => b.w - a.w).slice(0, 3);
      if (!ranked.length) return resolve(null);
      resolve(ranked.map((x) => readable(x.r / x.w, x.g / x.w, x.b / x.w)));
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** The cover's colours for gradients: three stops, the strongest in the middle. */
export const useArtPalette = (src: string | null | undefined, seed: string) => {
  const accent = useArtColor(src, seed);
  const [palette, setPalette] = useState<string[]>(() => (src && paletteCache.get(src)) || [accent, accent, accent]);
  useEffect(() => {
    if (!src) {
      setPalette([accent, accent, accent]);
      return;
    }
    const hit = paletteCache.get(src);
    if (hit) {
      setPalette(hit);
      return;
    }
    let live = true;
    void samplePalette(src).then((found) => {
      const colors = found && found.length ? found : [accent];
      const stops = colors.length === 1 ? [colors[0], colors[0], colors[0]] : colors.length === 2 ? [colors[1], colors[0], colors[1]] : [colors[1], colors[0], colors[2]];
      paletteCache.set(src, stops);
      if (live) setPalette(stops);
    });
    return () => {
      live = false;
    };
  }, [src, accent]);
  return palette;
};
