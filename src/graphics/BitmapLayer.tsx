import { createElement, useEffect, useState, useRef } from "react";
import { warnOnce } from "../host/degrade";
import { useNativeHost } from "../react-native/nativeHostContext";
import { acquireRaster, warnRasterFallback } from "./acquireRaster";
import { useRasterLoadStatus } from "./useRasterLoadStatus";
import { warnOnce } from "../host/degrade";
import type { TextRasterLease } from "./textRaster.types";
const warnBitmapRelease = () =>
  warnOnce(
    "bitmap-layer-release",
    "C04_RASTER_RELEASE",
    "The bitmap provider could not release a lease. The scene can still continue.",
  );

function releaseBitmap(lease?: TextRasterLease): void {
  if (!lease) return;
  try {
    void Promise.resolve(lease.release()).catch(warnBitmapRelease);
  } catch {
    warnBitmapRelease();
  }
}

export function BitmapLayer({
  identity,
  width,
  height,
  pixels,
}: {
  identity: string;
  width: number;
  height: number;
  pixels: () => Uint8Array;
}) {
  const host = useNativeHost();
  const render = useRef(pixels);
  render.current = pixels;
  identity = `${width}x${height}:${identity}`;
  const [state, setState] = useState<
    { identity: string; uri: string } | { identity: string; error: unknown }
  >();
  const [failed, setFailed] = useState<{ identity: string; retry: boolean }>();
  const current = failed?.identity === identity ? failed : undefined;
  const exhausted = current?.retry === false;
  const decode = useRasterLoadStatus(
    () => {
      if (current?.retry) warnRasterFallback("graphic");
      setFailed({ identity, retry: !current?.retry });
    },
    current ?? identity,
    host.whenCommitted,
    !exhausted && state?.identity === identity && "uri" in state ? state.uri : undefined,
  );
  useEffect(() => {
    if (exhausted) return;
    let active = true,
      lease: TextRasterLease | undefined;
    const port = host.raster?.acquirePixels;
    if (!port) {
      warnOnce(
        "C09_RASTER_PORT",
        "C09_RASTER_PORT",
        "No bitmap provider is installed; leaving the graphic empty.",
      );
      return;
    }
    void acquireRaster(
      "graphic",
      () =>
        port.call(host.raster, {
          key: identity,
          width,
          height,
          pixels: () => render.current(),
        }),
      () => active,
      (value) => {
        if (!active) releaseBitmap(value);
        else {
          lease = value;
          setState({ identity, uri: value.image.uri });
        }
      },
      () => setState(undefined),
    ).catch((error) => {
      if (active) setState({ identity, error });
    });
    return () => {
      active = false;
      releaseBitmap(lease);
    };
  }, [host, identity, width, height, exhausted]);
  if (state?.identity === identity && "error" in state) throw state.error;
  return !exhausted && state?.identity === identity && "uri" in state
    ? createElement("poster", {
        key: current?.retry ? "retry" : identity,
        events: decode.events,
        fields: { uri: state.uri, loadDisplayMode: "scaleToFit" },
        layout: { decoration: "background" },
      })
    : null;
}
