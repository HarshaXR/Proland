import { useSyncExternalStore } from "react";

import { useIslandContext } from "@/lib/island/context";

/** Every live activity joins this group, so they take turns in one unchanged island (pill or notch). */
export const NOTCH_GROUP = "notch";

/** Short notices and ringing alarms stay out of the group: they take over the notch for a moment. */
const OUTSIDE = new Set(["osd", "caps", "bluetooth", "battery", "network", "tray-drop"]);

/** The group a starting activity joins: the island's, for live activities. */
export const groupFor = (id: string): string | undefined => (!OUTSIDE.has(id) && !id.startsWith("ring-") ? NOTCH_GROUP : undefined);

/** The notch group's activity in front (shown in the notch), or null. */
export const useNotchFront = (): string | null => {
  const context = useIslandContext();
  const store = context?.store;
  return useSyncExternalStore(
    (cb) => store?.subscribe(cb) ?? (() => undefined),
    () => {
      const snap = store?.getSnapshot();
      if (!snap) return null;
      const forward = snap.front[NOTCH_GROUP];
      const members = snap.activities.filter((a) => a.group === NOTCH_GROUP);
      if (forward && members.some((a) => a.id === forward)) return forward;
      return members.reduce<(typeof members)[number] | null>((first, a) => (first === null || a.order < first.order ? a : first), null)?.id ?? null;
    },
    () => null,
  );
};
