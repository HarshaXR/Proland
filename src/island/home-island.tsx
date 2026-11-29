import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Artwork } from "@/components/islandcn/artwork";
import { Glyph } from "@/components/islandcn/glyph";
import { MusicGlyph } from "@/components/islandcn/glyphs";
import { MinimalPair } from "@/components/islandcn/island-text";
import { PlayerMeter } from "@/components/islandcn/now-playing-activity";
import { islandAccent, islandInk } from "@/components/islandcn/theme";
import { type ActivityOptions, useIsland } from "@/lib/island";
import type { AppState } from "@/shared/types";
import { dispatch } from "@/shared/use-app-state";

import Aurora from "@/components/reactbits/aurora";

import { useArtColor, useArtPalette } from "./art-color";
import { BATTERY_ID, BLUETOOTH_ID, CAPS_ID } from "./live-islands";

import { HOVER_EVENT, hoverTarget, useLayout } from "./layout-context";
import { agentsShowDetail, type AppletName, PageDots, pageContent, PAGES } from "./pages";
import { groupFor, useNotchFront } from "./notch-group";
import { OSD_ID } from "./osd-island";
import { PILL_HOVER_OPEN } from "./side-pill";
import { useExpandedId } from "./use-expanded-id";

const HOME = "home";

/** Short notices that come and go without taking the island from the pages. */
const TRANSIENT = new Set([HOME, OSD_ID, CAPS_ID, BLUETOOTH_ID, BATTERY_ID]);
/** A live activity takes the island from the pages; the home activity and short notices do not. */
const isLive = (a: { id: string }) => !TRANSIENT.has(a.id);
const MUSIC_PAGE = PAGES.indexOf("music");
const AGENTS_PAGE = PAGES.indexOf("agents");
const APPLETS_PAGE = PAGES.indexOf("applets");

/** Horizontal travel, in wheel delta, that turns a page. */
const SWIPE_DISTANCE = 60;
/** Quiet time after which the next wheel events start a new swipe. */
const SWIPE_END_MS = 120;
/** Grace before a hover-opened island folds once the pointer leaves it. */
const HOVER_LEAVE_MS = 450;

/** The first shape the engine draws (the pill, or the expanded island). */
const pillBox = () => document.querySelector("[data-islandcn] > div > svg > path")?.getBoundingClientRect() ?? null;

/**
 * The page dots in a small pill of their own. It sits tucked under the island and slides out
 * below it while the pages are open, following the island's bottom edge as it springs.
 */
const DotsPill = ({ visible, page, names, onSelect }: { visible: boolean; page: number; names: string[]; onSelect: (i: number) => void }) => {
  const el = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let frame = 0;
    const loop = () => {
      const box = pillBox();
      if (box && el.current) {
        el.current.style.left = `${box.left + box.width / 2}px`;
        el.current.style.top = `${box.bottom}px`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div
      ref={el}
      data-islandcn-keep=""
      style={{
        position: "fixed",
        zIndex: 49,
        transform: `translate(-50%, ${visible ? 7 : -18}px)`,
        opacity: visible ? 1 : 0,
        pointerEvents: visible ? "auto" : "none",
        transition: visible
          ? "transform 420ms cubic-bezier(0.34, 1.45, 0.5, 1) 120ms, opacity 160ms ease-out 120ms"
          : "transform 220ms cubic-bezier(0.4, 0, 1, 1), opacity 160ms ease-in 60ms",
      }}
    >
      <PageDots page={page} names={names} onSelect={onSelect} />
    </div>
  );
};

/** Strongest at the bottom edge, gone by halfway up. */
const FROM_BOTTOM = "linear-gradient(to top, #000 0%, rgba(0,0,0,0.6) 30%, transparent 58%)";

/**
 * A layer inside the island's own stage, right after the black pill shape and before its content,
 * so what is drawn in it sits on the black but under the cover art and the meter. Put back if the
 * engine ever rebuilds its stage.
 */
const useLayerUnderContent = () => {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = "position:absolute;inset:0;pointer-events:none;";
    let timer = 0;
    const place = () => {
      const pill = document.querySelector("[data-islandcn] > div > svg");
      if (pill && (layer.parentNode !== pill.parentNode || layer.previousSibling !== pill)) pill.after(layer);
    };
    place();
    setHost(layer);
    timer = window.setInterval(place, 500);
    return () => {
      window.clearInterval(timer);
      layer.remove();
    };
  }, []);
  return host;
};

/**
 * While music plays and the island is closed, the cover's colours glow along its bottom edge: the
 * same aurora as behind the open player, scaled to the pill. It is drawn on the black pill, under
 * the cover art and the meter, and follows the pill as it moves.
 */
const MediaGlow = ({ visible, colors }: { visible: boolean; colors: string[] }) => {
  const host = useLayerUnderContent();
  const el = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let frame = 0;
    const loop = () => {
      const box = pillBox();
      const stage = el.current?.parentElement?.parentElement?.getBoundingClientRect();
      if (box && stage && el.current) {
        el.current.style.left = `${box.left - stage.left}px`;
        el.current.style.top = `${box.top - stage.top}px`;
        el.current.style.width = `${box.width}px`;
        el.current.style.height = `${box.height}px`;
        el.current.style.borderRadius = `${box.height / 2}px`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [host]);
  if (!host) return null;
  return createPortal(
    <div
      ref={el}
      style={{
        position: "absolute",
        pointerEvents: "none",
        overflow: "hidden",
        opacity: visible ? 0.85 : 0,
        transition: "opacity 500ms ease-out",
        WebkitMaskImage: FROM_BOTTOM,
        maskImage: FROM_BOTTOM,
      }}
    >
      {/* The same aurora as the open player, rising from the pill's bottom edge. Paused while hidden. */}
      <Aurora colorStops={colors} direction="bottom" height={0.5} amplitude={0.45} scale={0.6} layers={1} blend={1} glow={1.3} speed={1} brightness={1.1} mouseInteraction={false} intro={false} paused={!visible} persistKey="pill" />
    </div>,
    host,
  );
};

/**
 * The island's own content when no live activity needs it: the pages (music, agents, applets).
 * Playing media shows in the pill as cover art and a level meter; pressing it, or pressing the
 * empty pill (or resting on it, with hover open on), opens the pages. Two-finger swipes turn them.
 */
export const HomeIsland = ({ state }: { state: AppState }) => {
  const { media, agents, settings } = state;
  const island = useIsland();
  const expandedId = useExpandedId();
  const { setLayout } = useLayout();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [applet, setApplet] = useState<AppletName | null>(null);
  const [agentIndex, setAgentIndexState] = useState(0);
  const [agentDetail, setAgentDetail] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const toggleLyrics = useCallback(() => setLyricsOpen((o) => !o), []);
  const setAgentIndex = useCallback((i: number) => {
    setAgentIndexState(i);
    setAgentDetail(false);
  }, []);
  const artColor = useArtColor(media.art, `${media.title} ${media.artist}`);
  const artPalette = useArtPalette(media.art, `${media.title} ${media.artist}`);
  // The Settings applet opens the settings window; the others open inside the island.
  const openApplet = useCallback(
    (name: AppletName | null) => {
      if (name === "settings") {
        dispatch({ type: "panel:open" });
        island.collapse();
        return;
      }
      if (name === "agents") {
        setApplet(null);
        setPage(AGENTS_PAGE);
        return;
      }
      setApplet(name);
    },
    [island],
  );
  const wantExpand = useRef(false);

  const mediaLive = media.active && media.playing;
  const homeExpanded = expandedId === HOME;
  const present = mediaLive || open || homeExpanded;
  const shownPage = page;

  // The Current tab: while a live activity other than music runs, it is pinned as the first page,
  // left of Music, Agents and Applets. It is that activity's own open view; the pages follow it.
  const front = useNotchFront();
  const lives = island.activities.filter(isLive).sort((a, b) => a.order - b.order);
  const currentId = lives.find((a) => a.id === expandedId)?.id ?? lives.find((a) => a.id === front)?.id ?? lives[0]?.id ?? null;
  const offset = currentId ? 1 : 0;
  const onCurrent = currentId !== null && expandedId === currentId;
  const dotIndex = onCurrent ? 0 : shownPage + offset;
  const dotNames = currentId ? ["current", ...PAGES] : [...PAGES];

  // --- Opening and closing -------------------------------------------------------------------

  const openPages = useCallback(
    (at?: number) => {
      if (at !== undefined) setPage(at);
      setOpen(true);
      if (island.activities.some((a) => a.id === HOME)) island.expand(HOME);
      else wantExpand.current = true;
    },
    [island],
  );

  const wasExpanded = useRef(false);
  useEffect(() => {
    if (wasExpanded.current && !homeExpanded) {
      // Folding the island closes the pages and any open applet.
      setOpen(false);
      setApplet(null);
      setAgentDetail(false);
    }
    // Pressing the playing-media pill (not the empty pill) means "show me the music".
    if (!wasExpanded.current && homeExpanded && !open) setPage(0);
    wasExpanded.current = homeExpanded;
  }, [homeExpanded, open]);

  // A live activity arriving while the pages are open (a timer started from the Timer applet, say)
  // opens on its Current tab.
  const liveCount = useRef(lives.length);
  useEffect(() => {
    const grew = lives.length > liveCount.current;
    liveCount.current = lives.length;
    if (!grew || !homeExpanded) return;
    const newest = [...lives].sort((a, b) => b.order - a.order)[0];
    setOpen(false);
    setApplet(null);
    if (newest) island.expand(newest.id);
  }, [lives, homeExpanded, island]);

  // Wide: an agent at work, or the lyrics beside the player. Tall: the applet drawer, the camera.
  const showAgentDetail = agentsShowDetail({ agents, agentIndex, agentDetail });
  const lyricsShown = lyricsOpen && media.active && shownPage === MUSIC_PAGE;
  const layout = !homeExpanded
    ? "normal"
    : lyricsShown || (shownPage === AGENTS_PAGE && showAgentDetail)
      ? "wide"
      : shownPage === APPLETS_PAGE && (applet === null || applet === "camera" || applet === "todo" || applet === "files" || applet === "calculator")
        ? "tall"
        : "normal";
  useEffect(() => setLayout(layout), [layout, setLayout]);
  useEffect(() => () => setLayout("normal"), [setLayout]);

  // A press on the empty pill opens the pages (the engine ignores presses with nothing running).
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const hit = (e.target as Element | null)?.closest?.('[data-islandcn-hit="pill"]');
      if (hit && !island.activities.some((a) => a.id !== OSD_ID)) openPages();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [island, openPages]);

  // --- Hover open ------------------------------------------------------------------------------

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const hoverOpened = useRef(false);
  useEffect(() => {
    let openTimer = 0;
    let leaveTimer = 0;
    const onHover = (e: Event) => {
      const hovering = (e as CustomEvent<boolean>).detail;
      window.clearTimeout(openTimer);
      window.clearTimeout(leaveTimer);
      if (hovering) {
        if (!settingsRef.current.hoverOpen || island.presentation === "expanded") return;
        openTimer = window.setTimeout(() => {
          if (island.presentation === "expanded") return;
          hoverOpened.current = true;
          // A running live activity (a timer, the stopwatch) opens itself; otherwise the pages.
          // Resting on a side pill opens that pill's activity; anywhere else, the main one.
          const over = hoverTarget.el;
          const left = over?.closest?.(".proland-side-pill")?.getAttribute("data-activity");
          const right = over?.closest?.('[data-islandcn-hit="bubble"]') ? island.activities.filter(isLive)[1]?.id : undefined;
          if (left || right) island.expand(left || right);
          else if (island.activities.some(isLive)) island.expand();
          else openPages();
        }, Math.max(0, settingsRef.current.hoverDelay));
      } else if (hoverOpened.current) {
        leaveTimer = window.setTimeout(() => {
          // Don't fold away a reply being typed.
          if (document.activeElement instanceof HTMLInputElement) return;
          hoverOpened.current = false;
          if (island.presentation === "expanded") island.collapse();
        }, HOVER_LEAVE_MS);
      }
    };
    const onPillHover = () => {
      hoverOpened.current = true;
    };
    window.addEventListener(HOVER_EVENT, onHover);
    window.addEventListener(PILL_HOVER_OPEN, onPillHover);
    return () => {
      window.removeEventListener(HOVER_EVENT, onHover);
      window.removeEventListener(PILL_HOVER_OPEN, onPillHover);
      window.clearTimeout(openTimer);
      window.clearTimeout(leaveTimer);
    };
  }, [island, openPages]);
  useEffect(() => {
    if (island.presentation !== "expanded") hoverOpened.current = false;
  });

  // --- Swipes ----------------------------------------------------------------------------------

  const turnTo = useCallback((next: number) => {
    setApplet(null);
    setAgentDetail(false);
    setPage(Math.min(PAGES.length - 1, Math.max(0, next)));
  }, []);

  /** Goes to a dot: 0 is the Current tab when there is one; the rest are the pages. */
  const nav = useRef({ currentId, offset, dotIndex, dotCount: dotNames.length });
  nav.current = { currentId, offset, dotIndex, dotCount: dotNames.length };
  const goTo = useCallback(
    (index: number) => {
      const { currentId: cur, offset: off, dotCount } = nav.current;
      const i = Math.min(dotCount - 1, Math.max(0, index));
      if (cur && i === 0) {
        island.expand(cur);
        return;
      }
      if (island.presentation === "expanded" && island.activities.some((a) => a.id === HOME) && nav.current.dotIndex >= off) {
        turnTo(i - off);
        return;
      }
      setApplet(null);
      setAgentDetail(false);
      openPages(i - off);
    },
    [island, turnTo, openPages],
  );

  // Gesture state lives in refs: the listener is re-registered as the island changes, and a
  // fresh `travel` mid-swipe let the touchpad's momentum turn a second page.
  const shownPageRef = useRef(shownPage);
  shownPageRef.current = shownPage;
  const gesture = useRef({ travel: 0, turned: false, quiet: 0, last: 0 });
  useEffect(() => {
    const g = gesture.current;
    const onWheel = (e: WheelEvent) => {
      // The timer dial scrolls itself.
      if ((e.target as Element | null)?.closest?.("[data-dial]")) return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      window.clearTimeout(g.quiet);
      g.quiet = window.setTimeout(() => {
        g.travel = 0;
        g.turned = false;
        g.last = 0;
      }, SWIPE_END_MS);
      // The touchpad's momentum keeps sending events after a turn, each smaller than the last, and
      // the next swipe often starts before they stop. A new swipe shows as a delta that grows again
      // or turns around: start counting afresh then, rather than waiting for the quiet.
      const size = Math.abs(e.deltaX);
      const reversed = g.travel !== 0 && Math.sign(e.deltaX) !== Math.sign(g.travel);
      const surging = g.turned && g.last > 0 && size > g.last * 1.8 && size > 6;
      if (reversed || surging) {
        g.travel = 0;
        g.turned = false;
      }
      g.last = size;
      if (g.turned) return;
      g.travel += e.deltaX;
      if (Math.abs(g.travel) < SWIPE_DISTANCE) return;
      g.turned = true;
      if (island.presentation !== "expanded") {
        if (nav.current.currentId) island.expand(nav.current.currentId);
        else openPages();
        return;
      }
      goTo(nav.current.dotIndex + (g.travel > 0 ? 1 : -1));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || island.presentation !== "expanded") return;
      if (e.key === "ArrowRight") goTo(nav.current.dotIndex + 1);
      if (e.key === "ArrowLeft") goTo(nav.current.dotIndex - 1);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, [island, openPages, goTo]);

  // --- Content ---------------------------------------------------------------------------------

  const mediaKey = `${media.active}|${media.title}|${media.artist}|${media.app}|${media.playing}|${media.position}|${media.updated}|${media.duration}|${media.art?.length ?? 0}|${media.canNext}|${media.canPrev}|${artColor}|${artPalette.join()}|${settings.playerAurora !== false}|${media.appIcon?.length ?? 0}`;
  const lyrics = state.lyrics;
  const lyricsKey = `${lyricsOpen}|${lyrics?.key}|${lyrics?.status}|${lyrics?.lines.length}`;
  const usageKey = JSON.stringify(state.usage);
  const otherKey = `${state.tray.map((f) => f.id + (f.thumb ? 1 : 0)).join()}|${(settings.hiddenApplets ?? []).join()}|${state.cameras.map((c) => c.name + c.builtIn).join()}|${state.net.online}|${state.net.ssid}|${state.net.signal}|${state.net.latency}|${state.net.kind}`;

  // Lyrics are fetched only while their view is open, for the track playing.
  const trackKey = `${media.title}|${media.artist}`;
  useEffect(() => {
    if (lyricsOpen && media.active) dispatch({ type: "lyrics:fetch" });
  }, [lyricsOpen, media.active, trackKey]);
  const agentsKey = agents.map((a) => `${a.id}|${a.working}|${a.activity}|${a.project}|${a.title}|${a.lastText.length}|${a.replying}|${a.canReply}`).join(";");

  const options = useMemo((): ActivityOptions => {
    const seed = `${media.title} ${media.artist}`;
    const art = <Artwork seed={seed} src={media.art ?? undefined} size={22} radius={6} />;
    return {
      id: HOME,
      priority: -1,
      label: mediaLive ? `Playing ${media.title} by ${media.artist} in ${media.app}` : `${PAGES[shownPage]} page`,
      compact: mediaLive
        ? { leading: art, trailing: <PlayerMeter color={artColor} size="compact" active /> }
        : { leading: <Glyph icon={MusicGlyph} color={islandInk.tertiary} />, trailing: null },
      minimal: mediaLive ? <MinimalPair leading={art} trailing={<PlayerMeter color={artColor} size="minimal" active />} /> : undefined,
      expanded: pageContent(PAGES[shownPage], {
        media,
        artColor,
        artPalette,
        aurora: settings.playerAurora !== false,
        lyrics,
        lyricsOpen,
        toggleLyrics,
        agents,
        agentIndex,
        setAgentIndex,
        agentDetail,
        setAgentDetail,
        usage: state.usage,
        applet,
        openApplet: openApplet,
        cameras: state.cameras,
        net: state.net,
        todos: state.todos,
        hiddenApplets: settings.hiddenApplets ?? [],
        tray: state.tray,
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey, agentsKey, shownPage, mediaLive, applet, agentIndex, agentDetail, lyricsKey, usageKey, otherKey]);

  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!present) return;
    const group = groupFor(HOME);
    island.start(group ? { ...latest.current, group } : latest.current);
    if (wantExpand.current) {
      wantExpand.current = false;
      island.expand(HOME);
    }
    return () => island.end(HOME);
  }, [present, island]);

  // A new page, applet or view crossfades in; anything else (media, agents) updates in place.
  const view = `${shownPage}|${applet}|${lyricsShown}|${shownPage === AGENTS_PAGE && showAgentDetail}`;
  const lastView = useRef(view);
  useEffect(() => {
    if (!present) return;
    const { id: _id, alert: _alert, ...content } = options;
    const turned = lastView.current !== view;
    lastView.current = view;
    island.update(HOME, { ...content, transition: turned ? "crossfade" : "update" });
  }, [options, present, view, island]);

  const glowing = settings.playerAurora !== false && mediaLive && island.presentation === "compact" && front === HOME;
  return (
    <>
      <MediaGlow visible={glowing} colors={artPalette} />
      <DotsPill visible={(homeExpanded && applet === null) || onCurrent} page={dotIndex} names={dotNames} onSelect={goTo} />
    </>
  );
};
