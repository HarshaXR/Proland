import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Artwork } from "@/components/islandcn/artwork";
import { Glyph } from "@/components/islandcn/glyph";
import { MusicGlyph } from "@/components/islandcn/glyphs";
import { MinimalPair } from "@/components/islandcn/island-text";
import { PlayerMeter } from "@/components/islandcn/now-playing-activity";
import { islandAccent, islandInk } from "@/components/islandcn/theme";
import { type ActivityOptions, useIsland } from "@/lib/island";
import type { AppState } from "@/shared/types";
import { dispatch } from "@/shared/use-app-state";

import { useArtColor } from "./art-color";

import { HOVER_EVENT, useLayout } from "./layout-context";
import { agentsShowDetail, type AppletName, PageDots, pageContent, PAGES } from "./pages";
import { OSD_ID } from "./osd-island";
import { useExpandedId } from "./use-expanded-id";

const HOME = "home";

/** A live activity takes the island from the pages; the home activity and the volume/brightness indicator do not. */
const isLive = (a: { id: string }) => a.id !== HOME && a.id !== OSD_ID;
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
const DotsPill = ({ visible, page, onSelect }: { visible: boolean; page: number; onSelect: (i: number) => void }) => {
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
      <PageDots page={page} onSelect={onSelect} />
    </div>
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
  const wantExpand = useRef(false);

  const others = island.activities.filter(isLive);
  const pagesAllowed = others.length === 0;
  const mediaLive = media.active && media.playing;
  const homeExpanded = expandedId === HOME;
  const present = mediaLive || open || homeExpanded;
  const shownPage = pagesAllowed ? page : 0;

  // --- Opening and closing -------------------------------------------------------------------

  const openPages = useCallback(
    (at?: number) => {
      if (island.activities.some(isLive)) return;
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

  // A live activity arriving (a timer just started from the Timer applet, say) takes the island:
  // it opens on that activity.
  useEffect(() => {
    if (!pagesAllowed && (open || homeExpanded)) {
      setOpen(false);
      setApplet(null);
      if (homeExpanded) island.expand();
    }
  }, [pagesAllowed, open, homeExpanded, island]);

  // Wide: an agent at work, or the lyrics beside the player. Tall: the applet drawer, the camera.
  const showAgentDetail = agentsShowDetail({ agents, agentIndex, agentDetail });
  const lyricsShown = lyricsOpen && media.active && shownPage === MUSIC_PAGE;
  const layout = !homeExpanded
    ? "normal"
    : lyricsShown || (pagesAllowed && shownPage === AGENTS_PAGE && showAgentDetail)
      ? "wide"
      : pagesAllowed && shownPage === APPLETS_PAGE && (applet === null || applet === "camera" || applet === "todo")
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
          if (island.activities.some(isLive)) island.expand();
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
    window.addEventListener(HOVER_EVENT, onHover);
    return () => {
      window.removeEventListener(HOVER_EVENT, onHover);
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
      if (island.activities.some(isLive)) return;
      if (island.presentation !== "expanded") {
        openPages();
        return;
      }
      turnTo(shownPageRef.current + (g.travel > 0 ? 1 : -1));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || island.activities.some(isLive) || island.presentation !== "expanded") return;
      if (e.key === "ArrowRight") turnTo(shownPageRef.current + 1);
      if (e.key === "ArrowLeft") turnTo(shownPageRef.current - 1);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, [island, openPages, turnTo]);

  // --- Content ---------------------------------------------------------------------------------

  const mediaKey = `${media.active}|${media.title}|${media.artist}|${media.app}|${media.playing}|${media.position}|${media.updated}|${media.duration}|${media.art?.length ?? 0}|${media.canNext}|${media.canPrev}|${artColor}`;
  const lyrics = state.lyrics;
  const lyricsKey = `${lyricsOpen}|${lyrics?.key}|${lyrics?.status}|${lyrics?.lines.length}`;
  const usageKey = JSON.stringify(state.usage);
  const otherKey = `${(settings.hiddenApplets ?? []).join()}|${state.cameras.map((c) => c.name + c.builtIn).join()}|${state.net.online}|${state.net.ssid}|${state.net.signal}|${state.net.latency}|${state.net.kind}`;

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
        openApplet: setApplet,
        cameras: state.cameras,
        net: state.net,
        todos: state.todos,
        hiddenApplets: settings.hiddenApplets ?? [],
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey, agentsKey, shownPage, mediaLive, applet, agentIndex, agentDetail, lyricsKey, usageKey, otherKey]);

  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!present) return;
    island.start(latest.current);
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

  return <DotsPill visible={homeExpanded && pagesAllowed && applet === null} page={shownPage} onSelect={turnTo} />;
};
