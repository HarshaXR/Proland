import { useEffect, useRef, useState } from "react";

import { Folder01Icon, File01Icon } from "@hugeicons/core-free-icons";

import { Glyph } from "@/components/islandcn/glyph";
import { glyphFrom } from "@/components/islandcn/glyphs";
import { ExpandedBottom, SensorRow } from "@/components/islandcn/island-layout";
import { Caption, CompactText, ContextLabel } from "@/components/islandcn/island-text";
import { islandAccent, islandFont, islandInk } from "@/components/islandcn/theme";
import { useActivity } from "@/components/islandcn/use-activity";
import type { TrayFile } from "@/shared/types";
import { dispatch } from "@/shared/use-app-state";

export const TRAY_DROP_ID = "tray-drop";
const TrayGlyph = glyphFrom("TrayGlyph", Folder01Icon);
const FileGlyph = glyphFrom("FileGlyph", File01Icon);
const yellow = islandAccent.yellow;

/** While a file drag is over the island window, it keeps the mouse so the drop lands here. */
export const trayDrag = { active: false, onChange: () => undefined as void };

/**
 * A drag out of the tray is in progress. Windows sends that drag over the island too, and the
 * island must not take it for a file arriving (it opened its drop zone over the very tray being
 * dragged from).
 */
const outgoing = { active: false, timer: 0 };
const endOutgoing = () => {
  outgoing.active = false;
  window.clearTimeout(outgoing.timer);
};
window.proland?.onDragEnd?.(endOutgoing);

const startOutgoing = (file: string) => {
  outgoing.active = true;
  window.clearTimeout(outgoing.timer);
  // A safety net, in case the end of the drag is never reported.
  outgoing.timer = window.setTimeout(endOutgoing, 20_000);
  window.proland.startDrag(file);
};

const sizeText = (bytes: number | null) => {
  if (bytes === null) return "Folder";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
};

/** One kept file: its thumbnail, its name, a tiny × to let it go; drag it out to use it. */
export const TrayTile = ({ file, size = 64, removable = true }: { file: TrayFile; size?: number; removable?: boolean }) => (
  <div
    className="proland-tray-tile"
    title={`${file.name} · ${sizeText(file.size)}`}
    style={{ position: "relative", display: "grid", justifyItems: "center", gap: 5, width: size + 8, cursor: "grab", touchAction: "none" }}
    draggable={false}
    // The drag starts once the pointer has moved a few pixels with the button down, and is handed
    // to Windows as a real file, so it drops into Explorer, mail, chat, anywhere.
    onPointerDown={(e) => {
      if (e.button !== 0 || (e.target as Element).closest("button")) return;
      const from = { x: e.clientX, y: e.clientY };
      const move = (m: PointerEvent) => {
        if (Math.hypot(m.clientX - from.x, m.clientY - from.y) < 5) return;
        stop();
        startOutgoing(file.path);
      };
      const stop = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", stop);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", stop);
    }}
  >
    <div style={{ width: size, height: size, borderRadius: 12, overflow: "hidden", display: "grid", placeItems: "center", background: "rgba(255,255,255,0.08)" }}>
      {file.thumb ? (
        <img src={file.thumb} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
      ) : (
        <Glyph icon={file.folder ? TrayGlyph : FileGlyph} color={islandInk.secondary} size={size * 0.45} />
      )}
    </div>
    <span style={{ maxWidth: size + 8, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: islandFont, fontSize: 11, color: islandInk.secondary }}>{file.name}</span>
    {removable ? (
      <button
        type="button"
        aria-label={`Remove ${file.name} from the tray`}
        onClick={() => dispatch({ type: "tray:remove", id: file.id })}
        className="proland-tray-x"
        style={{
          position: "absolute",
          top: -6,
          right: -2,
          width: 18,
          height: 18,
          padding: 0,
          border: "1.5px solid #000",
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          background: "#3a3a3c",
          color: islandInk.primary,
          cursor: "pointer",
        }}
      >
        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
          <path d="M1.5 1.5 L6.5 6.5 M6.5 1.5 L1.5 6.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
    ) : null}
  </div>
);

/** The File tray applet's body: everything kept, newest last, scrolling past two rows. */
export const TrayGrid = ({ files }: { files: TrayFile[] }) => {
  if (!files.length) {
    return (
      <div style={{ padding: "10px 0 4px", fontFamily: islandFont, fontSize: 14, lineHeight: "20px", color: islandInk.tertiary }}>
        Drag files onto the island to keep them here, then drag them out wherever you need them.
      </div>
    );
  }
  return (
    <div className="proland-scroll" style={{ maxHeight: 2 * (64 + 26) + 10, overflowY: "auto", paddingTop: 8, paddingRight: 4 }} onWheel={(e) => e.stopPropagation()}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(72px, 1fr))", rowGap: 12, columnGap: 6, justifyItems: "center" }}>
        {files.map((f) => (
          <TrayTile key={f.id} file={f} />
        ))}
      </div>
    </div>
  );
};

/** The island opened for a drag: a zone to drop into, then the files that just arrived. */
const DropActivity = ({ phase, count, added }: { phase: "over" | "added"; count: number; added: TrayFile[] }) => {
  const controls = useActivity(
    () => ({
      id: TRAY_DROP_ID,
      priority: 4,
      label: phase === "over" ? "Drop to add to the File tray" : `Added ${added.length} to the File tray`,
      compact: { leading: <Glyph icon={TrayGlyph} color={yellow} />, trailing: <CompactText color={yellow}>{phase === "over" ? "Drop" : `+${added.length}`}</CompactText> },
      expanded: {
        leading: (
          <SensorRow glyph={<Glyph icon={TrayGlyph} color={yellow} size={18} />}>
            <ContextLabel>File tray</ContextLabel>
          </SensorRow>
        ),
        trailing: (
          <SensorRow align="end">
            <Caption color={yellow}>{phase === "over" ? (count > 1 ? `${count} items` : "Drop to keep") : "Added"}</Caption>
          </SensorRow>
        ),
        bottom: (
          <ExpandedBottom reach="inset" gap={0}>
            {phase === "over" ? (
              <div
                className="proland-drop-zone"
                style={{
                  height: 96,
                  borderRadius: 18,
                  border: `2px dashed ${yellow}`,
                  background: "rgba(255, 214, 10, 0.08)",
                  display: "grid",
                  placeItems: "center",
                  fontFamily: islandFont,
                  fontSize: 15,
                  fontWeight: 600,
                  color: yellow,
                  margin: "4px 8px 8px",
                }}
              >
                Drop to add to the tray
              </div>
            ) : (
              <div style={{ display: "flex", gap: 10, justifyContent: "center", padding: "10px 8px 8px", overflow: "hidden" }}>
                {added.slice(0, 5).map((f) => (
                  <div key={f.id} className="proland-tray-pop">
                    <TrayTile file={f} size={72} removable={false} />
                  </div>
                ))}
              </div>
            )}
          </ExpandedBottom>
        ),
      },
    }),
    [phase, count, added.map((f) => f.id + (f.thumb ? 1 : 0)).join()],
  );
  useEffect(() => {
    if (controls.id) controls.expand();
  }, [controls, phase]);
  return null;
};

/**
 * Files dragged onto the island: it opens into a drop zone while they hover, and on the drop shows
 * the new thumbnails for a moment before folding back. The files join the tray by reference.
 */
export const TrayDropIsland = ({ tray }: { tray: TrayFile[] }) => {
  const [phase, setPhase] = useState<"idle" | "over" | "added">("idle");
  const [count, setCount] = useState(0);
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const depth = useRef(0);
  const before = useRef<Set<string>>(new Set());
  const trayRef = useRef(tray);
  trayRef.current = tray;

  useEffect(() => {
    const hasFiles = (e: DragEvent) => !outgoing.active && !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const setActive = (on: boolean) => {
      trayDrag.active = on;
      trayDrag.onChange();
    };
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current += 1;
      setCount(e.dataTransfer?.items.length ?? 1);
      setPhase("over");
      setActive(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) {
        setPhase((p) => (p === "over" ? "idle" : p));
        setActive(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setActive(false);
      const paths = [...(e.dataTransfer?.files ?? [])].map((f) => window.proland.pathForFile(f)).filter(Boolean);
      if (!paths.length) {
        setPhase("idle");
        return;
      }
      before.current = new Set(trayRef.current.map((f) => f.path));
      setAddedIds(paths);
      setPhase("added");
      dispatch({ type: "tray:add", paths });
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  // The new thumbnails stay up a moment, then the island folds back.
  useEffect(() => {
    if (phase !== "added") return;
    const t = window.setTimeout(() => setPhase("idle"), 2600);
    return () => window.clearTimeout(t);
  }, [phase]);

  const added = tray.filter((f) => addedIds.includes(f.path));
  if (phase === "idle" || (phase === "added" && added.length === 0 && tray.length === 0)) return null;
  return <DropActivity phase={phase} count={count} added={added} />;
};
