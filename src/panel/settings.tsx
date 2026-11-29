import { Bot, ChevronLeft, ChevronRight, Info, LayoutGrid, Monitor, MousePointerClick, RefreshCw, Search } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import cameraIcon from "@/assets/applets/camera.png";
import filesIcon from "@/assets/applets/files.png";
import stopwatchIcon from "@/assets/applets/stopwatch.png";
import timerIcon from "@/assets/applets/timer.png";
import todoIcon from "@/assets/applets/todo.png";
import { Slider } from "@/components/ui/slider";
import { NetworkIcon } from "@/island/network-icon";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { AgentUsage, AppState, DisplaySettings, UpdateState, UsageWindow } from "@/shared/types";
import { dispatch, useAppState } from "@/shared/use-app-state";

// --- Building blocks, after macOS System Settings ---------------------------------------------

const useNow = (ms = 500) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
};

/** A rounded group of rows, with an optional heading above and a note below. */
const Group = ({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) => (
  <section className="space-y-1.5">
    {title ? <h3 className="px-1 text-[13px] font-semibold text-[#e5e5ea]">{title}</h3> : null}
    <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[10px] border border-white/[0.06] bg-white/[0.045]">{children}</div>
    {note ? <p className="px-1 text-[11.5px] leading-snug text-[#98989d]">{note}</p> : null}
  </section>
);

/** One row: what it is on the left, its control on the right. */
const Row = ({ label, detail, children, className }: { label: ReactNode; detail?: ReactNode; children?: ReactNode; className?: string }) => (
  <div className={cn("flex min-h-[42px] items-center gap-4 px-3.5 py-2", className)}>
    <div className="min-w-0 flex-1">
      <div className="truncate text-[13px] text-[#f5f5f7]">{label}</div>
      {detail ? <div className="truncate text-[11.5px] text-[#98989d]">{detail}</div> : null}
    </div>
    {children}
  </div>
);

const MacSwitch = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <Switch checked={checked} onCheckedChange={onChange} aria-label={label} className="data-[state=checked]:bg-[#0a84ff] data-[state=unchecked]:bg-white/20" />
);

const MacSlider = ({ value, min, max, step, onChange, format, label }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string; label: string }) => (
  <div className="flex w-[240px] items-center gap-3">
    <Slider value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} aria-label={label} className="flex-1 [&_[data-slot=slider-range]]:bg-[#0a84ff]" />
    <span className="w-14 text-right font-mono text-[11.5px] tabular-nums text-[#98989d]">{format(value)}</span>
  </div>
);

const MacButton = ({ children, onClick, primary, disabled, className, label }: { children: ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean; className?: string; label?: string }) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className={cn(
      "inline-flex h-[26px] items-center justify-center gap-1.5 rounded-[6px] px-3 text-[12.5px] font-medium transition-[background-color,transform] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40",
      primary ? "bg-[#0a84ff] text-white hover:bg-[#2b95ff]" : "bg-white/[0.12] text-[#f5f5f7] hover:bg-white/[0.18]",
      className,
    )}
  >
    {children}
  </button>
);

const Segmented = <T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) => (
  <div role="radiogroup" className="inline-flex rounded-[7px] bg-black/30 p-[2px]">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={value === o.value}
        onClick={() => onChange(o.value)}
        className={cn(
          "h-[22px] min-w-[72px] rounded-[5px] px-3 text-[12px] font-medium transition-colors",
          value === o.value ? "bg-[#636366] text-white shadow-sm" : "text-[#c7c7cc] hover:text-white",
        )}
      >
        {o.label}
      </button>
    ))}
  </div>
);

const MacInput = (props: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input
    {...props}
    className={cn(
      "h-[26px] rounded-[6px] border border-white/10 bg-black/25 px-2 text-[12.5px] text-[#f5f5f7] outline-none placeholder:text-[#6e6e73] focus:border-[#0a84ff] focus:ring-2 focus:ring-[#0a84ff]/35",
      props.className,
    )}
  />
);

const Empty = ({ children }: { children: ReactNode }) => <div className="px-3.5 py-5 text-center text-[12.5px] text-[#98989d]">{children}</div>;

// --- Sections ---------------------------------------------------------------------------------

const ShapePreview = ({ settings }: { settings: DisplaySettings }) => {
  const notch = settings.shape === "notch";
  const radius = settings.notchRadius;
  const w = 128;
  const h = 36;
  const top = notch ? settings.notchProtrusion : 12;
  const x = 200 - w / 2;
  const join =
    `M${x} 0H${x + w}V${top + h / 2}H${x}Z` +
    (radius > 0 ? `M${x - radius} 0H${x}V${radius}A${radius} ${radius} 0 0 0 ${x - radius} 0ZM${x + w + radius} 0H${x + w}V${radius}A${radius} ${radius} 0 0 1 ${x + w + radius} 0Z` : "");
  return (
    <div className="p-3">
      <svg viewBox="0 0 400 96" className="w-full rounded-[8px]" role="img" aria-label="Preview of the island on the screen">
        <defs>
          <linearGradient id="wall" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3a5f9e" />
            <stop offset="0.55" stopColor="#6b4fa0" />
            <stop offset="1" stopColor="#c0697a" />
          </linearGradient>
        </defs>
        <rect width="400" height="96" fill="url(#wall)" />
        {notch ? <path d={join} fill="#000" /> : null}
        <rect x={x} y={top} width={w} height={h} rx={h / 2} fill="#000" />
      </svg>
    </div>
  );
};

const IslandSection = ({ settings }: { settings: DisplaySettings }) => {
  const notch = settings.shape === "notch";
  const update = (patch: Partial<DisplaySettings>) => dispatch({ type: "settings:update", patch });
  return (
    <>
      <Group>
        <ShapePreview settings={settings} />
        <Row label="Style" detail="A floating pill, or a notch joined to the top edge of the screen">
          <Segmented
            value={settings.shape}
            options={[
              { value: "island", label: "Island" },
              { value: "notch", label: "Notch" },
            ]}
            onChange={(shape) => update({ shape })}
          />
        </Row>
      </Group>
      <Group title="Notch" note={notch ? "Changes apply right away." : "Choose Notch above to use these."}>
        <div className={cn(!notch && "pointer-events-none opacity-45")}>
          <Row label="Corner radius" detail="The curve joining the notch to the screen edge">
            <MacSlider label="Corner radius" value={settings.notchRadius} min={0} max={32} step={1} onChange={(v) => update({ notchRadius: v })} format={(v) => `${v} px`} />
          </Row>
          <div className="mx-3.5 h-px bg-white/[0.07]" />
          <Row label="Protrusion" detail="Extra depth below the edge before the pill begins">
            <MacSlider label="Protrusion" value={settings.notchProtrusion} min={0} max={24} step={1} onChange={(v) => update({ notchProtrusion: v })} format={(v) => `${v} px`} />
          </Row>
        </div>
      </Group>
    </>
  );
};

const OpeningSection = ({ settings }: { settings: DisplaySettings }) => {
  const update = (patch: Partial<DisplaySettings>) => dispatch({ type: "settings:update", patch });
  return (
    <>
      <Group note="A running timer or stopwatch opens itself; otherwise the pages open (Music, Agents, Applets). It folds away when the pointer leaves.">
        <Row label="Open on hover" detail="Rest the pointer on the island to open it">
          <MacSwitch label="Open on hover" checked={settings.hoverOpen} onChange={(hoverOpen) => update({ hoverOpen })} />
        </Row>
        <div className={cn(!settings.hoverOpen && "pointer-events-none opacity-45")}>
          <Row label="Hover delay" detail="How long the pointer rests before it opens">
            <MacSlider label="Hover delay" value={settings.hoverDelay} min={0} max={1500} step={50} onChange={(v) => update({ hoverDelay: v })} format={(v) => `${v} ms`} />
          </Row>
        </div>
      </Group>
      <Group note="100% is the island's own timing.">
        <Row label="Opening speed" detail="How fast the island springs open">
          <MacSlider label="Opening speed" value={Math.round((settings.openSpeed ?? 1) * 100)} min={50} max={250} step={10} onChange={(v) => update({ openSpeed: v / 100 })} format={(v) => `${v}%`} />
        </Row>
      </Group>
    </>
  );
};

/** The island's applets, in drawer order, with their icons. */
const appletList = [
  { id: "timer", label: "Timer", detail: "A dial for a countdown", icon: timerIcon },
  { id: "stopwatch", label: "Stopwatch", detail: "Counts up on the island", icon: stopwatchIcon },
  { id: "camera", label: "Camera", detail: "Your built-in camera, in a 16:9 card", icon: cameraIcon },
  { id: "files", label: "File tray", detail: "Coming soon", icon: filesIcon },
  { id: "network", label: "Network", detail: "Connection, signal and latency", icon: null },
  { id: "todo", label: "To Do", detail: "A quick list, kept between launches", icon: todoIcon },
] as const;

const AppletsSection = ({ settings }: { settings: DisplaySettings }) => {
  const hidden = settings.hiddenApplets ?? [];
  const setShown = (id: string, shown: boolean) =>
    dispatch({ type: "settings:update", patch: { hiddenApplets: shown ? hidden.filter((h) => h !== id) : [...hidden.filter((h) => h !== id), id] } });
  const visible = appletList.length - hidden.length;
  return (
    <Group note={`${visible} of ${appletList.length} shown on the island's Applets page. A running timer or stopwatch stays on the island either way.`}>
      {appletList.map((a) => (
        <Row
          key={a.id}
          label={
            <span className="flex items-center gap-2.5">
              {a.icon ? <img src={a.icon} alt="" className="size-[26px]" draggable={false} /> : <NetworkIcon size={26} />}
              {a.label}
            </span>
          }
          detail={<span className="pl-[36px]">{a.detail}</span>}
        >
          <MacSwitch label={`Show ${a.label}`} checked={!hidden.includes(a.id)} onChange={(v) => setShown(a.id, v)} />
        </Row>
      ))}
    </Group>
  );
};

const resetText = (at: number | null) => (at ? `resets ${new Date(at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "");

const UsageBar = ({ label, win }: { label: string; win: UsageWindow | null }) => {
  const used = win ? Math.round(win.used) : null;
  const color = used === null ? "bg-white/20" : used > 85 ? "bg-[#ff453a]" : used > 60 ? "bg-[#ff9f0a]" : "bg-[#0a84ff]";
  return (
    <Row label={label} detail={win ? `${100 - (used ?? 0)}% left · ${resetText(win.resetsAt)}` : "Not reported"}>
      <div className="h-1.5 w-[200px] overflow-hidden rounded-full bg-white/15">
        <div className={cn("h-full rounded-full transition-[width] duration-700", color)} style={{ width: `${used ?? 0}%` }} />
      </div>
      <span className="w-10 text-right font-mono text-[11.5px] tabular-nums text-[#98989d]">{used === null ? "—" : `${used}%`}</span>
    </Row>
  );
};

const UsageGroup = ({ name, usage, note }: { name: string; usage: AgentUsage | null; note: string }) => (
  <Group title={name} note={note}>
    {!usage ? (
      <Empty>Not signed in on this PC</Empty>
    ) : (
      <>
        {usage.plan ? <Row label="Plan">{<span className="text-[12.5px] capitalize text-[#98989d]">{usage.plan}</span>}</Row> : null}
        <UsageBar label="Current session" win={usage.session} />
        <UsageBar label="This week" win={usage.week} />
        {usage.error ? <Row label={<span className="text-[#ff9f0a]">{usage.error}</span>} /> : null}
      </>
    )}
  </Group>
);

const AgentsSection = ({ state }: { state: AppState }) => (
  <>
    <Group title="Running Now">
      {state.agents.length === 0 ? (
        <Empty>No agents running</Empty>
      ) : (
        state.agents.map((a) => (
          <Row key={a.id} label={`${a.name} · ${a.project}`} detail={a.working ? a.activity : a.title || "Idle"}>
            <span className={cn("size-2 rounded-full", a.working ? "bg-[#32d74b] shadow-[0_0_8px_#32d74b]" : "bg-white/25")} />
            <span className="w-14 text-right text-[11.5px] text-[#98989d]">{a.working ? "Working" : "Idle"}</span>
          </Row>
        ))
      )}
    </Group>
    <UsageGroup name="Claude Code" usage={state.usage.claude} note="From your Claude Code sign-in on this PC, the same numbers /usage shows. Checked every 3 minutes." />
    <UsageGroup name="Codex" usage={state.usage.codex} note="From the rate limits Codex records in its own logs, as of its last run." />
    <div className="flex justify-end">
      <MacButton onClick={() => dispatch({ type: "usage:refresh" })}>
        <RefreshCw className="size-3.5" /> Refresh Usage
      </MacButton>
    </div>
  </>
);

/** What the updater is doing, in a sentence. */
const updateText = (u: UpdateState) => {
  switch (u.status) {
    case "checking":
      return "Checking for updates…";
    case "current":
      return "Proland is up to date.";
    case "downloading":
      return `Downloading ${u.version ?? "the update"}… ${u.progress}%`;
    case "ready":
      return `Version ${u.version} is ready. Restart Proland to finish updating.`;
    case "error":
      return `Couldn't check for updates: ${u.error ?? "unknown error"}`;
    case "dev":
      return "This is the development build. Updates work in the installed app.";
    default:
      return "Proland checks for updates when it starts and every six hours.";
  }
};

const UpdatesGroup = ({ update }: { update: UpdateState }) => (
  <Group title="Updates" note="New versions come from Proland's GitHub releases. They download in the background and install when Proland restarts.">
    <Row label={`Version ${update.current || "—"}`} detail={updateText(update)}>
      {update.status === "ready" ? (
        <MacButton primary onClick={() => dispatch({ type: "update:install" })}>
          Restart to Update
        </MacButton>
      ) : (
        <MacButton disabled={update.status === "checking" || update.status === "downloading"} onClick={() => dispatch({ type: "update:check" })}>
          <RefreshCw className={cn("size-3.5", update.status === "checking" && "animate-spin")} /> Check for Updates
        </MacButton>
      )}
    </Row>
    {update.status === "downloading" ? (
      <div className="px-3.5 pb-3">
        <div className="h-1 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-[#0a84ff] transition-[width] duration-300" style={{ width: `${update.progress}%` }} />
        </div>
      </div>
    ) : null}
  </Group>
);

const AboutSection = ({ update }: { update: UpdateState }) => (
  <>
    <Group>
      <div className="flex flex-col items-center gap-2 py-6">
        <div className="h-7 w-20 rounded-full bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.15),0_8px_24px_rgba(0,0,0,0.5)]" />
        <div className="pt-2 text-[17px] font-semibold text-[#f5f5f7]">Proland</div>
        <div className="text-[12px] text-[#98989d]">An island for Windows · built with islandcn</div>
      </div>
    </Group>
    <UpdatesGroup update={update} />
    <Group title="Shortcuts">
      <Row label="Open Settings">
        <kbd className="rounded-[5px] bg-white/10 px-1.5 py-0.5 font-sans text-[11.5px] text-[#c7c7cc]">Ctrl + Alt + I</kbd>
      </Row>
      <Row label="Change island page">
        <span className="text-[12px] text-[#98989d]">Two-finger swipe, or ← →</span>
      </Row>
      <Row label="Close the island">
        <span className="text-[12px] text-[#98989d]">Click anywhere, or Esc</span>
      </Row>
    </Group>
  </>
);

// --- The window -------------------------------------------------------------------------------

type SectionId = "island" | "opening" | "applets" | "agents" | "about";

const sections: { id: SectionId; label: string; icon: typeof Monitor; tile: string; group: number }[] = [
  { id: "island", label: "Island", icon: Monitor, tile: "from-[#5e5ce6] to-[#4240c4]", group: 0 },
  { id: "opening", label: "Opening", icon: MousePointerClick, tile: "from-[#0a84ff] to-[#0866d0]", group: 0 },
  { id: "applets", label: "Applets", icon: LayoutGrid, tile: "from-[#ff9f0a] to-[#e07d00]", group: 1 },
  { id: "agents", label: "Agents", icon: Bot, tile: "from-[#e07a5a] to-[#c25a3a]", group: 1 },
  { id: "about", label: "About", icon: Info, tile: "from-[#8e8e93] to-[#6c6c70]", group: 2 },
];

const Tile = ({ icon: Icon, tile, size = 22 }: { icon: typeof Monitor; tile: string; size?: number }) => (
  <span className={cn("grid shrink-0 place-items-center rounded-[6px] bg-gradient-to-b text-white shadow-[inset_0_0.5px_0_rgba(255,255,255,0.35)]", tile)} style={{ width: size, height: size }}>
    <Icon className="size-[60%]" strokeWidth={2.25} />
  </span>
);

const drag = { WebkitAppRegion: "drag" } as React.CSSProperties;
const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;

export const Settings = () => {
  const state = useAppState();
  const [active, setActive] = useState<SectionId>("island");
  const [history, setHistory] = useState<SectionId[]>([]);
  const [query, setQuery] = useState("");

  const shown = useMemo(() => sections.filter((s) => s.label.toLowerCase().includes(query.trim().toLowerCase())), [query]);
  const go = (id: SectionId) => {
    if (id === active) return;
    setHistory((h) => [...h, active]);
    setActive(id);
  };
  const back = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setActive(prev);
  };

  if (!state) return null;
  const current = sections.find((s) => s.id === active) ?? sections[0];

  return (
    <div className="flex h-screen select-none overflow-hidden bg-[#1e1e20] font-sans text-[#f5f5f7] antialiased">
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-black/40 bg-[#29292c]">
        <div className="h-10 shrink-0" style={drag} />
        <div className="px-3 pb-2" style={noDrag}>
          <label className="flex h-[28px] items-center gap-1.5 rounded-[7px] bg-white/[0.08] px-2 text-[#98989d] focus-within:ring-2 focus-within:ring-[#0a84ff]/50">
            <Search className="size-3.5" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="min-w-0 flex-1 bg-transparent text-[13px] text-[#f5f5f7] outline-none placeholder:text-[#8e8e93]" />
          </label>
        </div>
        <nav className="flex-1 overflow-y-auto px-2.5 pb-3" style={noDrag}>
          <button type="button" onClick={() => go("about")} className="mb-3 flex w-full items-center gap-2.5 rounded-[8px] px-2 py-2 text-left hover:bg-white/[0.06]">
            <span className="grid size-9 place-items-center rounded-full bg-gradient-to-b from-[#3a3a3c] to-[#1c1c1e] shadow-inner">
              <span className="h-[9px] w-[22px] rounded-full bg-black ring-1 ring-white/20" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold">Proland</span>
              <span className="block truncate text-[11px] text-[#98989d]">Island for Windows</span>
            </span>
          </button>
          {shown.map((s, i) => (
            <div key={s.id}>
              {i > 0 && shown[i - 1].group !== s.group ? <div className="h-3" /> : null}
              <button
                type="button"
                onClick={() => go(s.id)}
                aria-current={active === s.id ? "page" : undefined}
                className={cn("flex h-[30px] w-full items-center gap-2.5 rounded-[6px] px-2 text-left text-[13px]", active === s.id ? "bg-[#0a5ccf] text-white" : "text-[#e5e5ea] hover:bg-white/[0.06]")}
              >
                <Tile icon={s.icon} tile={s.tile} />
                <span className="truncate">{s.label}</span>
              </button>
            </div>
          ))}
          {shown.length === 0 ? <p className="px-2 pt-2 text-[12px] text-[#98989d]">No Results</p> : null}
        </nav>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[52px] shrink-0 items-center gap-1 px-4" style={drag}>
          <div className="flex items-center" style={noDrag}>
            <button type="button" aria-label="Back" disabled={!history.length} onClick={back} className="rounded-md p-1 text-[#c7c7cc] hover:bg-white/10 disabled:opacity-30">
              <ChevronLeft className="size-4" />
            </button>
            <button type="button" aria-label="Forward" disabled className="rounded-md p-1 text-[#c7c7cc] opacity-30">
              <ChevronRight className="size-4" />
            </button>
          </div>
          <h1 className="ml-1 text-[15px] font-semibold">{current.label}</h1>
        </header>
        <div className="flex-1 overflow-y-auto px-7 pb-8" key={active}>
          <div className="settings-enter mx-auto max-w-[560px] space-y-5 pt-1">
            {active === "island" ? <IslandSection settings={state.settings} /> : null}
            {active === "opening" ? <OpeningSection settings={state.settings} /> : null}
            {active === "applets" ? <AppletsSection settings={state.settings} /> : null}
            {active === "agents" ? <AgentsSection state={state} /> : null}
            {active === "about" ? <AboutSection update={state.update} /> : null}
          </div>
        </div>
      </main>
    </div>
  );
};
