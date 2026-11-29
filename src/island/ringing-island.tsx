import { useEffect } from "react";

import { Glyph } from "@/components/islandcn/glyph";
import { TimerGlyph } from "@/components/islandcn/glyphs";
import { IslandButton } from "@/components/islandcn/island-button";
import { ExpandedBottom, SensorRow } from "@/components/islandcn/island-layout";
import { Caption, CompactText, ContextLabel, MinimalPair, TitleStack } from "@/components/islandcn/island-text";
import { islandAccent } from "@/components/islandcn/theme";
import { useActivity } from "@/components/islandcn/use-activity";
import type { Ringing } from "@/shared/types";
import { useIslandActions } from "@/lib/island";
import { dispatch } from "@/shared/use-app-state";

import { AlarmClockGlyph } from "./glyphs";

const timeOf = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** An alarm or a finished timer: opens the island and holds it until the user stops it. */
export const RingingIsland = ({ ringing }: { ringing: Ringing }) => {
  const isAlarm = ringing.kind === "alarm";
  const accent = isAlarm ? islandAccent.orange : islandAccent.yellow;
  const glyph = isAlarm ? AlarmClockGlyph : TimerGlyph;
  const id = `ring-${ringing.id}`;
  const island = useIslandActions();

  const controls = useActivity(
    () => ({
      id,
      priority: 2,
      label: isAlarm ? `Alarm: ${ringing.label}` : `Timer done: ${ringing.label}`,
      onPress: () => island.expand(id),
      compact: {
        leading: <Glyph icon={glyph} color={accent} />,
        trailing: <CompactText color={accent}>{isAlarm ? "Alarm" : "Done"}</CompactText>,
      },
      minimal: <MinimalPair leading={<Glyph icon={glyph} color={accent} />} trailing={<CompactText color={accent}>!</CompactText>} />,
      expanded: {
        leading: (
          <SensorRow glyph={<Glyph icon={glyph} color={accent} size={18} />}>
            <ContextLabel>{isAlarm ? "Alarm" : "Timer"}</ContextLabel>
          </SensorRow>
        ),
        trailing: (
          <SensorRow align="end">
            <Caption>{timeOf(ringing.since)}</Caption>
          </SensorRow>
        ),
        bottom: (
          <ExpandedBottom reach="action" gap={12}>
            <TitleStack title={ringing.label} subtitle={isAlarm ? "Wake up, time's here" : "Your timer has finished"} />
            <div style={{ display: "flex", gap: 10 }}>
              {isAlarm ? <IslandButton onPress={() => dispatch({ type: "ring:snooze", id: ringing.id })}>Snooze</IslandButton> : null}
              <IslandButton tone={{ kind: "accent", color: accent }} onPress={() => dispatch({ type: "ring:dismiss", id: ringing.id })}>
                Stop
              </IslandButton>
            </div>
          </ExpandedBottom>
        ),
      },
    }),
    [ringing.id, ringing.label, isAlarm],
  );

  // Hold it open until answered, as an incoming call does.
  useEffect(() => {
    if (controls.id) controls.expand();
  }, [controls]);

  return null;
};
