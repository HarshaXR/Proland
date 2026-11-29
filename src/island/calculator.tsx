import { useEffect, useSyncExternalStore } from "react";

import { islandFont } from "@/components/islandcn/theme";

/** iOS calculator colours. */
const ORANGE = "#ff9f0a";
const LIGHT = "#a5a5a5";
const DARK = "#333333";

type Op = "+" | "−" | "×" | "÷";

interface Calc {
  /** What is on the display, as typed. */
  entry: string;
  /** The value waiting for the second operand. */
  stored: number | null;
  op: Op | null;
  /** The next digit starts a fresh entry (after an operator or =). */
  fresh: boolean;
}

const start: Calc = { entry: "0", stored: null, op: null, fresh: false };

/**
 * The calculator's state, outside React: the display (top row) and the keypad (bottom) are in
 * different parts of the island, and it is kept between openings of the applet.
 */
let current: Calc = start;
const listeners = new Set<() => void>();
const store = {
  get: () => current,
  set: (next: Calc) => {
    current = next;
    listeners.forEach((l) => l());
  },
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
const useCalc = () => useSyncExternalStore(store.subscribe, store.get, store.get);
const hit = (key: string) => store.set(press(store.get(), key));

const apply = (a: number, b: number, op: Op) => (op === "+" ? a + b : op === "−" ? a - b : op === "×" ? a * b : b === 0 ? Number.NaN : a / b);

/** A number as the display shows it: grouped, at most nine significant digits, "Error" for nonsense. */
const show = (entry: string) => {
  if (entry === "Error") return entry;
  if (entry.endsWith(".")) return `${Number(entry.slice(0, -1)).toLocaleString("en-US")}.`;
  const n = Number(entry);
  if (!Number.isFinite(n)) return "Error";
  if (entry.includes(".") && !entry.includes("e")) {
    const [int, frac] = entry.split(".");
    return `${Number(int).toLocaleString("en-US")}.${frac}`;
  }
  return Math.abs(n) >= 1e9 ? n.toExponential(4) : n.toLocaleString("en-US", { maximumSignificantDigits: 9 });
};

const asEntry = (n: number) => (Number.isFinite(n) ? String(Number(n.toPrecision(12))) : "Error");

const press = (c: Calc, key: string): Calc => {
  if (key === "AC") return start;
  if (c.entry === "Error") c = start;
  if (/^[0-9]$/.test(key)) {
    if (c.fresh) return { ...c, entry: key, fresh: false };
    if (c.entry.replace(/[-.]/g, "").length >= 9) return c;
    return { ...c, entry: c.entry === "0" ? key : c.entry === "-0" ? `-${key}` : c.entry + key };
  }
  if (key === ".") {
    if (c.fresh) return { ...c, entry: "0.", fresh: false };
    return c.entry.includes(".") ? c : { ...c, entry: `${c.entry}.` };
  }
  if (key === "±") return { ...c, entry: c.entry.startsWith("-") ? c.entry.slice(1) : `-${c.entry}` };
  if (key === "%") return { ...c, entry: asEntry(Number(c.entry) / 100) };
  if (key === "=") {
    if (c.op === null || c.stored === null) return { ...c, fresh: true };
    return { entry: asEntry(apply(c.stored, Number(c.entry), c.op)), stored: null, op: null, fresh: true };
  }
  const op = key as Op;
  // Chained operators work as iOS does: 2 + 3 × shows 5 and carries on.
  if (c.op !== null && c.stored !== null && !c.fresh) {
    const result = apply(c.stored, Number(c.entry), c.op);
    return { entry: asEntry(result), stored: result, op, fresh: true };
  }
  return { ...c, stored: Number(c.entry), op, fresh: true };
};

/** The display, for the island's top row: right-aligned, shrinking as the number grows. */
export const CalculatorDisplay = () => {
  const calc = useCalc();
  const text = show(calc.entry);
  const size = text.length > 11 ? 22 : text.length > 8 ? 26 : 32;
  return (
    <div
      aria-live="polite"
      style={{ fontFamily: islandFont, fontSize: size, fontWeight: 300, lineHeight: "34px", color: "#fff", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", paddingRight: 10, transition: "font-size 160ms ease-out" }}
    >
      {text}
    </div>
  );
};

const Key = ({ label, color, text = "#fff", wide, active, onPress }: { label: string; color: string; text?: string; wide?: boolean; active?: boolean; onPress: () => void }) => (
  <button
    type="button"
    className="proland-calc-key"
    onClick={onPress}
    aria-label={label === "−" ? "minus" : label === "×" ? "times" : label === "÷" ? "divide" : label}
    style={{
      gridColumn: wide ? "span 2" : undefined,
      height: 32,
      border: 0,
      borderRadius: 16,
      cursor: "pointer",
      fontFamily: islandFont,
      fontSize: /[0-9.]/.test(label) ? 17 : 18,
      fontWeight: /[0-9.]/.test(label) ? 500 : 600,
      textAlign: wide ? "left" : "center",
      paddingLeft: wide ? 22 : 0,
      background: active ? "#fff" : color,
      color: active ? ORANGE : text,
      transition: "background-color 180ms ease-out, color 180ms ease-out, transform 120ms ease-out, filter 120ms ease-out",
    }}
  >
    {label}
  </button>
);

const rows: { label: string; kind: "fn" | "op" | "num"; wide?: boolean }[][] = [
  [{ label: "AC", kind: "fn" }, { label: "±", kind: "fn" }, { label: "%", kind: "fn" }, { label: "÷", kind: "op" }],
  [{ label: "7", kind: "num" }, { label: "8", kind: "num" }, { label: "9", kind: "num" }, { label: "×", kind: "op" }],
  [{ label: "4", kind: "num" }, { label: "5", kind: "num" }, { label: "6", kind: "num" }, { label: "−", kind: "op" }],
  [{ label: "1", kind: "num" }, { label: "2", kind: "num" }, { label: "3", kind: "num" }, { label: "+", kind: "op" }],
  [{ label: "0", kind: "num", wide: true }, { label: ".", kind: "num" }, { label: "=", kind: "op" }],
];

const keyFor: Record<string, string> = { "*": "×", x: "×", "/": "÷", "-": "−", "+": "+", Enter: "=", "=": "=", Escape: "AC", Delete: "AC", "%": "%", ".": ".", ",": "." };

/** The keypad. Typing works too while the island has the keyboard. */
export const CalculatorPad = () => {
  const calc = useCalc();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "Backspace") {
        const c = store.get();
        const cleared = c.fresh || c.entry.length <= 1 || (c.entry.length === 2 && c.entry.startsWith("-"));
        store.set({ ...c, entry: cleared ? "0" : c.entry.slice(0, -1) });
      } else {
        const key = /^[0-9]$/.test(e.key) ? e.key : keyFor[e.key];
        if (!key) return;
        hit(key);
      }
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
    {rows.flat().map((k) => (
      <Key
        key={k.label}
        label={k.label === "AC" && calc.entry !== "0" && !calc.fresh ? "C" : k.label}
        wide={k.wide}
        color={k.kind === "op" ? ORANGE : k.kind === "fn" ? LIGHT : DARK}
        text={k.kind === "fn" ? "#000" : "#fff"}
        active={k.kind === "op" && k.label !== "=" && calc.op === k.label && calc.fresh}
        onPress={() => hit(k.label === "C" ? "AC" : k.label)}
      />
    ))}
  </div>
  );
};

/** The applet's own icon, drawn after the picture: a dark tile, gray − and + keys, an orange = key. */
export const CalculatorIcon = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden="true">
    <defs>
      <linearGradient id="calc-tile" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3a3a3c" />
        <stop offset="1" stopColor="#1c1c1e" />
      </linearGradient>
      <linearGradient id="calc-key" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#8e8e93" />
        <stop offset="1" stopColor="#5a5a5e" />
      </linearGradient>
      <linearGradient id="calc-eq" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffb340" />
        <stop offset="1" stopColor="#e08600" />
      </linearGradient>
    </defs>
    <rect x="16" y="16" width="224" height="224" rx="54" fill="url(#calc-tile)" />
    <rect x="44" y="44" width="78" height="80" rx="16" fill="url(#calc-key)" />
    <rect x="44" y="132" width="78" height="80" rx="16" fill="url(#calc-key)" />
    <rect x="132" y="44" width="80" height="168" rx="16" fill="url(#calc-eq)" />
    <rect x="66" y="80" width="34" height="9" rx="4.5" fill="#f2f2f2" />
    <rect x="66" y="168" width="34" height="9" rx="4.5" fill="#f2f2f2" />
    <rect x="78.5" y="155.5" width="9" height="34" rx="4.5" fill="#f2f2f2" />
    <rect x="154" y="112" width="36" height="9" rx="4.5" fill="#fff4e0" />
    <rect x="154" y="134" width="36" height="9" rx="4.5" fill="#fff4e0" />
  </svg>
);

export type { Calc };
