import { useId } from "react";

/**
 * The Network applet's icon, drawn to sit with the others: a rounded square in a green gradient,
 * a soft inner light, and a frosted Wi-Fi mark.
 */
export const NetworkIcon = ({ size }: { size: number }) => {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5BE07F" />
          <stop offset="1" stopColor="#1FA956" />
        </linearGradient>
        <radialGradient id={`${id}glow`} cx="0.5" cy="0.15" r="0.75">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}mark`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#DFF8E7" />
        </linearGradient>
      </defs>
      <rect x="16" y="16" width="224" height="224" rx="54" fill={`url(#${id}bg)`} />
      <rect x="16" y="16" width="224" height="224" rx="54" fill={`url(#${id}glow)`} />
      <g fill="none" stroke={`url(#${id}mark)`} strokeLinecap="round" strokeWidth="20">
        <path d="M66 112 A88 88 0 0 1 190 112" />
        <path d="M89 141 A56 56 0 0 1 167 141" />
      </g>
      <circle cx="128" cy="172" r="15" fill={`url(#${id}mark)`} />
    </svg>
  );
};
