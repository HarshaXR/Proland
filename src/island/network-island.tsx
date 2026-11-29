import { useEffect, useRef, useState } from "react";

import { Glyph } from "@/components/islandcn/glyph";
import { ExpandedBottom, SensorRow } from "@/components/islandcn/island-layout";
import { Caption, CompactText, ContextLabel, ExpandedSubtitle, ExpandedTitle, MinimalPair } from "@/components/islandcn/island-text";
import { MetricRow } from "@/components/islandcn/metric";
import { islandAccent } from "@/components/islandcn/theme";
import { useActivity } from "@/components/islandcn/use-activity";
import type { NetState } from "@/shared/types";

import { EthernetGlyph, WifiGlyph, WifiOffGlyph } from "./glyphs";

const PEEK_MS = 4500;

const NetActivity = ({ net, alertKey }: { net: NetState; alertKey: number }) => {
  const offline = !net.online;
  const color = offline ? islandAccent.red : islandAccent.green;
  const glyph = offline ? WifiOffGlyph : net.kind === "ethernet" ? EthernetGlyph : WifiGlyph;
  const name = offline ? (net.ssid ? `${net.ssid} · no internet` : "No connection") : net.kind === "wifi" ? (net.ssid ?? "Wi-Fi") : "Ethernet";
  const short = offline ? "Offline" : net.latency !== null ? `${net.latency}ms` : "Online";
  const kindLabel = net.kind === "wifi" ? "Wi-Fi" : net.kind === "ethernet" ? "Ethernet" : "Network";

  const controls = useActivity(
    () => ({
      id: "network",
      priority: offline ? 1 : 0,
      label: offline ? "No internet connection" : `Connected to ${name}`,
      compact: {
        leading: <Glyph icon={glyph} color={color} />,
        trailing: <CompactText color={color}>{short}</CompactText>,
      },
      minimal: <MinimalPair leading={<Glyph icon={glyph} color={color} />} trailing={<CompactText color={color}>{offline ? "!" : ""}</CompactText>} />,
      expanded: {
        leading: (
          <SensorRow glyph={<Glyph icon={glyph} color={color} size={18} />}>
            <ContextLabel>{kindLabel}</ContextLabel>
          </SensorRow>
        ),
        trailing: (
          <SensorRow align="end">
            <Caption color={color}>{offline ? "Offline" : "Connected"}</Caption>
          </SensorRow>
        ),
        bottom: (
          <ExpandedBottom reach="inset" gap={10}>
            <div style={{ display: "grid", gap: 2 }}>
              <ExpandedTitle>{name}</ExpandedTitle>
              <ExpandedSubtitle>{offline ? "Check your router or cable" : "Internet reachable"}</ExpandedSubtitle>
            </div>
            <MetricRow
              metrics={[
                { label: "Signal", value: net.signal !== null ? String(net.signal) : "—", unit: net.signal !== null ? "%" : undefined },
                { label: "Latency", value: net.latency !== null ? String(net.latency) : "—", unit: net.latency !== null ? "ms" : undefined, color },
                { label: "Type", value: kindLabel },
              ]}
            />
          </ExpandedBottom>
        ),
      },
    }),
    [offline, name, short, net.signal, net.latency, kindLabel],
  );

  useEffect(() => {
    // Shown inline in the pill: no expanding alert.
    void alertKey;
    void controls;
  }, [alertKey, controls]);

  return null;
};

/**
 * Connectivity comes and goes on the island: offline stays until it's back; a change of network
 * (or a peek from the panel) shows for a few seconds and leaves.
 */
export const NetworkIsland = ({ net, peek }: { net: NetState; peek: number }) => {
  const [peeking, setPeeking] = useState(false);
  const [alertKey, setAlertKey] = useState(0);
  const last = useRef<string | null>(null);
  const lastPeek = useRef(peek);

  const signature = net.checkedAt === 0 ? null : `${net.online}|${net.kind}|${net.ssid ?? ""}`;

  useEffect(() => {
    if (signature === null) return;
    const before = last.current;
    last.current = signature;
    if (before !== null && before !== signature) {
      setPeeking(true);
      setAlertKey((k) => k + 1);
    }
  }, [signature]);

  useEffect(() => {
    if (peek === lastPeek.current) return;
    lastPeek.current = peek;
    setPeeking(true);
    setAlertKey((k) => k + 1);
  }, [peek]);

  useEffect(() => {
    if (!peeking) return;
    const t = window.setTimeout(() => setPeeking(false), PEEK_MS);
    return () => window.clearTimeout(t);
  }, [peeking, alertKey]);

  if (net.checkedAt === 0) return null;
  if (!peeking && net.online) return null;
  return <NetActivity net={net} alertKey={alertKey} />;
};
