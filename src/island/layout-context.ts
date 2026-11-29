import { createContext, useContext } from "react";

/** The island's expanded size: the engine's own, wide (Agents page) or tall (Camera applet). */
export type IslandLayout = "normal" | "wide" | "tall";

/** Lets an activity ask for a different expanded size. */
export const LayoutContext = createContext<{ setLayout: (layout: IslandLayout) => void }>({ setLayout: () => undefined });

export const useLayout = () => useContext(LayoutContext);

/** Sent by the click-through hook whenever the pointer moves onto or off the island. */
export const HOVER_EVENT = "proland:hover";
