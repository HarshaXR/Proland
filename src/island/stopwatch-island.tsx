import { Glyph } from "@/components/islandcn/glyph";
import { CloseGlyph, PauseGlyph, PlayGlyph } from "@/components/islandcn/glyphs";
import { IslandRoundButton } from "@/components/islandcn/island-button";
import { ExpandedSide } from "@/components/islandcn/island-layout";
import { Caption, CompactText, ExpandedValue, MinimalPair, withBubble } from "@/components/islandcn/island-text";
import { islandAccent, islandInk, islandSize, tint } from "@/components/islandcn/theme";
import { TickingTime, type TickingTimeSource } from "@/components/islandcn/ticking-time";
import { useActivity } from "@/components/islandcn/use-activity";
import type { Stopwatch } from "@/shared/types";
import { dispatch } from "@/shared/use-app-state";

import { RollingClock } from "./rolling-clock";
import { StopwatchGlyph } from "./pages";

/** The stopwatch from the Applets drawer: a live activity that counts up until it is reset. */
export const StopwatchIsland = ({ stopwatch }: { stopwatch: Stopwatch }) => {
  const green = islandAccent.green;
  const color = stopwatch.running ? green : islandInk.secondary;
  const source: TickingTimeSource = stopwatch.running ? { kind: "elapsed", since: stopwatch.since - stopwatch.accumulated } : { kind: "fixed", ms: stopwatch.accumulated };
  const key = `${stopwatch.running}|${stopwatch.since}|${stopwatch.accumulated}`;

  useActivity(
    () => ({
      id: "stopwatch",
      priority: 1,
      label: stopwatch.running ? "Stopwatch running" : "Stopwatch paused",
      compact: withBubble(
        {
          leading: <Glyph icon={StopwatchGlyph} color={color} />,
          trailing: (
            <CompactText color={color}>
              <RollingClock source={source} />
            </CompactText>
          ),
        },
        <Glyph icon={StopwatchGlyph} color={color} />,
      ),
      minimal: <MinimalPair leading={<Glyph icon={StopwatchGlyph} color={color} />} trailing={<CompactText color={color}><RollingClock source={source} /></CompactText>} />,
      expanded: {
        leading: (
          <ExpandedSide height={50}>
            <div style={{ display: "flex", gap: 10 }}>
              <IslandRoundButton
                label={stopwatch.running ? "Pause stopwatch" : "Resume stopwatch"}
                color={tint(green, 0.3)}
                iconColor={green}
                size={48}
                onPress={() => dispatch({ type: "stopwatch:toggle" })}
              >
                {stopwatch.running ? <PauseGlyph size={24} /> : <PlayGlyph size={24} />}
              </IslandRoundButton>
              <IslandRoundButton label="Reset stopwatch" size={48} onPress={() => dispatch({ type: "stopwatch:reset" })}>
                <CloseGlyph size={20} />
              </IslandRoundButton>
            </div>
          </ExpandedSide>
        ),
        trailing: (
          <div style={{ display: "grid", justifyItems: "end", textAlign: "right", paddingRight: 10 }}>
            <Caption color={color} style={{ fontSize: islandSize.subtitle, fontWeight: 600, lineHeight: "18px", paddingRight: 2 }}>
              {stopwatch.running ? "Stopwatch" : "Paused"}
            </Caption>
            <ExpandedValue color={color} style={{ marginBottom: -2 }}>
              <RollingClock source={source} />
            </ExpandedValue>
          </div>
        ),
      },
    }),
    [key],
  );
  return null;
};
