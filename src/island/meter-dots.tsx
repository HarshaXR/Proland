/**
 * The level meter at rest (paused, or nothing playing): a row of dots in its colour where the bars
 * stand when it plays, placed as the player's expanded meter is.
 */
export const MeterDots = ({ color, count = 6 }: { color: string; count?: number }) => (
  <div aria-hidden="true" style={{ paddingRight: 8.2, paddingTop: 8.3 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 2.6, height: 20 }}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} style={{ width: 3.6, height: 3.6, borderRadius: "50%", background: color, opacity: 0.85 }} />
      ))}
    </div>
  </div>
);
