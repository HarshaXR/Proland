import { useEffect, useRef, useState } from "react";

import { islandFont, islandInk } from "@/components/islandcn/theme";
import type { Todo } from "@/shared/types";
import { dispatch } from "@/shared/use-app-state";

/** Apple's yellow, as its dark appearance draws it. */
const YELLOW = "#FFD60A";
const ROW = 32;
/** The list grows the island up to this many rows, then scrolls. */
const MAX_ROWS = 5;

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/** The list as last edited here, so it survives the island rebuilding its content. */
let local: Todo[] | null = null;

const Check = ({ done, onToggle }: { done: boolean; onToggle: () => void }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={done}
    aria-label={done ? "Mark as not done" : "Mark as done"}
    onClick={onToggle}
    style={{
      appearance: "none",
      flex: "none",
      width: 20,
      height: 20,
      padding: 0,
      borderRadius: "50%",
      cursor: "pointer",
      display: "grid",
      placeItems: "center",
      border: done ? "none" : `1.5px solid ${islandInk.tertiary}`,
      background: done ? YELLOW : "transparent",
      transition: "background-color 180ms ease-out, transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1)",
      transform: done ? "scale(1)" : "scale(0.94)",
    }}
  >
    {done ? (
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M2.5 6.2 L5 8.6 L9.6 3.6" fill="none" stroke="#000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ) : null}
  </button>
);

/**
 * The To Do applet: one line per item. Enter makes a new item below the one being typed,
 * Backspace on an empty item removes it; checked items take Apple's yellow. The list grows the
 * island as it gets longer, then scrolls.
 */
export const TodoList = ({ todos }: { todos: Todo[] }) => {
  const [items, setItems] = useState<Todo[]>(() => {
    const start = local ?? todos;
    return start.length ? start : [{ id: newId(), text: "", done: false }];
  });
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useRef<{ id: string; at: "end" | "start" } | null>(null);
  const saveTimer = useRef(0);

  // Keep the store in step, a moment after typing stops; empty lines are not worth keeping.
  useEffect(() => {
    local = items;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => dispatch({ type: "todo:set", todos: items.filter((t) => t.text.trim() || t.done) }), 350);
  }, [items]);
  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  useEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    const el = inputs.current.get(want.id);
    if (el) {
      el.focus();
      const at = want.at === "end" ? el.value.length : 0;
      el.setSelectionRange(at, at);
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    focusNext.current = null;
  });

  const update = (id: string, patch: Partial<Todo>) => setItems((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    // Keys typed here belong to the list, not to the island's shortcuts.
    e.stopPropagation();
    const item = items[index];
    if (e.key === "Enter") {
      e.preventDefault();
      const fresh = { id: newId(), text: "", done: false };
      focusNext.current = { id: fresh.id, at: "start" };
      setItems((list) => [...list.slice(0, index + 1), fresh, ...list.slice(index + 1)]);
    } else if (e.key === "Backspace" && item.text === "" && items.length > 1) {
      e.preventDefault();
      const before = items[index - 1] ?? items[index + 1];
      if (before) focusNext.current = { id: before.id, at: "end" };
      setItems((list) => list.filter((t) => t.id !== item.id));
    } else if (e.key === "ArrowUp" && index > 0) {
      e.preventDefault();
      focusNext.current = { id: items[index - 1].id, at: "end" };
      setItems((list) => [...list]);
    } else if (e.key === "ArrowDown" && index < items.length - 1) {
      e.preventDefault();
      focusNext.current = { id: items[index + 1].id, at: "end" };
      setItems((list) => [...list]);
    } else if (e.key === "Escape") {
      e.currentTarget.blur();
    }
  };

  const left = items.filter((t) => !t.done && t.text.trim()).length;

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div
        className="proland-scroll"
        style={{ maxHeight: ROW * MAX_ROWS, overflowY: "auto", overscrollBehavior: "contain", paddingRight: 4, marginRight: -4 }}
        onWheel={(e) => e.stopPropagation()}
      >
        {items.map((item, i) => (
          <div key={item.id} className="proland-todo-row" style={{ height: ROW, display: "flex", alignItems: "center", gap: 10 }}>
            <Check done={item.done} onToggle={() => update(item.id, { done: !item.done })} />
            <input
              ref={(el) => {
                if (el) inputs.current.set(item.id, el);
                else inputs.current.delete(item.id);
              }}
              value={item.text}
              placeholder={i === 0 && items.length === 1 ? "New item" : ""}
              onChange={(e) => update(item.id, { text: e.target.value })}
              onKeyDown={(e) => onKey(e, i)}
              style={{
                flex: 1,
                minWidth: 0,
                height: ROW - 4,
                border: 0,
                outline: "none",
                padding: 0,
                background: "transparent",
                fontFamily: islandFont,
                fontSize: 15,
                color: item.done ? islandInk.tertiary : islandInk.primary,
                textDecoration: item.done ? "line-through" : "none",
                textDecorationColor: islandInk.tertiary,
                transition: "color 200ms ease-out",
              }}
            />
          </div>
        ))}
      </div>
      <span style={{ fontFamily: islandFont, fontSize: 12, color: islandInk.tertiary }}>{left ? `${left} to do · Enter for a new item` : "All done · Enter for a new item"}</span>
    </div>
  );
};
