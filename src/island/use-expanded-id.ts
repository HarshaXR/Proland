import { useSyncExternalStore } from "react";

import { useIslandContext } from "@/lib/island/context";

/** Id of the activity the island has expanded, or null. The public API only says that it is expanded. */
export const useExpandedId = (): string | null => {
  const context = useIslandContext();
  if (!context) throw new Error("useExpandedId must be inside <IslandProvider>.");
  const { store } = context;
  return useSyncExternalStore(
    store.subscribe,
    () => store.getSnapshot().expanded?.id ?? null,
    () => null,
  );
};
