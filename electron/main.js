// Electron main process: owns the app state, the windows, the tray, alarms, the network check,
// the system media session and the list of AI agents at work.
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, net, screen, Tray } from "electron";
import updater from "electron-updater";

const { autoUpdater } = updater;

const here = path.dirname(fileURLToPath(import.meta.url));
const devUrl = process.env.VITE_DEV_SERVER_URL;
const statePath = () => path.join(app.getPath("userData"), "proland-state.json");


if (!app.requestSingleInstanceLock()) app.quit();

// ---------------------------------------------------------------------------------------------
// State

/** @type {import("../src/shared/types").AppState} */
let state = {
  timers: [],
  alarms: [],
  ringing: [],
  media: { active: false, app: "", title: "", artist: "", album: "", playing: false, position: 0, duration: 0, updated: 0, canNext: false, canPrev: false, canSeek: false, art: null },
  agents: [],
  net: { online: true, kind: "none", ssid: null, signal: null, latency: null, checkedAt: 0 },
  netPeek: 0,
  stopwatch: null,
  cameras: [],
  todos: [],
  osd: null,
  update: { status: "idle", version: null, progress: 0, error: null, current: "" },
  usage: { claude: null, codex: null },
  lyrics: null,
  settings: { shape: "island", notchRadius: 12, notchProtrusion: 0, hoverOpen: false, hoverDelay: 300, openSpeed: 1, hiddenApplets: [] },
};

const load = () => {
  try {
    const saved = JSON.parse(fs.readFileSync(statePath(), "utf8"));
    state.alarms = Array.isArray(saved.alarms) ? saved.alarms : [];
    state.todos = Array.isArray(saved.todos) ? saved.todos : [];
    if (saved.settings && typeof saved.settings === "object") state.settings = { ...state.settings, ...saved.settings };
  } catch {
    // First run, or an unreadable file: start empty.
  }
};

let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(statePath(), JSON.stringify({ alarms: state.alarms, settings: state.settings, todos: state.todos }), () => undefined);
  }, 300);
};

const broadcast = () => {
  for (const win of [islandWin, panelWin]) {
    if (win && !win.isDestroyed()) win.webContents.send("state", state);
  }
};

const set = (patch) => {
  state = { ...state, ...patch };
  broadcast();
};

const ring = (kind, sourceId, label) => {
  if (state.ringing.some((r) => r.sourceId === sourceId)) return;
  set({ ringing: [...state.ringing, { id: randomUUID(), kind, sourceId, label, since: Date.now() }] });
};

// ---------------------------------------------------------------------------------------------
// System helper: what Windows' media session is playing, and agent processes (PowerShell, WinRT)

let helper = null;
let helperBuffer = "";
const arts = new Map();
/** @type {Array<{pid:number,name:string,host:string,cpu:number,started:number}>} */
let agentProcs = [];

/** Web apps installed from a browser report their site; name the ones people use for music. */
const webApps = { "music.apple.com": "Apple Music", "open.spotify.com": "Spotify", "music.youtube.com": "YouTube Music", "www.youtube.com": "YouTube", "soundcloud.com": "SoundCloud", "music.amazon.com": "Amazon Music", "tidal.com": "TIDAL", "listen.tidal.com": "TIDAL", "www.deezer.com": "Deezer" };

/** "Spotify.exe" → "Spotify", "MSEdge" → "Edge", a packaged app id → its name, a web app → its site's name. */
const appName = (id) => {
  if (!id) return "";
  const site = /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)-[A-Za-z0-9]+_/i.exec(id)?.[1]?.toLowerCase();
  if (site) return webApps[site] ?? site.replace(/^www\./, "");
  const known = { msedge: "Edge", chrome: "Chrome", "308046b0af4a39cb": "Firefox", firefox: "Firefox", spotify: "Spotify", "microsoft.zunemusic": "Media Player", "microsoft.zunevideo": "Movies & TV", vlc: "VLC", brave: "Brave", opera: "Opera", "applemusic": "Apple Music", "appleinc.applemusicwin": "Apple Music" };
  const base = id.split("!")[0].split("_")[0].replace(/\.exe$/i, "");
  return known[base.toLowerCase()] ?? base.split(".").pop() ?? base;
};

const onHelperLine = (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.t === "art") {
    if (msg.data) arts.set(msg.key, msg.data);
    if (state.media.active && msg.key === mediaArtKey) set({ media: { ...state.media, art: msg.data ?? null } });
  } else if (msg.t === "media") {
    if (!msg.active) {
      // Players drop their session for a moment between tracks: only call it stopped if it stays so,
      // or the cover would vanish and come back instead of turning to the next one.
      clearTimeout(inactiveTimer);
      inactiveTimer = setTimeout(() => {
        mediaArtKey = "";
        set({ media: { ...state.media, active: false, playing: false } });
      }, 1500);
      return;
    }
    clearTimeout(inactiveTimer);
    mediaArtKey = msg.artKey;
    // Some players (Apple Music on the web) give Windows no track length: look it up instead.
    const reported = Math.max(0, msg.duration || 0);
    const lengthKey = `${msg.title}|${msg.artist}`;
    if (!reported && msg.title && !lengths.has(lengthKey)) void lookUpLength(msg.title, msg.artist, msg.album);
    set({
      media: {
        active: true,
        app: appName(msg.app),
        title: msg.title || "",
        artist: msg.artist || "",
        album: msg.album || "",
        playing: !!msg.playing,
        position: Math.max(0, msg.position || 0),
        duration: Math.max(0, msg.duration || 0) || lengths.get(`${msg.title}|${msg.artist}`) || 0,
        updated: msg.updated || Date.now(),
        canNext: !!msg.canNext,
        canPrev: !!msg.canPrev,
        canSeek: !!msg.canSeek,
        art: arts.get(msg.artKey) ?? null,
      },
    });
  } else if (msg.t === "volume") {
    // The first reading after the helper starts is where things are, not a change.
    const first = !volumeSeen;
    volumeSeen = true;
    if (!first) set({ osd: { kind: "volume", level: msg.level, muted: !!msg.muted, at: Date.now() } });
  } else if (msg.t === "brightness") {
    if (!msg.initial) set({ osd: { kind: "brightness", level: msg.level, muted: false, at: Date.now() } });
  } else if (msg.t === "cameras") {
    set({ cameras: Array.isArray(msg.list) ? msg.list : msg.list ? [msg.list] : [] });
  } else if (msg.t === "agents") {
    agentProcs = Array.isArray(msg.list) ? msg.list : msg.list ? [msg.list] : [];
  }
};
let mediaArtKey = "";
let volumeSeen = false;
let inactiveTimer = null;

/** Track lengths looked up for players that report none, by "title|artist"; 0 while unknown. */
const lengths = new Map();
const lookUpLength = async (title, artist, album) => {
  const key = `${title}|${artist}`;
  lengths.set(key, 0);
  try {
    const found = (await lrclib(`search?${new URLSearchParams({ track_name: title, artist_name: artist })}`)) ?? [];
    const best = found.find((r) => album && r.albumName === album) ?? found[0];
    if (!best?.duration) return;
    lengths.set(key, Math.round(best.duration * 1000));
    if (`${state.media.title}|${state.media.artist}` === key && !state.media.duration) set({ media: { ...state.media, duration: lengths.get(key) } });
  } catch {
    lengths.delete(key);
  }
};

const startHelper = () => {
  volumeSeen = false;
  helper = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(here, "system-helper.ps1").replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)], { windowsHide: true });
  helper.stdout.setEncoding("utf8");
  helper.stdout.on("data", (chunk) => {
    helperBuffer += chunk;
    let i;
    while ((i = helperBuffer.indexOf("\n")) >= 0) {
      const line = helperBuffer.slice(0, i).trim();
      helperBuffer = helperBuffer.slice(i + 1);
      if (line) onHelperLine(line);
    }
  });
  helper.on("exit", () => {
    helper = null;
    if (!quitting) setTimeout(startHelper, 3000);
  });
};

const mediaCommand = (cmd) => helper?.stdin.write(`${cmd}\n`);

// ---------------------------------------------------------------------------------------------
// Agents: Claude Code and Codex write a transcript as they work; others are seen by CPU use

const RECENT_MS = 10 * 60_000;
const WORKING_MS = 30_000;
const transcripts = new Map(); // file -> { tool, at, size, info }
const roots = [
  { tool: "claude", dir: path.join(os.homedir(), ".claude", "projects") },
  { tool: "codex", dir: path.join(os.homedir(), ".codex", "sessions") },
];

/** A Claude Code session file sits right in its project folder; subagent and tool files go deeper. */
const isSessionFile = (tool, rel) => rel.endsWith(".jsonl") && (tool === "codex" || rel.split(/[\\/]/).length === 2);

const seedTranscripts = () => {
  const cutoff = Date.now() - RECENT_MS;
  const walk = (tool, dir, rel, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory() && depth > 0) walk(tool, full, r, depth - 1);
      else if (e.isFile() && isSessionFile(tool, r)) {
        try {
          const m = fs.statSync(full).mtimeMs;
          if (m > cutoff) transcripts.set(full, { tool, at: m, size: -1, info: null });
        } catch {
          // gone already
        }
      }
    }
  };
  for (const { tool, dir } of roots) walk(tool, dir, "", tool === "codex" ? 4 : 1);
};

const watchTranscripts = () => {
  for (const { tool, dir } of roots) {
    if (!fs.existsSync(dir)) continue;
    try {
      fs.watch(dir, { recursive: true }, (_event, name) => {
        if (!name || !isSessionFile(tool, String(name))) return;
        const full = path.join(dir, String(name));
        const prev = transcripts.get(full);
        transcripts.set(full, { tool, at: Date.now(), size: prev?.size ?? -1, info: prev?.info ?? null });
      });
    } catch {
      // No recursive watch here: the seed still shows recent sessions.
    }
  }
};

const base = (p) => (typeof p === "string" && p ? path.basename(p) : "");

const describeTool = (name, input = {}) => {
  const file = base(input.file_path || input.path || input.notebook_path);
  switch (name) {
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return file ? `Editing ${file}` : "Editing";
    case "Write":
      return file ? `Writing ${file}` : "Writing";
    case "Read":
      return file ? `Reading ${file}` : "Reading";
    case "Bash":
    case "PowerShell":
      return input.description ? String(input.description) : "Running a command";
    case "Grep":
    case "Glob":
      return "Searching code";
    case "WebFetch":
    case "WebSearch":
      return "Researching";
    case "Task":
    case "Agent":
      return "Running a subagent";
    default:
      return name ? name.replace(/^mcp__[^_]+__/, "").replace(/_/g, " ") : "Working";
  }
};

/** Reads the end of a transcript for its folder and latest step. Best effort: formats change. */
const readTranscript = (file, tool) => {
  const { size } = fs.statSync(file);
  const len = Math.min(size, 96 * 1024);
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(len);
  fs.readSync(fd, buf, 0, len, size - len);
  fs.closeSync(fd);
  const lines = buf.toString("utf8").split("\n").filter(Boolean);
  let cwd = "";
  let activity = "";
  let title = "";
  let lastText = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    let e;
    try {
      e = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (tool === "claude") {
      if (!cwd && e.cwd) cwd = e.cwd;
      if (!title && (e.type === "summary" || e.type === "ai-title" || e.type === "custom-title")) title = e.summary || e.title || e.customTitle || "";
      if (!lastText && e.type === "assistant" && Array.isArray(e.message?.content)) {
        const text = [...e.message.content].reverse().find((c) => c.type === "text" && c.text?.trim());
        if (text) lastText = text.text.trim().replace(/\s+/g, " ").slice(0, 280);
      }
      if (!activity) {
        const content = e.message?.content;
        if (e.type === "assistant" && Array.isArray(content)) {
          const toolUse = [...content].reverse().find((c) => c.type === "tool_use");
          if (toolUse) activity = describeTool(toolUse.name, toolUse.input);
          else if (content.some((c) => c.type === "text")) activity = "Writing a reply";
          else if (content.some((c) => c.type === "thinking")) activity = "Thinking";
        } else if (e.type === "user" && Array.isArray(content) && content.some((c) => c.type === "tool_result")) {
          activity = "Thinking";
        } else if (e.type === "user") {
          activity = "Reading your message";
        }
      }
    } else {
      const p = e.payload ?? {};
      if (!cwd && (p.cwd || e.cwd)) cwd = p.cwd || e.cwd;
      if (!activity && p.type === "function_call") activity = describeTool(p.name === "shell" ? "Bash" : p.name, {});
      if (!activity && p.type === "message" && p.role === "assistant") activity = "Writing a reply";
      if (!activity && p.type === "reasoning") activity = "Thinking";
    }
    if (cwd && activity && (tool !== "claude" || (title && lastText))) break;
  }
  if (tool === "codex" && !cwd) {
    try {
      const head = fs.readFileSync(file, { encoding: "utf8", flag: "r" }).slice(0, 4096).split("\n")[0];
      const meta = JSON.parse(head);
      cwd = meta.payload?.cwd || meta.cwd || "";
    } catch {
      // keep empty
    }
  }
  return { size, info: { cwd, project: base(cwd) || "Unknown folder", activity: activity || "Working", title, lastText } };
};

// Replies: continue a Claude Code session headlessly with `claude -p --resume <session-id>`.
const findClaude = () => {
  const candidates = [path.join(os.homedir(), ".local", "bin", "claude.exe")];
  const bundled = path.join(app.getPath("appData"), "Claude", "claude-code");
  try {
    for (const version of fs.readdirSync(bundled).sort().reverse()) {
      for (const sub of fs.readdirSync(path.join(bundled, version))) candidates.push(path.join(bundled, version, sub, "claude.exe"));
    }
  } catch {
    // no desktop-bundled copy
  }
  return candidates.find((c) => fs.existsSync(c)) ?? null;
};
let claudeBin = null;
/** Transcript files with a reply on its way, and the error from the last reply that failed. */
const replying = new Set();

const replyToAgent = (id, text) => {
  const t = transcripts.get(id);
  const message = String(text ?? "").trim();
  if (!t || t.tool !== "claude" || !t.info?.cwd || !claudeBin || !message || replying.has(id)) return;
  // Writing into a session while it is mid-turn would interleave two writers in one transcript.
  if (Date.now() - t.at < WORKING_MS) return;
  const sessionId = path.basename(id, ".jsonl");
  replying.add(id);
  const child = spawn(claudeBin, ["-p", "--resume", sessionId, message], { cwd: t.info.cwd, windowsHide: true, stdio: "ignore" });
  const done = () => {
    replying.delete(id);
    refreshAgents();
  };
  child.on("exit", done);
  child.on("error", done);
  refreshAgents();
};

const refreshAgents = () => {
  const now = Date.now();
  const list = [];
  for (const [file, t] of transcripts) {
    if (now - t.at > RECENT_MS) {
      transcripts.delete(file);
      continue;
    }
    try {
      const size = fs.statSync(file).size;
      if (size !== t.size || !t.info) Object.assign(t, readTranscript(file, t.tool));
    } catch {
      transcripts.delete(file);
      continue;
    }
    list.push({
      id: file,
      name: t.tool === "claude" ? "Claude Code" : "Codex",
      project: t.info.project,
      activity: replying.has(file) ? "Reading your reply" : t.info.activity,
      title: t.info.title,
      lastText: t.info.lastText,
      working: replying.has(file) || now - t.at < WORKING_MS,
      lastActive: t.at,
      canReply: t.tool === "claude" && !!t.info.cwd && !!claudeBin,
      replying: replying.has(file),
    });
  }
  // Agents with no transcript we can read: running counts as present, CPU as working.
  for (const p of agentProcs) {
    if (p.name === "Claude Code" || p.name === "Codex") continue;
    list.push({ id: `pid-${p.pid}`, name: p.name, project: p.host, activity: p.cpu > 2 ? "Busy" : "Waiting", title: "", lastText: "", working: p.cpu > 2, lastActive: now, canReply: false, replying: false });
  }
  list.sort((a, b) => Number(b.working) - Number(a.working) || b.lastActive - a.lastActive);
  const same = JSON.stringify(list.map(({ lastActive, ...a }) => a)) === JSON.stringify(state.agents.map(({ lastActive, ...a }) => a));
  if (!same) set({ agents: list });
};

// ---------------------------------------------------------------------------------------------
// Usage limits: Claude Code's from Anthropic's usage endpoint (what `/usage` shows), Codex's from
// the rate limits it writes into its own session logs.

/** The Claude Code sign-in on this PC. The token is only ever sent to Anthropic, never logged. */
const claudeLogin = () => {
  try {
    const login = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude", ".credentials.json"), "utf8")).claudeAiOauth;
    if (!login?.accessToken) return null;
    return { token: login.accessToken, expired: !!login.expiresAt && login.expiresAt < Date.now(), plan: login.subscriptionType ?? null };
  } catch {
    return null;
  }
};

const usageWindow = (w) => (w && typeof w.utilization === "number" ? { used: Math.max(0, Math.min(100, w.utilization)), resetsAt: w.resets_at ? Date.parse(w.resets_at) : null } : null);

const fetchClaudeUsage = async () => {
  const login = claudeLogin();
  if (!login) return null;
  if (login.expired) return { plan: login.plan, session: null, week: null, error: "Open Claude Code to refresh its sign-in", fetchedAt: Date.now() };
  try {
    const res = await net.fetch("https://api.anthropic.com/api/oauth/usage", {
      headers: { Authorization: `Bearer ${login.token}`, "anthropic-beta": "oauth-2025-04-20", "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { plan: login.plan, session: null, week: null, error: `Usage unavailable (${res.status})`, fetchedAt: Date.now() };
    const body = await res.json();
    return { plan: login.plan, session: usageWindow(body.five_hour), week: usageWindow(body.seven_day), error: null, fetchedAt: Date.now() };
  } catch {
    return { plan: login.plan, session: null, week: null, error: "Usage unavailable offline", fetchedAt: Date.now() };
  }
};

/** The newest rate limits Codex wrote: `used_percent` per window, with when each resets. */
const readCodexUsage = () => {
  const root = path.join(os.homedir(), ".codex", "sessions");
  const newest = (dir) => {
    try {
      return fs.readdirSync(dir).sort().reverse();
    } catch {
      return [];
    }
  };
  const files = [];
  for (const y of newest(root).slice(0, 2))
    for (const m of newest(path.join(root, y)).slice(0, 2))
      for (const d of newest(path.join(root, y, m)).slice(0, 3))
        for (const f of newest(path.join(root, y, m, d))) if (f.endsWith(".jsonl")) files.push(path.join(root, y, m, d, f));
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const file of files.slice(0, 5)) {
    const { size } = fs.statSync(file);
    const len = Math.min(size, 256 * 1024);
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    const lines = buf.toString("utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"rate_limits"')) continue;
      try {
        const e = JSON.parse(lines[i]);
        const limits = e.payload?.rate_limits ?? e.rate_limits;
        const at = e.timestamp ? Date.parse(e.timestamp) : fs.statSync(file).mtimeMs;
        const win = (w) =>
          w && typeof w.used_percent === "number"
            ? { used: w.used_percent, resetsAt: typeof w.resets_at === "number" ? w.resets_at * 1000 : typeof w.resets_in_seconds === "number" ? at + w.resets_in_seconds * 1000 : null }
            : null;
        if (limits?.primary || limits?.secondary) return { plan: limits.plan_type ?? null, session: win(limits.primary), week: win(limits.secondary), error: null, fetchedAt: at };
        if (limits) return { plan: limits.plan_type ?? null, session: null, week: null, error: "No limits recorded yet", fetchedAt: at };
      } catch {
        // a torn line: keep looking
      }
    }
  }
  return null;
};

const refreshUsage = async () => {
  const [claude, codex] = await Promise.all([fetchClaudeUsage(), Promise.resolve().then(readCodexUsage).catch(() => null)]);
  set({ usage: { claude, codex } });
};

// ---------------------------------------------------------------------------------------------
// Lyrics, fetched only while the lyrics view is open. Word by word from the Better Lyrics API
// (word-timed TTML, free for songs it has cached); line by line from LRCLIB when it has none.

const lyricsCache = new Map();

/** "01:02.345", "1:02.3", "62.3" or "62.3s" into ms. */
const clock = (v) => {
  if (!v) return 0;
  const str = String(v).trim().replace(/s$/, "");
  const parts = str.split(":").map(Number);
  let secs = 0;
  for (const part of parts) secs = secs * 60 + part;
  return Math.round(secs * 1000);
};

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unescapeXml = (t) =>
  t.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (entities[e] ?? m),
  );
const attr = (attrs, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

/**
 * Word-timed TTML into lines of words: each <p> is a line, each innermost <span> a word with its own
 * begin and end. Spaces between words may sit outside the spans, so the gaps are kept too.
 */
const parseTtml = (ttml) => {
  const lines = [];
  for (const pm of String(ttml).matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const t = clock(attr(pm[1], "begin"));
    const end = clock(attr(pm[1], "end"));
    const body = pm[2];
    const words = [];
    let last = 0;
    for (const sm of body.matchAll(/<span\b([^>]*)>([^<]*)<\/span>/g)) {
      const gap = body.slice(last, sm.index).replace(/<[^>]*>/g, "");
      if (words.length && /\s/.test(gap) && !/\s$/.test(words[words.length - 1].text)) words[words.length - 1].text += " ";
      last = sm.index + sm[0].length;
      const begin = attr(sm[1], "begin");
      if (!begin) continue;
      words.push({ t: clock(begin), end: clock(attr(sm[1], "end")) || clock(begin), text: unescapeXml(sm[2]) });
    }
    const text = words.length ? words.map((w) => w.text).join("").trim() : unescapeXml(body.replace(/<[^>]*>/g, "")).trim();
    lines.push(words.length ? { t, end, text, words } : { t, end, text });
  }
  return lines.sort((x, y) => x.t - y.t);
};

/**
 * LRC into lines. "[01:02.34] words" times a line; enhanced LRC adds "<01:02.80>" before each word,
 * which gives word timing too.
 */
const parseLrc = (lrc) => {
  const lines = [];
  for (const raw of String(lrc).split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const content = raw.replace(/\[[^\]]*\]/g, "");
    const marks = [...content.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)];
    const words = marks
      .map((w, i) => ({ t: Math.round((Number(w[1]) * 60 + Number(w[2])) * 1000), text: w[3], next: marks[i + 1] }))
      .filter((w) => w.text.trim())
      .map((w) => ({ t: w.t, end: w.next ? Math.round((Number(w.next[1]) * 60 + Number(w.next[2])) * 1000) : w.t + 500, text: w.text }));
    const text = content.replace(/<[^>]*>/g, "").trim();
    for (const st of stamps) {
      const t = Math.round((Number(st[1]) * 60 + Number(st[2])) * 1000);
      lines.push(words.length ? { t, text, words } : { t, text });
    }
  }
  lines.sort((x, y) => x.t - y.t);
  for (let i = 0; i < lines.length; i++) lines[i].end ??= lines[i + 1]?.t ?? lines[i].t + 4000;
  return lines;
};

const lrclib = async (pathAndQuery) => {
  const res = await net.fetch(`https://lrclib.net/api/${pathAndQuery}`, { headers: { "User-Agent": "Proland island (desktop app)" }, signal: AbortSignal.timeout(8000) });
  return res.ok ? res.json() : null;
};

/** Better Lyrics: word-timed TTML. Needs album and length to find a song; null when it has none. */
const betterLyrics = async ({ title, artist, album, seconds }) => {
  const q = new URLSearchParams({ s: title, a: artist });
  if (album) q.set("al", album);
  if (seconds) q.set("d", String(Math.round(seconds)));
  try {
    const res = await net.fetch(`https://api.betterlyrics.org/getLyrics?${q}`, {
      headers: { "User-Agent": "Proland island (desktop app)", Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    // 401: a song it hasn't cached (fresh fetches need a key it doesn't issue); 429: rate limited.
    if (!res.ok) return null;
    const body = await res.json();
    const lines = body?.ttml ? parseTtml(body.ttml).filter((l) => l.text) : [];
    return lines.length ? lines : null;
  } catch {
    return null;
  }
};

const fetchLyrics = async () => {
  const m = state.media;
  if (!m.active || !m.title) return;
  const key = `${m.title}|${m.artist}`;
  if (state.lyrics?.key === key && state.lyrics.status !== "error") return;
  if (lyricsCache.has(key)) {
    set({ lyrics: lyricsCache.get(key) });
    return;
  }
  set({ lyrics: { key, status: "loading", lines: [], plain: "", wordSynced: false, source: "" } });
  let result;
  try {
    // LRCLIB first fills in what the player left out (album, length), which Better Lyrics needs,
    // and gives the line-by-line fallback.
    const found = (await lrclib(`search?${new URLSearchParams({ track_name: m.title, artist_name: m.artist })}`).catch(() => null)) ?? [];
    const secs = (m.duration || lengths.get(key) || 0) / 1000;
    const byLength = [...found].sort((x, y) => Math.abs((x.duration ?? 0) - secs) - Math.abs((y.duration ?? 0) - secs));
    const best = (m.album && found.find((r) => r.albumName === m.album)) || (secs ? byLength[0] : found[0]) || null;
    const meta = { title: m.title, artist: m.artist, album: m.album || best?.albumName || "", seconds: secs || best?.duration || 0 };

    const words = await betterLyrics(meta);
    if (words?.some((l) => l.words?.length)) {
      result = { key, status: "synced", lines: words, plain: "", wordSynced: true, source: "Better Lyrics" };
    } else {
      const synced = byLength.find((r) => r.syncedLyrics) ?? null;
      if (synced) {
        const lines = parseLrc(synced.syncedLyrics);
        result = { key, status: "synced", lines, plain: "", wordSynced: lines.some((l) => l.words?.length), source: "LRCLIB" };
      } else if (words) {
        result = { key, status: "synced", lines: words, plain: "", wordSynced: false, source: "Better Lyrics" };
      } else if (best?.plainLyrics) {
        result = { key, status: "plain", lines: [], plain: best.plainLyrics, wordSynced: false, source: "LRCLIB" };
      } else {
        result = { key, status: "none", lines: [], plain: "", wordSynced: false, source: "" };
      }
    }
    lyricsCache.set(key, result);
  } catch {
    result = { key, status: "error", lines: [], plain: "", wordSynced: false, source: "" };
  }
  // The track may have moved on while this was in flight.
  if (`${state.media.title}|${state.media.artist}` === key) set({ lyrics: result });
};

// ---------------------------------------------------------------------------------------------
// Updates: new versions are GitHub releases of this repository. The installed app checks at
// launch and every six hours, downloads in the background, and installs when you restart it (or
// on its own the next time it quits). The development build can't update itself.

const setUpdate = (patch) => set({ update: { ...state.update, ...patch } });
let updatesWired = false;

const wireUpdater = () => {
  if (updatesWired) return;
  updatesWired = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => setUpdate({ status: "checking", error: null }));
  autoUpdater.on("update-available", (info) => setUpdate({ status: "downloading", version: info.version, progress: 0 }));
  autoUpdater.on("update-not-available", () => setUpdate({ status: "current", version: null, progress: 0 }));
  autoUpdater.on("download-progress", (p) => setUpdate({ status: "downloading", progress: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", (info) => {
    setUpdate({ status: "ready", version: info.version, progress: 100 });
    refreshTrayMenu();
  });
  autoUpdater.on("error", (err) => setUpdate({ status: "error", error: String(err?.message ?? err).split("\n")[0].slice(0, 160) }));
};

const checkForUpdates = async (byHand = false) => {
  if (!app.isPackaged) {
    if (byHand) setUpdate({ status: "dev", error: null });
    return;
  }
  wireUpdater();
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    setUpdate({ status: "error", error: String(err?.message ?? err).split("\n")[0].slice(0, 160) });
  }
};

// ---------------------------------------------------------------------------------------------
// Actions

const handle = (action) => {
  const now = Date.now();
  switch (action.type) {
    case "timer:add": {
      const timer = { id: randomUUID(), label: action.label || "Timer", duration: action.duration, state: { kind: "running", endsAt: now + action.duration } };
      set({ timers: [...state.timers, timer] });
      break;
    }
    case "timer:toggle":
      set({
        timers: state.timers.map((t) => {
          if (t.id !== action.id) return t;
          return t.state.kind === "running"
            ? { ...t, state: { kind: "paused", remaining: Math.max(0, t.state.endsAt - now) } }
            : { ...t, state: { kind: "running", endsAt: now + t.state.remaining } };
        }),
      });
      break;
    case "timer:cancel":
      set({ timers: state.timers.filter((t) => t.id !== action.id) });
      break;
    case "alarm:add":
      set({ alarms: [...state.alarms, { ...action.alarm, id: randomUUID(), snoozeUntil: null }] });
      save();
      break;
    case "alarm:update":
      set({ alarms: state.alarms.map((a) => (a.id === action.id ? { ...a, ...action.patch } : a)) });
      save();
      break;
    case "alarm:remove":
      set({ alarms: state.alarms.filter((a) => a.id !== action.id), ringing: state.ringing.filter((r) => r.sourceId !== action.id) });
      save();
      break;
    case "ring:dismiss":
      set({ ringing: state.ringing.filter((r) => r.id !== action.id) });
      break;
    case "ring:snooze": {
      const r = state.ringing.find((x) => x.id === action.id);
      if (!r) break;
      set({
        ringing: state.ringing.filter((x) => x.id !== action.id),
        alarms: state.alarms.map((a) => (a.id === r.sourceId ? { ...a, snoozeUntil: now + 9 * 60_000 } : a)),
      });
      save();
      break;
    }
    case "media:toggle":
      // Show the change at once; the helper confirms it a moment later.
      if (state.media.active) set({ media: { ...state.media, playing: !state.media.playing, position: mediaPosition(), updated: now } });
      mediaCommand("toggle");
      break;
    case "media:next":
      mediaCommand("next");
      break;
    case "media:prev":
      mediaCommand("prev");
      break;
    case "media:seek":
      set({ media: { ...state.media, position: action.position, updated: now } });
      mediaCommand(`seek ${Math.round(action.position)}`);
      break;
    case "agent:reply":
      replyToAgent(action.id, action.text);
      break;
    case "stopwatch:start":
      set({ stopwatch: { running: true, since: now, accumulated: 0 } });
      break;
    case "stopwatch:toggle": {
      const sw = state.stopwatch;
      if (!sw) break;
      set({ stopwatch: sw.running ? { running: false, since: now, accumulated: sw.accumulated + (now - sw.since) } : { running: true, since: now, accumulated: sw.accumulated } });
      break;
    }
    case "stopwatch:reset":
      set({ stopwatch: null });
      break;
    case "settings:update":
      set({ settings: { ...state.settings, ...action.patch } });
      save();
      break;
    case "todo:set":
      set({ todos: Array.isArray(action.todos) ? action.todos.slice(0, 200) : [] });
      save();
      break;
    case "lyrics:fetch":
      void fetchLyrics();
      break;
    case "usage:refresh":
      void refreshUsage();
      break;
    case "net:refresh":
      void checkNetwork();
      break;
    case "net:peek":
      set({ netPeek: state.netPeek + 1 });
      break;
    case "update:check":
      void checkForUpdates(true);
      break;
    case "update:install":
      if (state.update.status === "ready") {
        quitting = true;
        autoUpdater.quitAndInstall(true, true);
      }
      break;
    case "panel:open":
      showPanel();
      break;
  }
};

const mediaPosition = () => {
  const m = state.media;
  const pos = m.playing ? m.position + (Date.now() - m.updated) : m.position;
  return m.duration > 0 ? Math.min(pos, m.duration) : pos;
};

// ---------------------------------------------------------------------------------------------
// Clock: timers that finish and alarms that come due

const firedAt = new Map();
const tick = () => {
  const now = Date.now();
  const done = state.timers.filter((t) => t.state.kind === "running" && t.state.endsAt <= now);
  if (done.length) {
    set({ timers: state.timers.filter((t) => !done.includes(t)) });
    for (const t of done) ring("timer", t.id, t.label);
  }

  const d = new Date(now);
  const minuteKey = `${d.toDateString()} ${d.getHours()}:${d.getMinutes()}`;
  for (const alarm of state.alarms) {
    if (alarm.snoozeUntil && alarm.snoozeUntil <= now) {
      handle({ type: "alarm:update", id: alarm.id, patch: { snoozeUntil: null } });
      ring("alarm", alarm.id, alarm.label);
      continue;
    }
    if (!alarm.enabled || alarm.hour !== d.getHours() || alarm.minute !== d.getMinutes()) continue;
    if (alarm.days.length && !alarm.days.includes(d.getDay())) continue;
    if (firedAt.get(alarm.id) === minuteKey) continue;
    firedAt.set(alarm.id, minuteKey);
    ring("alarm", alarm.id, alarm.label);
    if (alarm.days.length === 0) handle({ type: "alarm:update", id: alarm.id, patch: { enabled: false } });
  }
};

// ---------------------------------------------------------------------------------------------
// Network

const wifiInfo = () =>
  new Promise((resolve) => {
    execFile("netsh", ["wlan", "show", "interfaces"], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err) return resolve(null);
      const field = (name) => new RegExp(`^\\s*${name}\\s*:\\s*(.+)$`, "mi").exec(stdout)?.[1]?.trim() ?? null;
      const connected = /^\s*State\s*:\s*connected/im.test(stdout);
      if (!connected) return resolve(null);
      const signal = Number.parseInt(field("Signal") ?? "", 10);
      resolve({ ssid: field("SSID"), signal: Number.isFinite(signal) ? signal : null });
    });
  });

const reachable = async () => {
  const started = Date.now();
  try {
    const res = await net.fetch("http://www.msftconnecttest.com/connecttest.txt", { signal: AbortSignal.timeout(4000), cache: "no-store" });
    return res.ok ? Date.now() - started : null;
  } catch {
    return null;
  }
};

let checking = false;
const checkNetwork = async () => {
  if (checking) return;
  checking = true;
  try {
    const [wifi, latency] = await Promise.all([wifiInfo(), net.isOnline() ? reachable() : Promise.resolve(null)]);
    const online = latency !== null;
    const kind = wifi ? "wifi" : online ? "ethernet" : "none";
    set({ net: { online, kind, ssid: wifi?.ssid ?? null, signal: wifi?.signal ?? null, latency, checkedAt: Date.now() } });
  } finally {
    checking = false;
  }
};

// ---------------------------------------------------------------------------------------------
// Windows and tray

/** @type {BrowserWindow | null} */
let islandWin = null;
/** @type {BrowserWindow | null} */
let panelWin = null;
let tray = null;

const loadPage = (win, page) => (devUrl ? win.loadURL(`${devUrl}/${page}`) : win.loadFile(path.join(here, "../dist", page)));

const placeIsland = () => {
  if (!islandWin) return;
  // The whole screen: click-through except over the island, and while the island is open it
  // catches the next press anywhere, which closes it.
  islandWin.setBounds(screen.getPrimaryDisplay().bounds);
};

const createIsland = () => {
  islandWin = new BrowserWindow({
    width: 800,
    height: 400,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    backgroundColor: "#00000000",
    webPreferences: { preload: path.join(here, "preload.cjs"), backgroundThrottling: false },
  });
  islandWin.setAlwaysOnTop(true, "screen-saver");
  islandWin.setVisibleOnAllWorkspaces(true);
  islandWin.setIgnoreMouseEvents(true, { forward: true });
  placeIsland();
  islandWin.once("ready-to-show", () => islandWin?.showInactive());
  islandWin.on("blur", () => islandWin?.webContents.send("blur"));
  islandWin.on("closed", () => (islandWin = null));
  // A page that reloads or crashes while catching presses must not leave the screen blocked.
  islandWin.webContents.on("did-start-loading", () => islandWin?.setIgnoreMouseEvents(true, { forward: true }));
  islandWin.webContents.on("render-process-gone", () => islandWin?.setIgnoreMouseEvents(true, { forward: true }));
  loadPage(islandWin, "index.html");
};

const createPanel = () => {
  panelWin = new BrowserWindow({
    width: 860,
    height: 620,
    minWidth: 720,
    minHeight: 480,
    title: "Proland Settings",
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#1e1e20",
    // A content-drawn title bar, as macOS settings have; Windows keeps its own window buttons.
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#00000000", symbolColor: "#c7c7cc", height: 40 },
    icon: trayImage(64),
    webPreferences: { preload: path.join(here, "preload.cjs") },
  });
  panelWin.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      panelWin?.hide();
    }
  });
  loadPage(panelWin, "panel.html");
};

const showPanel = () => {
  if (!panelWin) createPanel();
  panelWin.show();
  panelWin.focus();
};

/** A small black pill on transparent, drawn in code so the app ships no image files. */
const trayImage = (size = 32) => {
  const buf = Buffer.alloc(size * size * 4);
  const h = size * 0.42;
  const w = size * 0.9;
  const cx = size / 2;
  const cy = size / 2;
  const r = h / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(Math.abs(x + 0.5 - cx) - (w / 2 - r), 0);
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy) - r;
      const inside = Math.min(1, Math.max(0, 0.5 - dist));
      const edge = Math.min(1, Math.max(0, 0.5 - Math.abs(dist + size * 0.04)));
      const i = (y * size + x) * 4;
      const v = edge > inside * 0.9 ? 200 : 10;
      buf[i] = v;
      buf[i + 1] = v;
      buf[i + 2] = v;
      buf[i + 3] = Math.round(Math.max(inside, edge) * 255);
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
};

const refreshTrayMenu = () => {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Settings…", click: showPanel },
      { label: "Show network status", click: () => handle({ type: "net:peek" }) },
      state.update.status === "ready"
        ? { label: `Restart to update to ${state.update.version}`, click: () => handle({ type: "update:install" }) }
        : { label: "Check for updates", click: () => handle({ type: "update:check" }) },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
};

const createTray = () => {
  tray = new Tray(trayImage(32));
  tray.setToolTip("Proland: click for Settings");
  refreshTrayMenu();
  tray.on("click", showPanel);
};

let quitting = false;

app.on("second-instance", showPanel);
app.on("before-quit", () => {
  quitting = true;
  helper?.stdin.end();
  helper?.kill();
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => undefined);

app.whenReady().then(() => {
  app.setAppUserModelId("dev.proland.island");
  load();

  ipcMain.handle("state:get", () => state);
  ipcMain.on("dispatch", (_event, action) => handle(action));
  ipcMain.on("island:interactive", (_event, interactive) => {
    islandWin?.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  // Opened: take the keyboard (arrow keys turn pages). Closed: hand it back to the app before.
  ipcMain.on("island:focus", () => {
    if (islandWin && !islandWin.isFocused()) islandWin.focus();
  });
  ipcMain.on("island:release", () => {
    if (islandWin?.isFocused()) islandWin.blur();
  });

  createIsland();
  createPanel();
  createTray();
  globalShortcut.register("Control+Alt+I", () => (panelWin?.isVisible() && panelWin.isFocused() ? panelWin.hide() : showPanel()));
  screen.on("display-metrics-changed", placeIsland);
  screen.on("display-added", placeIsland);
  screen.on("display-removed", placeIsland);

  claudeBin = findClaude();
  setUpdate({ current: app.getVersion() });
  void checkForUpdates();
  setInterval(() => void checkForUpdates(), 6 * 60 * 60 * 1000);
  startHelper();
  seedTranscripts();
  watchTranscripts();
  refreshAgents();
  setInterval(refreshAgents, 2000);
  void refreshUsage();
  setInterval(() => void refreshUsage(), 3 * 60_000);

  setInterval(tick, 500);
  void checkNetwork();
  setInterval(() => void checkNetwork(), 5000);

  // Settings open from the tray (or Ctrl+Alt+I), not on launch: the island is the app.
});
