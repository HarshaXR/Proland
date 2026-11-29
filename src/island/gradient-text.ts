import type { CSSProperties } from "react";

/** A hex colour mixed toward black: `amount` 0 keeps it, 1 is black. */
export const darker = (hex: string, amount: number) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = Number.parseInt(full, 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount));
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
};

/**
 * Text filled with its colour fading to a darker shade of it toward the bottom. The fill is
 * inherited by nested digits (the rolling numbers), so the whole figure takes one gradient.
 */
export const gradientText = (color: string, amount = 0.42): CSSProperties => ({
  backgroundImage: `linear-gradient(180deg, ${color} 18%, ${darker(color, amount)} 100%)`,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  WebkitTextFillColor: "transparent",
  color: "transparent",
});
