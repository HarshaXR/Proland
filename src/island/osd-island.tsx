import { useEffect, useState } from "react";

import { Sun03Icon, VolumeHighIcon, VolumeLowIcon, VolumeMute02Icon } from "@hugeicons/core-free-icons";

import { Glyph } from "@/components/islandcn/glyph";
import { glyphFrom } from "@/components/islandcn/glyphs";
import { MinimalPair } from "@/components/islandcn/island-text";
import { islandInk } from "@/components/islandcn/theme";
import { useActivity } from "@/components/islandcn/use-activity";
import { useIslandActions } from "@/lib/island";
import type { Osd } from "@/shared/types";

export const OSD_ID = "osd";

/** How long the indicator stays after the last change. */
const HOLD_MS = 1600;

const VolumeHigh = glyphFrom("VolumeHigh", VolumeHighIcon);
const VolumeLow = glyphFrom("VolumeLow", VolumeLowIcon);
const VolumeMuted = glyphFrom("VolumeMuted", VolumeMute02Icon);
const Sun = glyphFrom("Sun", Sun03Icon);

/** The level as a short bar that slides to each new value. */
const LevelBar = ({ level, dim, width = 56 }: { level: number; dim: boolean; width?: number }) => (
  <div style={{ width, height: 6, borderRadius: 3, background: islandInk.track, overflow: "hidden" }} aria-hidden="true">
    <div
      style={{
        width: `${Math.max(0, Math.min(100, level))}%`,
        height: "100%",
        borderRadius: 3,
        background: dim ? islandInk.tertiary : islandInk.primary,
        transition: "width 140ms cubic-bezier(0.32, 0.72, 0, 1), background-color 160ms ease-out",
      }}
    />
  </div>
);

const Indicator = ({ osd }: { osd: Osd }) => {
  const volume = osd.kind === "volume";
  const muted = volume && (osd.muted || osd.level === 0);
  const glyph = !volume ? Sun : muted ? VolumeMuted : osd.level < 50 ? VolumeLow : VolumeHigh;
  const color = muted ? islandInk.tertiary : islandInk.primary;
  useActivity(
    () => ({
      id: OSD_ID,
      // Above everything else, so the change shows in the main pill while it lasts.
      priority: 3,
      label: volume ? (muted ? "Volume muted" : `Volume ${osd.level} percent`) : `Brightness ${osd.level} percent`,
      compact: {
        leading: <Glyph icon={glyph} color={color} />,
        trailing: <LevelBar level={muted ? 0 : osd.level} dim={muted} />,
      },
      minimal: <MinimalPair leading={<Glyph icon={glyph} color={color} />} trailing={<LevelBar level={muted ? 0 : osd.level} dim={muted} width={20} />} />,
    }),
    [osd.kind, osd.level, muted],
  );
  return null;
};

/**
 * Volume and brightness changes, inline in the island: the speaker or sun on one side, the level on
 * the other, for a moment after each change. It stays out of the way of an open island.
 */
export const OsdIsland = ({ osd }: { osd: Osd | null }) => {
  const island = useIslandActions();
  const [now, setNow] = useState(Date.now());
  const at = osd?.at ?? 0;
  useEffect(() => {
    if (!at) return;
    setNow(Date.now());
    const t = window.setTimeout(() => setNow(Date.now()), Math.max(0, at + HOLD_MS - Date.now()));
    return () => window.clearTimeout(t);
  }, [at]);

  const showing = !!osd && now - osd.at < HOLD_MS && island.presentation !== "expanded";
  return showing ? <Indicator osd={osd} /> : null;
};
