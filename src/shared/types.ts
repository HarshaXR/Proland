/** State shared between the Electron main process, the island window and the control panel. */

export type TimerState = { kind: "running"; endsAt: number } | { kind: "paused"; remaining: number };

export interface Timer {
  id: string;
  label: string;
  /** Full length in ms. */
  duration: number;
  state: TimerState;
}

export interface Alarm {
  id: string;
  label: string;
  hour: number;
  minute: number;
  /** Weekdays it repeats on, 0 = Sunday. Empty means once. */
  days: number[];
  enabled: boolean;
  /** Epoch ms of a pending snooze, or null. */
  snoozeUntil: number | null;
}

/** Something that is going off right now and needs the user. */
export interface Ringing {
  id: string;
  kind: "alarm" | "timer";
  /** The alarm or timer it came from. */
  sourceId: string;
  label: string;
  since: number;
}

/** What Windows' media session reports: whatever app is playing (Spotify, a browser, ...). */
export interface MediaState {
  active: boolean;
  /** Friendly name of the app playing, such as "Spotify". */
  app: string;
  title: string;
  artist: string;
  album: string;
  playing: boolean;
  /** Position in ms at `updated`. */
  position: number;
  duration: number;
  /** Epoch ms the position was taken. */
  updated: number;
  canNext: boolean;
  canPrev: boolean;
  canSeek: boolean;
  /** Cover art as a data URL. */
  art: string | null;
}

/** An AI coding agent seen on this PC. */
export interface Agent {
  id: string;
  /** "Claude Code", "Codex", "Gemini CLI", ... */
  name: string;
  /** Folder it works in, or where it runs (for agents without a transcript). */
  project: string;
  /** Its latest step, such as "Editing main.js". */
  activity: string;
  title: string;
  /** The agent's latest message, shortened. */
  lastText: string;
  working: boolean;
  lastActive: number;
  /** A reply can be sent from the island (Claude Code sessions). */
  canReply: boolean;
  /** A reply is on its way. */
  replying: boolean;
}

/** A stopwatch: running since `since` with `accumulated` before it, or paused at `accumulated`. */
export interface Stopwatch {
  running: boolean;
  since: number;
  accumulated: number;
}

export interface DisplaySettings {
  /** A floating pill, or a notch joined to the top edge of the screen. */
  shape: "island" | "notch";
  /** Radius of the curve joining the notch to the screen edge, px. */
  notchRadius: number;
  /** How far the notch reaches down past the screen edge before its pill starts, px. */
  notchProtrusion: number;
  /** Open the island when the pointer rests on it. */
  hoverOpen: boolean;
  /** How long the pointer rests before it opens, ms. */
  hoverDelay: number;
  /** Speed of the opening animation: 1 is the engine's own, 2 twice as fast. */
  openSpeed: number;
  /** Applets left off the island's Applets page. */
  hiddenApplets: string[];
}

export interface NetState {
  online: boolean;
  kind: "wifi" | "ethernet" | "none";
  ssid: string | null;
  /** Wi-Fi signal, 0 to 100. */
  signal: number | null;
  /** Round trip to the connectivity check, ms. */
  latency: number | null;
  checkedAt: number;
}

/** A camera Windows knows of; built in means mounted in the PC itself (no external or virtual ones). */
export interface Camera {
  name: string;
  builtIn: boolean;
}

/** One usage window: how much of it is used, and when it resets. */
export interface UsageWindow {
  /** Percent used, 0 to 100. */
  used: number;
  resetsAt: number | null;
}

export interface AgentUsage {
  plan: string | null;
  /** The short window (Claude's 5 hours, Codex's primary). */
  session: UsageWindow | null;
  /** The weekly window. */
  week: UsageWindow | null;
  error: string | null;
  fetchedAt: number;
}

export interface LyricWord {
  /** When the word is sung, ms into the track, and when it ends. */
  t: number;
  end: number;
  /** The word, with the space after it when one follows. */
  text: string;
}

export interface LyricLine {
  /** When the line starts, ms into the track, and when it ends. */
  t: number;
  end?: number;
  text: string;
  /** Word timing, when the source has it. */
  words?: LyricWord[];
}

export interface Lyrics {
  /** "title|artist" of the track they belong to. */
  key: string;
  status: "loading" | "synced" | "plain" | "none" | "error";
  lines: LyricLine[];
  plain: string;
  /** Lines carry word timing (sung word by word, not line by line). */
  wordSynced?: boolean;
  /** Where they came from, credited in the view: "Better Lyrics" or "LRCLIB". */
  source?: string;
}

export interface Todo {
  id: string;
  text: string;
  done: boolean;
}

/** A volume or brightness change, shown briefly on the island. */
export interface Osd {
  kind: "volume" | "brightness";
  /** 0 to 100. */
  level: number;
  muted: boolean;
  /** When it changed, epoch ms. */
  at: number;
}

/** Where the app is with updates. "dev": the development build, which can't update itself. */
export interface UpdateState {
  status: "idle" | "checking" | "current" | "downloading" | "ready" | "error" | "dev";
  /** The version found, when there is one. */
  version: string | null;
  /** Download progress, 0 to 100. */
  progress: number;
  error: string | null;
  /** The version running now. */
  current: string;
}

export interface AppState {
  timers: Timer[];
  alarms: Alarm[];
  ringing: Ringing[];
  media: MediaState;
  agents: Agent[];
  net: NetState;
  /** Bumped when the panel asks the island to show the network status. */
  netPeek: number;
  settings: DisplaySettings;
  stopwatch: Stopwatch | null;
  cameras: Camera[];
  todos: Todo[];
  osd: Osd | null;
  update: UpdateState;
  usage: { claude: AgentUsage | null; codex: AgentUsage | null };
  lyrics: Lyrics | null;
}

export type Action =
  | { type: "timer:add"; label: string; duration: number }
  | { type: "timer:toggle"; id: string }
  | { type: "timer:cancel"; id: string }
  | { type: "alarm:add"; alarm: Omit<Alarm, "id" | "snoozeUntil"> }
  | { type: "alarm:update"; id: string; patch: Partial<Omit<Alarm, "id">> }
  | { type: "alarm:remove"; id: string }
  | { type: "ring:dismiss"; id: string }
  | { type: "ring:snooze"; id: string }
  | { type: "media:toggle" }
  | { type: "media:next" }
  | { type: "media:prev" }
  | { type: "media:seek"; position: number }
  | { type: "settings:update"; patch: Partial<DisplaySettings> }
  | { type: "agent:reply"; id: string; text: string }
  | { type: "stopwatch:start" }
  | { type: "lyrics:fetch" }
  | { type: "update:check" }
  | { type: "update:install" }
  | { type: "todo:set"; todos: Todo[] }
  | { type: "usage:refresh" }
  | { type: "stopwatch:toggle" }
  | { type: "stopwatch:reset" }
  | { type: "net:refresh" }
  | { type: "net:peek" }
  | { type: "panel:open" };

export interface Bridge {
  getState(): Promise<AppState>;
  dispatch(action: Action): void;
  onState(listener: (state: AppState) => void): () => void;
  /** Island window only: whether the cursor is over something clickable. */
  setInteractive(interactive: boolean): void;
  /** Island window only: take the keyboard while open. */
  focusIsland(): void;
  /** Island window only: give the keyboard back once closed. */
  releaseIsland(): void;
  onBlur(listener: () => void): () => void;
}

declare global {
  interface Window {
    proland: Bridge;
  }
}
