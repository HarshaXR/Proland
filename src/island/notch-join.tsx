import { useEffect, useRef } from "react";

/** The island's corner radius when expanded; the join covers the top corners down to this. */
const EXPANDED_RADIUS = 48;

/**
 * Notch mode: joins the island's shapes to the top edge of the screen. Under the engine's pill (and
 * the split's bubble) it draws a black band from the screen edge down past their top corners, plus
 * a concave curve on each side where the notch meets the edge. It follows the shapes every frame,
 * so it moves with the engine's springs.
 */
export const NotchJoin = ({ radius }: { radius: number }) => {
  const path = useRef<SVGPathElement | null>(null);

  useEffect(() => {
    let frame = 0;
    let last = "";
    const r = Math.max(0, radius);
    const join = (box: DOMRect) => {
      if (box.width < 1 || box.height < 1) return "";
      const L = box.left;
      const R = box.right;
      const bottom = box.top + Math.min(box.height / 2, EXPANDED_RADIUS);
      let d = `M${L} 0H${R}V${bottom}H${L}Z`;
      if (r > 0) {
        d += `M${L - r} 0H${L}V${r}A${r} ${r} 0 0 0 ${L - r} 0Z`;
        d += `M${R + r} 0H${R}V${r}A${r} ${r} 0 0 1 ${R + r} 0Z`;
      }
      return d;
    };
    const loop = () => {
      const svg = document.querySelector("[data-islandcn] > div > svg");
      const shapes = svg ? svg.querySelectorAll(":scope > path") : null;
      let d = "";
      if (shapes && shapes.length >= 3) {
        // Only the notch itself joins the edge: a second activity's capsule stays a free pill.
        d = join(shapes[0].getBoundingClientRect());
      }
      if (d !== last && path.current) {
        path.current.setAttribute("d", d);
        last = d;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [radius]);

  return (
    <svg aria-hidden="true" style={{ position: "fixed", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 49 }}>
      <path ref={path} fill="#000" />
    </svg>
  );
};
