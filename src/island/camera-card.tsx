import { useEffect, useRef, useState } from "react";

import { islandFont, islandInk } from "@/components/islandcn/theme";
import type { Camera } from "@/shared/types";

const WIDTH = 256;
const HEIGHT = (WIDTH * 9) / 16;

/** Words in the names of built-in webcams, for when Windows gives no mounting information. */
const BUILT_IN_HINTS = ["integrated", "built-in", "true vision", "truevision", "wide vision", "front", "facetime", "internal"];
const NOT_BUILT_IN = ["virtual", "obs", "droidcam", "iriun", "phone", "usb video", "external"];

/** The built-in camera among the browser's cameras: matched by the name Windows gives it. */
const pickBuiltIn = (devices: MediaDeviceInfo[], cameras: Camera[]) => {
  const video = devices.filter((d) => d.kind === "videoinput");
  const names = cameras.filter((c) => c.builtIn).map((c) => c.name.toLowerCase());
  const byName = video.find((d) => names.some((n) => d.label.toLowerCase().startsWith(n) || d.label.toLowerCase().includes(n)));
  if (byName || names.length) return byName ?? null;
  // Windows said nothing about mounting: fall back to what built-in cameras are usually called.
  return video.find((d) => {
    const label = d.label.toLowerCase();
    return BUILT_IN_HINTS.some((h) => label.includes(h)) && !NOT_BUILT_IN.some((h) => label.includes(h));
  }) ?? null;
};

/**
 * The Camera applet: the PC's built-in camera, mirrored, in a 16:9 card. It runs only while the
 * card is on screen; going back or closing the island stops it.
 */
export const CameraCard = ({ cameras }: { cameras: Camera[] }) => {
  const video = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<"starting" | "live" | "denied" | "none">("starting");
  const camerasKey = cameras.map((c) => `${c.name}:${c.builtIn}`).join("|");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    // Only ever the PC's own camera: never an external or virtual one, even when it is the default.
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        const builtIn = pickBuiltIn(devices, cameras);
        if (!builtIn) throw new DOMException("No built-in camera", "NotFoundError");
        return navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: builtIn.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 }, aspectRatio: 16 / 9 },
          audio: false,
        });
      })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (video.current) video.current.srcObject = s;
        setStatus("live");
      })
      .catch((err: unknown) => {
        if (stopped) return;
        const name = err instanceof DOMException ? err.name : "";
        setStatus(name === "NotFoundError" || name === "OverconstrainedError" ? "none" : "denied");
      });
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camerasKey]);

  const message =
    status === "starting" ? "Starting camera…" : status === "none" ? "No built-in camera found" : status === "denied" ? "Camera blocked: allow desktop apps in Windows camera privacy settings" : null;

  return (
    <div style={{ display: "flex", justifyContent: "center", paddingTop: 4 }}>
      <div
        style={{
          position: "relative",
          width: WIDTH,
          height: HEIGHT,
          borderRadius: 18,
          overflow: "hidden",
          background: "#111",
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08)",
        }}
      >
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)", opacity: status === "live" ? 1 : 0, transition: "opacity 300ms ease-out" }}
        />
        {message ? (
          <span
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              padding: "0 20px",
              textAlign: "center",
              fontFamily: islandFont,
              fontSize: 13,
              lineHeight: "18px",
              color: islandInk.secondary,
            }}
          >
            {message}
          </span>
        ) : null}
        {status === "live" ? (
          <span style={{ position: "absolute", top: 10, right: 12, width: 7, height: 7, borderRadius: 4, background: "#32d74b", boxShadow: "0 0 6px #32d74b" }} aria-label="Camera on" />
        ) : null}
      </div>
    </div>
  );
};
