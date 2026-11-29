import { useEffect, useState } from "react";

import {
  ArrowUp01Icon,
  BatteryCharging01Icon,
  BatteryFullIcon,
  BatteryLowIcon,
  BluetoothConnectedIcon,
  BluetoothNotConnectedIcon,
  HeadphonesIcon,
  Moon02Icon,
} from "@hugeicons/core-free-icons";

import { Glyph } from "@/components/islandcn/glyph";
import { glyphFrom } from "@/components/islandcn/glyphs";
import { IslandRoundButton } from "@/components/islandcn/island-button";
import { ExpandedSide } from "@/components/islandcn/island-layout";
import { Caption, CompactText, ExpandedValue, MinimalPair } from "@/components/islandcn/island-text";
import { islandAccent, islandInk, islandSize, tint } from "@/components/islandcn/theme";
import { TickingTime } from "@/components/islandcn/ticking-time";
import { useActivity } from "@/components/islandcn/use-activity";
import { CloseGlyph } from "@/components/islandcn/glyphs";
import { dispatch } from "@/shared/use-app-state";

import { RollingClock } from "./rolling-clock";

export const CAPS_ID = "caps";
export const BLUETOOTH_ID = "bluetooth";
export const BATTERY_ID = "battery";

const CapsGlyph = glyphFrom("CapsGlyph", ArrowUp01Icon);
const BtOn = glyphFrom("BtOn", BluetoothConnectedIcon);
const BtOff = glyphFrom("BtOff", BluetoothNotConnectedIcon);
const Headphones = glyphFrom("Headphones", HeadphonesIcon);
const Charging = glyphFrom("Charging", BatteryCharging01Icon);
const BatteryFull = glyphFrom("BatteryFull", BatteryFullIcon);
const BatteryLow = glyphFrom("BatteryLow", BatteryLowIcon);
export const MoonGlyph = glyphFrom("MoonGlyph", Moon02Icon, { parts: "fill" });

/** Shows its child for `ms` after `at` changes, then nothing. */
const useBrief = (at: number | undefined, ms: number) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!at) return;
    setNow(Date.now());
    const t = window.setTimeout(() => setNow(Date.now()), Math.max(0, at + ms - Date.now()));
    return () => window.clearTimeout(t);
  }, [at, ms]);
  return !!at && now - at < ms;
};

/** A short, compact-only notice: a glyph and a word or two. */
const Notice = ({ id, label, glyph, color, text }: { id: string; label: string; glyph: ReturnType<typeof glyphFrom>; color: string; text: string }) => {
  useActivity(
    () => ({
      id,
      priority: 3,
      label,
      compact: { leading: <Glyph icon={glyph} color={color} />, trailing: <CompactText color={color}>{text}</CompactText> },
      minimal: <MinimalPair leading={<Glyph icon={glyph} color={color} />} trailing={<CompactText color={color}>{text.slice(0, 3)}</CompactText>} />,
    }),
    [id, label, text, color],
  );
  return null;
};

// --- Caps Lock -------------------------------------------------------------------------------

export const CapsIsland = ({ caps }: { caps: { on: boolean; at: number } | null }) => {
  const showing = useBrief(caps?.at, 1400);
  if (!showing || !caps) return null;
  return <Notice id={CAPS_ID} label={caps.on ? "Caps Lock on" : "Caps Lock off"} glyph={CapsGlyph} color={caps.on ? islandAccent.green : islandInk.secondary} text={caps.on ? "Caps Lock" : "Off"} />;
};

// --- Bluetooth -------------------------------------------------------------------------------

const looksLikeAudio = (name: string) => /buds|pods|airpod|headphone|headset|earbud|wh-|wf-|bose|jbl|beats|sony|speaker|soundcore/i.test(name);

export const BluetoothIsland = ({ bluetooth }: { bluetooth: { name: string; connected: boolean; at: number } | null }) => {
  const showing = useBrief(bluetooth?.at, 2600);
  if (!showing || !bluetooth) return null;
  const glyph = !bluetooth.connected ? BtOff : looksLikeAudio(bluetooth.name) ? Headphones : BtOn;
  const short = bluetooth.name.length > 14 ? `${bluetooth.name.slice(0, 13)}…` : bluetooth.name;
  return (
    <Notice
      id={BLUETOOTH_ID}
      label={`${bluetooth.name} ${bluetooth.connected ? "connected" : "disconnected"}`}
      glyph={glyph}
      color={bluetooth.connected ? islandAccent.blue : islandInk.secondary}
      text={bluetooth.connected ? short : "Disconnected"}
    />
  );
};

// --- Battery: plugged in, low, full ----------------------------------------------------------

type BatteryNote = { kind: "charging" | "low" | "full" | "unplugged"; level: number; at: number };

interface BatteryManager extends EventTarget {
  charging: boolean;
  level: number;
}

/** Watches the battery (the browser's battery API) and makes a note on the moments that matter. */
const useBatteryNotes = (enabled: boolean) => {
  const [note, setNote] = useState<BatteryNote | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
    if (!nav.getBattery) return;
    let battery: BatteryManager | null = null;
    let lowShown = false;
    let fullShown = false;
    const onCharging = () => {
      if (!battery) return;
      const level = Math.round(battery.level * 100);
      setNote({ kind: battery.charging ? "charging" : "unplugged", level, at: Date.now() });
      if (battery.charging) lowShown = false;
      else fullShown = false;
    };
    const onLevel = () => {
      if (!battery) return;
      const level = Math.round(battery.level * 100);
      if (!battery.charging && level <= 20 && !lowShown) {
        lowShown = true;
        setNote({ kind: "low", level, at: Date.now() });
      }
      if (battery.charging && level >= 100 && !fullShown) {
        fullShown = true;
        setNote({ kind: "full", level, at: Date.now() });
      }
    };
    void nav.getBattery().then((b) => {
      battery = b;
      b.addEventListener("chargingchange", onCharging);
      b.addEventListener("levelchange", onLevel);
    });
    return () => {
      battery?.removeEventListener("chargingchange", onCharging);
      battery?.removeEventListener("levelchange", onLevel);
    };
  }, [enabled]);
  return note;
};

const BatteryBar = ({ level, color }: { level: number; color: string }) => (
  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
    <CompactText color={color}>{`${level}%`}</CompactText>
  </span>
);

export const BatteryIsland = ({ enabled }: { enabled: boolean }) => {
  const note = useBatteryNotes(enabled);
  const showing = useBrief(note?.at, note?.kind === "low" ? 5000 : 2600);
  if (!showing || !note) return null;
  const { kind, level } = note;
  const color = kind === "low" ? islandAccent.red : kind === "unplugged" ? islandInk.secondary : islandAccent.green;
  const glyph = kind === "low" ? BatteryLow : kind === "full" ? BatteryFull : kind === "unplugged" ? BatteryFull : Charging;
  const label = kind === "low" ? `Low battery, ${level} percent` : kind === "full" ? "Fully charged" : kind === "charging" ? `Charging, ${level} percent` : `On battery, ${level} percent`;
  return <BatteryActivity glyph={glyph} color={color} label={label} level={level} full={kind === "full"} />;
};

const BatteryActivity = ({ glyph, color, label, level, full }: { glyph: ReturnType<typeof glyphFrom>; color: string; label: string; level: number; full: boolean }) => {
  useActivity(
    () => ({
      id: BATTERY_ID,
      priority: 3,
      label,
      compact: { leading: <Glyph icon={glyph} color={color} />, trailing: full ? <CompactText color={color}>Full</CompactText> : <BatteryBar level={level} color={color} /> },
      minimal: <MinimalPair leading={<Glyph icon={glyph} color={color} />} trailing={<CompactText color={color}>{`${level}`}</CompactText>} />,
    }),
    [label, level, color, full],
  );
  return null;
};

// --- Focus session ---------------------------------------------------------------------------

const FOCUS = "#c7c7cc";

/** A focus session: gray, like the system's, counting down with Do Not Disturb on until it ends. */
export const FocusIsland = ({ focus }: { focus: { endsAt: number; duration: number } | null }) => {
  if (!focus) return null;
  return <FocusActivity endsAt={focus.endsAt} />;
};

const FocusActivity = ({ endsAt }: { endsAt: number }) => {
  useActivity(
    () => ({
      id: "focus",
      priority: 1,
      label: "Focus session, Do Not Disturb on",
      compact: {
        leading: <Glyph icon={MoonGlyph} color={FOCUS} />,
        trailing: (
          <CompactText color={FOCUS}>
            <RollingClock source={{ kind: "remaining", until: endsAt }} />
          </CompactText>
        ),
      },
      minimal: <MinimalPair leading={<Glyph icon={MoonGlyph} color={FOCUS} />} trailing={<CompactText color={FOCUS}><RollingClock source={{ kind: "remaining", until: endsAt }} /></CompactText>} />,
      expanded: {
        leading: (
          <ExpandedSide height={50}>
            <IslandRoundButton label="End focus session" size={48} color={tint(FOCUS, 0.22)} iconColor={FOCUS} onPress={() => dispatch({ type: "focus:stop" })}>
              <CloseGlyph size={20} />
            </IslandRoundButton>
          </ExpandedSide>
        ),
        trailing: (
          <div style={{ display: "grid", justifyItems: "end", textAlign: "right", paddingRight: 10 }}>
            <Caption color={FOCUS} style={{ fontSize: islandSize.subtitle, fontWeight: 600, lineHeight: "18px", paddingRight: 2 }}>
              Focus · Do Not Disturb
            </Caption>
            <ExpandedValue color={FOCUS} style={{ marginBottom: -2 }}>
              <RollingClock source={{ kind: "remaining", until: endsAt }} />
            </ExpandedValue>
          </div>
        ),
      },
    }),
    [endsAt],
  );
  return null;
};
