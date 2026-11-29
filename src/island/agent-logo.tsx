import { islandFont } from "@/components/islandcn/theme";

/** Claude's mark: a burst of tapered rays. */
const ClaudeMark = ({ color }: { color: string }) => {
  const rays = [];
  for (let i = 0; i < 12; i++) {
    const long = i % 2 === 0;
    rays.push(<rect key={i} x={-2.1} y={long ? -23 : -19} width={4.2} height={long ? 17 : 13} rx={2.1} fill={color} transform={`rotate(${i * 30 + (i % 3) * 4})`} />);
  }
  return (
    <svg viewBox="-25 -25 50 50" width="100%" height="100%" aria-hidden="true">
      {rays}
      <circle r={6.5} fill={color} />
    </svg>
  );
};

/** A six-petal knot, for Codex. */
const CodexMark = ({ color }: { color: string }) => (
  <svg viewBox="-25 -25 50 50" width="100%" height="100%" aria-hidden="true">
    {[0, 60, 120, 180, 240, 300].map((a) => (
      <ellipse key={a} cx={0} cy={-9} rx={7} ry={12} fill="none" stroke={color} strokeWidth={3.2} transform={`rotate(${a})`} />
    ))}
  </svg>
);

/** A four-point star, for Gemini. */
const GeminiMark = ({ color }: { color: string }) => (
  <svg viewBox="-25 -25 50 50" width="100%" height="100%" aria-hidden="true">
    <path d="M0 -22 C2 -8 8 -2 22 0 C8 2 2 8 0 22 C-2 8 -8 2 -22 0 C-8 -2 -2 -8 0 -22 Z" fill={color} />
  </svg>
);

/** An agent's mark in its colour; agents without a drawn mark get their initial. */
export const AgentLogo = ({ name, color, size }: { name: string; color: string; size: number }) => {
  const mark =
    name === "Claude Code" ? (
      <ClaudeMark color={color} />
    ) : name === "Codex" ? (
      <CodexMark color={color} />
    ) : name === "Gemini CLI" ? (
      <GeminiMark color={color} />
    ) : (
      <span style={{ display: "grid", placeItems: "center", width: "100%", height: "100%", fontFamily: islandFont, fontWeight: 700, fontSize: size * 0.55, color }}>{name.charAt(0)}</span>
    );
  return <span style={{ display: "block", width: size, height: size }}>{mark}</span>;
};

/** A ring that shows how much is left (full when nothing is used), with the logo inside. */
export const UsageRing = ({ left, color, track, size, stroke = 5, children }: { left: number | null; color: string; track: string; size: number; stroke?: number; children: React.ReactNode }) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const share = left === null ? 0 : Math.max(0, Math.min(1, left / 100));
  return (
    <span style={{ position: "relative", display: "grid", placeItems: "center", width: size, height: size }}>
      <svg width={size} height={size} style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        {left === null ? null : (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - share)}
            style={{ transition: "stroke-dashoffset 700ms cubic-bezier(0.34, 1.2, 0.64, 1)" }}
          />
        )}
      </svg>
      {children}
    </span>
  );
};
