import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

import { ArrowLeft01Icon, ArrowRight01Icon, ArrowUp02Icon, Clock01Icon, SparklesIcon } from "@hugeicons/core-free-icons";

import cameraIcon from "@/assets/applets/camera.png";
import filesIcon from "@/assets/applets/files.png";
import stopwatchIcon from "@/assets/applets/stopwatch.png";
import timerIcon from "@/assets/applets/timer.png";
import settingsIcon from "@/assets/applets/settings.png";
import agentsIcon from "@/assets/applets/agents.png";
import focusIcon from "@/assets/applets/focus.png";
import proaiIcon from "@/assets/applets/proai.png";
import todoIcon from "@/assets/applets/todo.png";
import Aurora from "@/components/reactbits/aurora";
import { Glyph } from "@/components/islandcn/glyph";
import { glyphFrom, MusicGlyph, PlayerBackGlyph, PlayerForwardGlyph, PlayerPauseGlyph, PlayerPlayGlyph, TimerGlyph } from "@/components/islandcn/glyphs";
import { IslandButton, IslandRoundButton } from "@/components/islandcn/island-button";
import { ExpandedBottom, SensorRow } from "@/components/islandcn/island-layout";
import { Caption, ContextLabel, ExpandedSubtitle, ExpandedTitle, ExpandedValue } from "@/components/islandcn/island-text";
import { MetricRow } from "@/components/islandcn/metric";
import { PlayerControls, PlayerMeter, PlayerTitle } from "@/components/islandcn/now-playing-activity";
import { islandAccent, islandFont, islandInk, tint } from "@/components/islandcn/theme";
import type { ExpandedContent } from "@/lib/island";
import type { Agent, AgentUsage, AppState, Camera, Lyrics, MediaState, NetState, Todo, TrayFile } from "@/shared/types";
import { dispatch, formatDuration, mediaPositionAt } from "@/shared/use-app-state";

import { AgentLogo, UsageRing } from "./agent-logo";
import { AlbumCover } from "./album-cover";
import { CameraCard } from "./camera-card";
import { LyricsView } from "./lyrics-view";
import { NetworkIcon } from "./network-icon";
import { CalculatorDisplay, CalculatorIcon, CalculatorPad } from "./calculator";
import { MeterDots } from "./meter-dots";
import { PlayerTimeRow, ScrubBar } from "./scrub-bar";
import { TimerDial } from "./timer-dial";
import { TodoList } from "./todo-list";
import { TrayGrid } from "./tray-island";

export const PAGES = ["music", "agents", "applets"] as const;
export type PageName = (typeof PAGES)[number];

/** The drawer: four to a row; Settings is always last and can't be hidden. */
export const APPLETS = ["timer", "stopwatch", "agents", "camera", "files", "network", "todo", "focus", "calculator", "proai", "settings"] as const;
export type AppletName = (typeof APPLETS)[number];

const AgentGlyph = glyphFrom("AgentGlyph", SparklesIcon, { parts: "fill" });
export const StopwatchGlyph = glyphFrom("StopwatchGlyph", Clock01Icon);
const BackGlyph = glyphFrom("BackGlyph", ArrowLeft01Icon);
const NextGlyph = glyphFrom("NextGlyph", ArrowRight01Icon);
const SendGlyph = glyphFrom("SendGlyph", ArrowUp02Icon);

/** Each agent in its maker's colour, tuned to read on the black island. */
const agentColors: Record<string, string> = {
  "Claude Code": "#E07A5A",
  Codex: "#2FC08F",
  "Gemini CLI": "#6FA4FF",
  "Copilot CLI": "#B88CFF",
  "Cursor Agent": "#EDEDED",
  Aider: "#5BD66C",
  OpenCode: "#FFB224",
  Goose: "#FF9466",
  Amp: "#FF6A55",
  "Qwen Code": "#8D7DFF",
};
export const agentColor = (agent: Agent | undefined) => (agent ? (agentColors[agent.name] ?? islandAccent.lagoon) : agentColors["Claude Code"]);

/** An applet's icon at any size: the artwork for the four, a drawn one for Network. */
const appletIcon = (name: AppletName, size: number): ReactNode => {
  if (name === "network") return <NetworkIcon size={size} />;
  if (name === "calculator") return <CalculatorIcon size={size} />;
  const src = { timer: timerIcon, stopwatch: stopwatchIcon, camera: cameraIcon, files: filesIcon, todo: todoIcon, focus: focusIcon, proai: proaiIcon, agents: agentsIcon, settings: settingsIcon }[name];
  return <img src={src} alt="" width={size} height={size} draggable={false} style={{ display: "block", width: size, height: size }} />;
};

const applets: Record<AppletName, { label: string; soon?: boolean }> = {
  timer: { label: "Timer" },
  stopwatch: { label: "Stopwatch" },
  agents: { label: "Agents" },
  camera: { label: "Camera" },
  files: { label: "File tray" },
  network: { label: "Network" },
  todo: { label: "To Do" },
  focus: { label: "Focus" },
  calculator: { label: "Calculator" },
  proai: { label: "ProAI" },
  settings: { label: "Settings" },
};

/** An open applet's body, held clear of the island's rounded edges. */
const AppletBody = ({ children, gap = 10 }: { children: ReactNode; gap?: number }) => (
  <ExpandedBottom reach="inset" gap={0}>
    <div style={{ display: "grid", gap, padding: "4px 12px 12px" }}>{children}</div>
  </ExpandedBottom>
);

const ellipsis = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;

/** Every region, so a page never keeps a region from the one before (updates merge region by region). */
const allRegions = (content: ExpandedContent): ExpandedContent => ({ leading: null, center: null, trailing: null, bottom: null, ...content });

// --- Music -----------------------------------------------------------------------------------

/** The player's cover spot with nothing in it: a dim square with a note. */
const EmptyCover = () => (
  <div style={{ paddingLeft: 3.2, paddingTop: 3.72 }}>
    <div style={{ width: 59.5, height: 59.5, borderRadius: 14, background: islandInk.fill, display: "grid", placeItems: "center" }}>
      <Glyph icon={MusicGlyph} color={islandInk.tertiary} size={26} />
    </div>
  </div>
);

const noop = () => undefined;

/** The small rounded "L" beside the title that opens and closes the lyrics. */
const LyricsButton = ({ open, color, onToggle }: { open: boolean; color: string; onToggle: () => void }) => (
  <button
    type="button"
    aria-label={open ? "Hide lyrics" : "Show lyrics"}
    aria-pressed={open}
    onClick={onToggle}
    style={{
      appearance: "none",
      flex: "none",
      width: 20,
      height: 20,
      borderRadius: 6,
      padding: 0,
      cursor: "pointer",
      display: "grid",
      placeItems: "center",
      fontFamily: islandFont,
      fontSize: 12,
      fontWeight: 700,
      lineHeight: 1,
      border: open ? "none" : `1.25px solid ${islandInk.secondary}`,
      background: open ? color : "transparent",
      color: open ? "#000" : islandInk.secondary,
      transition: "background-color 200ms ease-out, color 200ms ease-out",
    }}
  >
    L
  </button>
);

/** Title and artist as the player sets them, with the lyrics button after the title. */
/** How far the player sits below where the preset puts it. */
const PLAYER_DROP = 8;

/**
 * Light behind the player in the cover's colours: an aurora rising from the island's bottom edge to
 * just under the controls. The island's shape clips it.
 */
const PlayerAurora = ({ colors, playing }: { colors: string[]; playing: boolean }) => (
  <div aria-hidden="true" style={{ position: "absolute", left: -48, right: -48, top: -18, bottom: -40, zIndex: 0, pointerEvents: "none", opacity: 0.62 }}>
    {/* Faster and busier than the component's defaults: taller waves, smaller shapes, two curtains. */}
    <Aurora colorStops={colors} direction="bottom" height={0.52} amplitude={1.6} scale={1.5} layers={2} blend={0.6} glow={0.9} speed={playing ? 1.4 : 0.2} brightness={0.95} mouseInteraction={false} intro={false} persistKey="player" />
  </div>
);

const TitleWithLyrics = ({ title, artist, lyricsOpen, color, onToggle }: { title: string; artist: string; lyricsOpen: boolean; color: string; onToggle: () => void }) => {
  const text = { fontSize: 16, lineHeight: "20px", letterSpacing: 0 } as const satisfies CSSProperties;
  return (
    <div style={{ width: 640, maxWidth: "100%", display: "grid", minWidth: 0, textAlign: "left", paddingLeft: 4.8, marginTop: -5.1 + PLAYER_DROP }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
        <ExpandedTitle style={{ ...text, minWidth: 0 }}>{title}</ExpandedTitle>
        {/* Lowered: level with the title it sat under the island's top edge and lost its top. */}
        <span style={{ flex: "none", display: "flex" }}>
          <LyricsButton open={lyricsOpen} color={color} onToggle={onToggle} />
        </span>
      </div>
      <ExpandedSubtitle color="#898989" style={{ ...text, marginTop: -3.8 }}>
        {artist}
      </ExpandedSubtitle>
    </div>
  );
};

/** The media widget's own small transport, for the narrow column beside the lyrics. */
const MiniControls = ({ media }: { media: MediaState }) => (
  <div className="proland-player" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 2px" }}>
    <IslandRoundButton label="Previous track" color="transparent" size={34} disabled={!media.canPrev} onPress={() => dispatch({ type: "media:prev" })}>
      <PlayerBackGlyph size={26} />
    </IslandRoundButton>
    <IslandRoundButton label={media.playing ? "Pause" : "Play"} color="transparent" size={38} onPress={() => dispatch({ type: "media:toggle" })}>
      {media.playing ? <PlayerPauseGlyph size={24} /> : <PlayerPlayGlyph size={24} />}
    </IslandRoundButton>
    <IslandRoundButton label="Next track" color="transparent" size={34} disabled={!media.canNext} onPress={() => dispatch({ type: "media:next" })}>
      <PlayerForwardGlyph size={26} />
    </IslandRoundButton>
  </div>
);

/** A thin progress bar with the times under it, that runs by itself while playing. */
const MiniProgress = ({ media, color }: { media: MediaState; color: string }) => {
  const bar = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(Date.now());
  const mediaRef = useRef(media);
  mediaRef.current = media;
  useEffect(() => {
    let lastSecond = -1;
    // A timer, not animation frames, which Windows can pause for the island's window.
    const tick = () => {
      const m = mediaRef.current;
      const pos = mediaPositionAt(m, Date.now());
      if (bar.current) bar.current.style.width = `${m.duration ? (pos / m.duration) * 100 : 0}%`;
      const second = Math.floor(pos / 1000);
      if (second !== lastSecond) {
        lastSecond = second;
        setNow(Date.now());
      }
    };
    tick();
    const timer = window.setInterval(tick, 50);
    return () => window.clearInterval(timer);
  }, []);
  const pos = mediaPositionAt(media, now);
  const time = { fontFamily: islandFont, fontSize: 10, color: "#898989", fontVariantNumeric: "tabular-nums" } as const;
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <div style={{ margin: "-9px 0" }}>
        <ScrubBar media={media} color={color} height={4} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <span style={time}>{formatDuration(pos)}</span>
        <span style={time}>{`−${formatDuration(Math.max(0, media.duration - pos))}`}</span>
      </div>
    </div>
  );
};

/** Wide view: the media widget on the left, a hairline, synced lyrics on the right. */
const lyricsLayout = (media: MediaState, lyrics: Lyrics | null, color: string, toggle: () => void, aurora: string[] | null): ExpandedContent => {
  const seed = `${media.title} ${media.artist}`;
  return {
    bottom: (
      <ExpandedBottom reach="inset" gap={0}>
        <div style={{ position: "relative" }}>
        {aurora ? <PlayerAurora colors={aurora} playing={media.playing} /> : null}
        <div style={{ position: "relative", zIndex: 1, display: "grid", gridTemplateColumns: "172px 1px minmax(0, 1fr)", gap: 16, alignItems: "stretch" }}>
          <div style={{ display: "grid", gap: 10, alignContent: "start", minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <AlbumCover trackKey={`${media.app}|${media.title}|${media.artist}`} seed={seed} src={media.art ?? undefined} playing={media.playing} size={52} inset={false} badge={media.appIcon} badgeLabel={media.app} />
              <div style={{ display: "grid", minWidth: 0, gap: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <span style={{ ...ellipsis, fontFamily: islandFont, fontSize: 14, fontWeight: 600, color: islandInk.primary }}>{media.title}</span>
                  <LyricsButton open color={color} onToggle={toggle} />
                </div>
                <span style={{ ...ellipsis, fontFamily: islandFont, fontSize: 12, color: "#898989" }}>{media.artist || "Unknown artist"}</span>
              </div>
            </div>
            <MiniProgress media={media} color={color} />
            <MiniControls media={media} />
          </div>
          <div style={{ background: "rgba(255,255,255,0.14)", borderRadius: 1 }} />
          <LyricsView lyrics={lyrics} media={media} accent={color} />
        </div>
        </div>
      </ExpandedBottom>
    ),
  };
};

const musicPage = (ctx: PageContext): ExpandedContent => {
  const { media, artColor } = ctx;
  if (!media.active) {
    // The player's own layout, dimmed: it reads as "the player, idle" rather than as a message.
    return {
      leading: <EmptyCover />,
      center: <PlayerTitle title="No media" artist="Nothing is playing" />,
      trailing: <MeterDots color={islandInk.tertiary} />,
      bottom: (
        <div style={{ opacity: 0.32, pointerEvents: "none" }} aria-hidden="true">
          <PlayerControls playback={{ kind: "paused", position: 0 }} duration={1} onToggle={noop} onPrevious={noop} onNext={noop} />
        </div>
      ),
    };
  }
  if (ctx.lyricsOpen) return lyricsLayout(media, ctx.lyrics, artColor, ctx.toggleLyrics, ctx.aurora ? ctx.artPalette : null);
  const seed = `${media.title} ${media.artist}`;
  const playback = media.playing ? { kind: "playing" as const, startedAt: media.updated - media.position } : { kind: "paused" as const, position: media.position };
  return {
    leading: (
      <div style={{ paddingTop: PLAYER_DROP }}>
        <AlbumCover trackKey={`${media.app}|${media.title}|${media.artist}`} seed={seed} src={media.art ?? undefined} playing={media.playing} badge={media.appIcon} badgeLabel={media.app} />
      </div>
    ),
    center: <TitleWithLyrics title={media.title} artist={media.artist || "Unknown artist"} lyricsOpen={false} color={artColor} onToggle={ctx.toggleLyrics} />,
    trailing: (
      <div style={{ paddingTop: PLAYER_DROP }}>
        {media.playing ? <PlayerMeter color={artColor} size="expanded" active /> : <MeterDots color={artColor} />}
      </div>
    ),
    bottom: (
      <div className="proland-player" style={{ position: "relative", paddingTop: PLAYER_DROP }}>
      {ctx.aurora ? <PlayerAurora colors={ctx.artPalette} playing={media.playing} /> : null}
      <div style={{ position: "relative", zIndex: 1 }}>
      {/* The time row: in place of the preset's (hidden in CSS), with the scrubber, on one clock. */}
      <div style={{ position: "absolute", zIndex: 2, top: 6.3 + 7 - 11, left: 3.9, right: 5.2 }}>
        <PlayerTimeRow media={media} />
      </div>
      <PlayerControls
        playback={playback}
        duration={Math.max(1000, media.duration)}
        onToggle={() => dispatch({ type: "media:toggle" })}
        onPrevious={media.canPrev ? () => dispatch({ type: "media:prev" }) : undefined}
        onNext={media.canNext ? () => dispatch({ type: "media:next" }) : undefined}
      />
      </div>
      </div>
    ),
  };
};

// --- Agents ----------------------------------------------------------------------------------

/** Drafts by agent, so a draft survives the island rebuilding its content. */
const drafts = new Map<string, string>();

const ReplyBox = ({ agent, accent }: { agent: Agent; accent: string }) => {
  const [text, setText] = useState(() => drafts.get(agent.id) ?? "");
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => setText(drafts.get(agent.id) ?? ""), [agent.id]);

  const blocked = !agent.canReply
    ? "Replies work with Claude Code sessions"
    : agent.replying
      ? "Sending your reply…"
      : agent.working
        ? "It's working: reply when it pauses"
        : null;
  const empty = !text.trim();
  const send = () => {
    if (empty || blocked) return;
    dispatch({ type: "agent:reply", id: agent.id, text: text.trim() });
    drafts.delete(agent.id);
    setText("");
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <input
        ref={input}
        value={text}
        disabled={blocked !== null}
        placeholder={blocked ?? `Reply to ${agent.name} in ${agent.project}`}
        onChange={(e) => {
          setText(e.target.value);
          drafts.set(agent.id, e.target.value);
        }}
        onKeyDown={(e) => {
          // Keys typed here belong to the reply, not to the island's shortcuts.
          e.stopPropagation();
          if (e.key === "Enter") send();
          if (e.key === "Escape") input.current?.blur();
        }}
        style={{
          flex: 1,
          minWidth: 0,
          height: 38,
          padding: "0 14px",
          borderRadius: 12,
          border: "1px solid rgba(255,255,255,0.12)",
          outline: "none",
          background: "rgba(255,255,255,0.08)",
          color: islandInk.primary,
          fontFamily: islandFont,
          fontSize: 14,
        }}
      />
      <IslandRoundButton
        label="Send reply"
        size={38}
        color={blocked || empty ? islandInk.fill : accent}
        iconColor={blocked || empty ? islandInk.tertiary : "#000"}
        disabled={blocked !== null || empty}
        onPress={send}
      >
        <SendGlyph size={18} />
      </IslandRoundButton>
    </div>
  );
};

const StatusDot = ({ working, color }: { working: boolean; color: string }) => (
  <span
    className={working ? "proland-breathe" : undefined}
    style={{ flex: "none", width: 9, height: 9, borderRadius: 5, background: working ? color : islandInk.tertiary, boxShadow: working ? `0 0 8px ${tint(color, 0.8)}` : undefined }}
  />
);

/** The usage that goes with an agent: Claude Code's account, Codex's, or none. */
const usageFor = (name: string, usage: AppState["usage"]): AgentUsage | null => (name === "Claude Code" ? usage.claude : name === "Codex" ? usage.codex : null);

const resetTime = (at: number | null) => {
  if (!at) return "";
  const d = new Date(at);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
};

/** "64% left · resets 3:40 PM" and the week's share, or why there is no number. */
const usageLines = (u: AgentUsage | null): { left: number | null; line: string; week: string } => {
  if (!u) return { left: null, line: "No usage data for this agent", week: "" };
  if (!u.session && u.error) return { left: null, line: u.error, week: "" };
  const left = u.session ? Math.round(100 - u.session.used) : null;
  const line = left === null ? "No session limit reported" : `${left}% left${u.session?.resetsAt ? ` · resets ${resetTime(u.session.resetsAt)}` : ""}`;
  const week = u.week ? `This week: ${Math.round(100 - u.week.used)}% left${u.week.resetsAt ? ` · resets ${resetTime(u.week.resetsAt)}` : ""}` : "";
  return { left, line, week };
};

const agentsHeader = (accent: string) => (
  <SensorRow glyph={<Glyph icon={AgentGlyph} color={accent} size={18} />}>
    <ContextLabel>Agents</ContextLabel>
  </SensorRow>
);

const agentSwitcher = (agents: Agent[], i: number, setIndex: (i: number) => void, caption: ReactNode) => (
  <SensorRow align="end">
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      {caption}
      {agents.length > 1 ? (
        <>
          <IslandRoundButton label="Previous agent" size={26} onPress={() => setIndex((i - 1 + agents.length) % agents.length)}>
            <BackGlyph size={14} />
          </IslandRoundButton>
          <Caption style={{ minWidth: 30, textAlign: "center" }}>{`${i + 1}/${agents.length}`}</Caption>
          <IslandRoundButton label="Next agent" size={26} onPress={() => setIndex((i + 1) % agents.length)}>
            <NextGlyph size={14} />
          </IslandRoundButton>
        </>
      ) : null}
    </div>
  </SensorRow>
);

/**
 * An agent at rest (or none running): the usual-size island, the agent's mark in the middle in a
 * ring of how much usage is left, and the numbers under it. Pressing the mark opens the agent.
 */
const agentRestView = (agent: Agent | undefined, ctx: PageContext): ExpandedContent => {
  const name = agent?.name ?? "Claude Code";
  const accent = agentColor(agent);
  const { left, line, week } = usageLines(usageFor(name, ctx.usage));
  const i = agent ? ctx.agents.indexOf(agent) : 0;
  return {
    leading: agentsHeader(accent),
    trailing: agentSwitcher(ctx.agents, i, ctx.setAgentIndex, <Caption>{agent ? (agent.working ? "Working" : "Idle") : "None running"}</Caption>),
    bottom: (
      <ExpandedBottom reach="inset" gap={6}>
        <div style={{ display: "grid", justifyItems: "center", gap: 6 }}>
          <button
            type="button"
            aria-label={agent ? `Open ${agent.name} in ${agent.project}` : "Claude Code usage"}
            disabled={!agent}
            onClick={() => ctx.setAgentDetail(true)}
            style={{ appearance: "none", border: 0, padding: 0, background: "transparent", cursor: agent ? "pointer" : "default", borderRadius: "50%" }}
          >
            <UsageRing left={left} color={accent} track={tint(accent, 0.18)} size={78} stroke={5}>
              <AgentLogo name={name} color={accent} size={38} />
            </UsageRing>
          </button>
          <span style={{ ...ellipsis, maxWidth: "100%", fontFamily: islandFont, fontSize: 15, fontWeight: 600, color: islandInk.primary }}>
            {agent ? `${agent.name} · ${agent.project}` : "No agents running"}
          </span>
          <span style={{ ...ellipsis, maxWidth: "100%", fontFamily: islandFont, fontSize: 13, color: left === null ? islandInk.tertiary : accent, marginTop: -4 }}>{line}</span>
          {week ? <span style={{ ...ellipsis, maxWidth: "100%", fontFamily: islandFont, fontSize: 12, color: islandInk.secondary, marginTop: -5 }}>{week}</span> : null}
        </div>
      </ExpandedBottom>
    ),
  };
};

/** An agent at work (or opened from its ring): the wide view with its latest message and a reply box. */
const agentDetailView = (agent: Agent, ctx: PageContext): ExpandedContent => {
  const accent = agentColor(agent);
  const i = ctx.agents.indexOf(agent);
  const { left } = usageLines(usageFor(agent.name, ctx.usage));
  const caption = (
    <Caption color={agent.working ? accent : islandInk.secondary}>
      {left !== null ? `${left}% left` : agent.working ? "Working" : "Idle"}
    </Caption>
  );
  return {
    leading: agentsHeader(accent),
    trailing: agentSwitcher(ctx.agents, i, ctx.setAgentIndex, caption),
    bottom: (
      <ExpandedBottom reach="inset" gap={10}>
        <div style={{ display: "grid", gap: 2 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <StatusDot working={agent.working} color={accent} />
            <span style={{ ...ellipsis, fontSize: 18, fontWeight: 600, color: islandInk.primary }}>
              {agent.name} <span style={{ color: islandInk.secondary, fontWeight: 500 }}>· {agent.project}</span>
            </span>
            <span style={{ ...ellipsis, marginLeft: "auto", maxWidth: "45%", flex: "none", fontSize: 13, fontWeight: 600, color: agent.working ? accent : islandInk.secondary }}>
              {agent.working ? agent.activity : "Waiting for you"}
            </span>
          </div>
          {agent.title ? <span style={{ ...ellipsis, fontSize: 13, color: islandInk.secondary, paddingLeft: 17 }}>{agent.title}</span> : null}
        </div>
        <div style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(255,255,255,0.06)" }}>
          <span
            style={{
              display: "-webkit-box",
              WebkitLineClamp: 3,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              fontSize: 13,
              lineHeight: "18px",
              color: agent.lastText ? islandInk.primary : islandInk.tertiary,
            }}
          >
            {agent.lastText || "No messages from it yet."}
          </span>
        </div>
        <ReplyBox agent={agent} accent={accent} />
      </ExpandedBottom>
    ),
  };
};

/** Whether the Agents page shows the wide detail view (an agent at work, or one opened). */
export const agentsShowDetail = (ctx: Pick<PageContext, "agents" | "agentIndex" | "agentDetail">) => {
  const agent = ctx.agents[Math.min(ctx.agentIndex, ctx.agents.length - 1)];
  return !!agent && (agent.working || ctx.agentDetail);
};

const agentsPage = (ctx: PageContext): ExpandedContent => {
  const agent = ctx.agents[Math.min(ctx.agentIndex, ctx.agents.length - 1)];
  return agent && agentsShowDetail(ctx) ? agentDetailView(agent, ctx) : agentRestView(agent, ctx);
};

// --- Applets ---------------------------------------------------------------------------------

const ICON = 60;

/** A drawer icon: the applet's artwork, its name under it. */
const AppIcon = ({ name, onOpen }: { name: AppletName; onOpen: () => void }) => {
  const a = applets[name];
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={a.soon ? `${a.label}, coming soon` : `Open ${a.label}`}
      className="proland-app-icon"
      style={{ appearance: "none", border: 0, background: "transparent", padding: 0, cursor: "pointer", display: "grid", justifyItems: "center", gap: 5, color: islandInk.primary }}
    >
      <span style={{ opacity: a.soon ? 0.5 : 1 }}>{appletIcon(name, ICON)}</span>
      <span style={{ fontFamily: islandFont, fontSize: 11.5, fontWeight: 600, lineHeight: "14px", whiteSpace: "nowrap", opacity: a.soon ? 0.5 : 1 }}>{a.label}</span>
    </button>
  );
};

const appletsPage = (open: (name: AppletName) => void, hidden: string[]): ExpandedContent => ({
  leading: (
    <SensorRow>
      <ContextLabel>Applets</ContextLabel>
    </SensorRow>
  ),
  bottom: (
    <ExpandedBottom reach="inset" gap={0}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", rowGap: 12, columnGap: 4, paddingTop: 2 }}>
        {APPLETS.filter((name) => name === "settings" || !hidden.includes(name)).map((name) => (
          <AppIcon key={name} name={name} onOpen={() => open(name)} />
        ))}
      </div>
    </ExpandedBottom>
  ),
});

/** The top row of an open applet: a back button, its icon and its name. */
const AppletHeader = ({ name, onBack }: { name: AppletName; onBack: () => void }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 8, height: 26 }}>
    <IslandRoundButton label="Back to applets" size={26} onPress={onBack}>
      <BackGlyph size={14} />
    </IslandRoundButton>
    {appletIcon(name, 20)}
    <ContextLabel>{applets[name].label}</ContextLabel>
  </div>
);

const timerApplet = (onBack: () => void): ExpandedContent => ({
  leading: <AppletHeader name="timer" onBack={onBack} />,
  trailing: (
    <SensorRow align="end">
      <Caption>Scroll or drag</Caption>
    </SensorRow>
  ),
  bottom: (
    <AppletBody>
      <TimerDial />
    </AppletBody>
  ),
});

const stopwatchApplet = (onBack: () => void): ExpandedContent => ({
  leading: <AppletHeader name="stopwatch" onBack={onBack} />,
  bottom: (
    <AppletBody>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <ExpandedValue color="#9A8CFF">0:00</ExpandedValue>
        <IslandButton tone={{ kind: "accent", color: "#7B6CFF" }} onPress={() => dispatch({ type: "stopwatch:start" })}>
          Start
        </IslandButton>
      </div>
    </AppletBody>
  ),
});

const cameraApplet = (onBack: () => void, cameras: Camera[]): ExpandedContent => ({
  leading: <AppletHeader name="camera" onBack={onBack} />,
  trailing: (
    <SensorRow align="end">
      <Caption>{cameras.find((c) => c.builtIn)?.name ?? "Built-in camera"}</Caption>
    </SensorRow>
  ),
  bottom: (
    <AppletBody>
      <CameraCard cameras={cameras} />
    </AppletBody>
  ),
});

const networkApplet = (onBack: () => void, net: NetState): ExpandedContent => {
  const color = net.online ? islandAccent.green : islandAccent.red;
  const kind = net.kind === "wifi" ? "Wi-Fi" : net.kind === "ethernet" ? "Ethernet" : "None";
  const name = net.kind === "wifi" ? (net.ssid ?? "Wi-Fi") : net.online ? "Wired connection" : "Not connected";
  return {
    leading: <AppletHeader name="network" onBack={onBack} />,
    trailing: (
      <SensorRow align="end">
        <IslandButton size="compact" fill={false} onPress={() => dispatch({ type: "net:refresh" })}>
          Check now
        </IslandButton>
      </SensorRow>
    ),
    bottom: (
      <AppletBody>
        <div style={{ display: "grid", gap: 2 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span style={{ flex: "none", width: 9, height: 9, borderRadius: 5, background: color, boxShadow: `0 0 8px ${tint(color, 0.8)}` }} />
            <ExpandedTitle>{name}</ExpandedTitle>
          </div>
          <ExpandedSubtitle>{net.online ? "Connected to the internet" : "No internet connection"}</ExpandedSubtitle>
        </div>
        <MetricRow
          metrics={[
            { label: "Signal", value: net.signal !== null ? String(net.signal) : "—", unit: net.signal !== null ? "%" : undefined },
            { label: "Latency", value: net.latency !== null ? String(net.latency) : "—", unit: net.latency !== null ? "ms" : undefined, color },
            { label: "Type", value: kind },
          ]}
        />
      </AppletBody>
    ),
  };
};

const todoApplet = (onBack: () => void, todos: Todo[]): ExpandedContent => ({
  leading: <AppletHeader name="todo" onBack={onBack} />,
  bottom: (
    <AppletBody>
      <TodoList todos={todos} />
    </AppletBody>
  ),
});

const focusApplet = (onBack: () => void): ExpandedContent => ({
  leading: <AppletHeader name="focus" onBack={onBack} />,
  trailing: (
    <SensorRow align="end">
      <Caption>Turns on Do Not Disturb</Caption>
    </SensorRow>
  ),
  bottom: (
    <AppletBody>
      <TimerDial accent="#c7c7cc" noun="focus session" initial={25} onStart={(minutes) => dispatch({ type: "focus:start", minutes })} />
    </AppletBody>
  ),
});

const calculatorApplet = (onBack: () => void): ExpandedContent => ({
  leading: <AppletHeader name="calculator" onBack={onBack} />,
  trailing: (
    <SensorRow align="end">
      <CalculatorDisplay />
    </SensorRow>
  ),
  bottom: (
    <AppletBody gap={0}>
      <CalculatorPad />
    </AppletBody>
  ),
});

const proaiApplet = (onBack: () => void): ExpandedContent => ({
  leading: <AppletHeader name="proai" onBack={onBack} />,
  bottom: (
    <AppletBody>
      <div style={{ display: "grid", justifyItems: "center", gap: 10, padding: "8px 0 4px", textAlign: "center" }}>
        {appletIcon("proai", 52)}
        <span style={{ fontFamily: islandFont, fontSize: 16, fontWeight: 600, lineHeight: "21px", color: islandInk.primary }}>ProAI is only available with Proland MAX.</span>
      </div>
    </AppletBody>
  ),
});

const filesApplet = (onBack: () => void, tray: TrayFile[]): ExpandedContent => ({
  leading: <AppletHeader name="files" onBack={onBack} />,
  trailing: tray.length ? (
    <SensorRow align="end">
      <IslandButton size="compact" fill={false} onPress={() => dispatch({ type: "tray:clear" })}>
        Clear
      </IslandButton>
    </SensorRow>
  ) : null,
  bottom: (
    <AppletBody>
      <TrayGrid files={tray} />
    </AppletBody>
  ),
});

const soonApplet = (name: AppletName, onBack: () => void): ExpandedContent => ({
  leading: <AppletHeader name={name} onBack={onBack} />,
  bottom: (
    <ExpandedBottom reach="inset" gap={2}>
      <ExpandedTitle>Coming soon</ExpandedTitle>
      <ExpandedSubtitle>Drop files here to keep them handy.</ExpandedSubtitle>
    </ExpandedBottom>
  ),
});

// --- Page dots -------------------------------------------------------------------------------

/** The page dots, alone in a small black pill. */
export const PageDots = ({ page, names = [...PAGES], onSelect }: { page: number; names?: string[]; onSelect: (i: number) => void }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 5, height: 16, padding: "0 7px", borderRadius: 8, background: "#000" }}>
    {names.map((name, i) => (
      <button
        key={name}
        type="button"
        aria-label={name === "current" ? "Current activity" : `${name} page`}
        aria-current={i === page}
        onClick={() => onSelect(i)}
        style={{
          appearance: "none",
          border: 0,
          padding: 0,
          cursor: "pointer",
          height: 5,
          width: i === page ? 13 : 5,
          borderRadius: 3,
          background: i === page ? islandInk.primary : islandInk.tertiary,
          transition: "width 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 220ms ease-out",
        }}
      />
    ))}
  </div>
);

// ---------------------------------------------------------------------------------------------

export interface PageContext {
  media: MediaState;
  /** The colour taken from the cover, for the visualiser and the lyrics. */
  artColor: string;
  /** Three of the cover's colours, for the light behind the player. */
  artPalette: string[];
  /** The aurora behind the player (Settings, Island). */
  aurora: boolean;
  lyrics: Lyrics | null;
  lyricsOpen: boolean;
  toggleLyrics: () => void;
  agents: Agent[];
  agentIndex: number;
  setAgentIndex: (i: number) => void;
  agentDetail: boolean;
  setAgentDetail: (open: boolean) => void;
  usage: AppState["usage"];
  applet: AppletName | null;
  openApplet: (name: AppletName | null) => void;
  cameras: Camera[];
  net: NetState;
  todos: Todo[];
  /** Applets turned off in Settings. */
  hiddenApplets: string[];
  tray: TrayFile[];
}

export const pageContent = (name: PageName, ctx: PageContext): ExpandedContent => {
  if (name === "applets" && ctx.applet) {
    const back = () => ctx.openApplet(null);
    if (ctx.applet === "timer") return allRegions(timerApplet(back));
    if (ctx.applet === "stopwatch") return allRegions(stopwatchApplet(back));
    if (ctx.applet === "camera") return allRegions(cameraApplet(back, ctx.cameras));
    if (ctx.applet === "network") return allRegions(networkApplet(back, ctx.net));
    if (ctx.applet === "todo") return allRegions(todoApplet(back, ctx.todos));
    if (ctx.applet === "files") return allRegions(filesApplet(back, ctx.tray));
    if (ctx.applet === "focus") return allRegions(focusApplet(back));
    if (ctx.applet === "calculator") return allRegions(calculatorApplet(back));
    if (ctx.applet === "proai") return allRegions(proaiApplet(back));
    return allRegions(soonApplet(ctx.applet, back));
  }
  switch (name) {
    case "music":
      return allRegions(musicPage(ctx));
    case "agents":
      return allRegions(agentsPage(ctx));
    case "applets":
      return allRegions(appletsPage(ctx.openApplet, ctx.hiddenApplets));
  }
};
