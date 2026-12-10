/**
 * Replaces expo-font/build/FontHooks.js.
 *
 * Why: the library's last line is
 *
 *   export const useFonts = typeof window === 'undefined' ? useStaticFonts : useRuntimeFonts;
 *
 * Roku has no `window`, so `useFonts` would be the server-rendering version: it
 * starts `loadAsync(map)`, ignores the result and returns `[true, null]` at once. The
 * first screen would then draw before the fonts are registered, and a font that fails to load
 * would be an unhandled rejection. This file is the library's `useRuntimeFonts`, which
 * is what iOS and Android run: `[false, null]` until every family is loaded, then
 * `[true, null]`, or `[false, error]`. The function bodies are the library's own.
 *
 * The two helpers it needs (`loadAsync`, `isLoaded`) come from the library's index.
 * That module re-exports this one, so the two import each other; neither reads
 * the other while it loads, only when `useFonts` runs.
 */
import { useEffect, useState } from "react";
import { isLoaded, loadAsync } from "expo-font";

type FontMap = string | readonly { fontFamily?: unknown }[] | Record<string, unknown>;

function isMapLoaded(map: FontMap): boolean {
  if (typeof map === "string") return isLoaded(map);
  if (Array.isArray(map))
    return map.every((definition) => {
      const fontFamily = definition?.fontFamily;
      return typeof fontFamily === "string" && isLoaded(fontFamily);
    });
  return Object.keys(map).every((fontFamily) => isLoaded(fontFamily));
}

export function useFonts(map: FontMap): [boolean, Error | null] {
  const [loaded, setLoaded] = useState(isMapLoaded(map));
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let isMounted = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    loadAsync(map as any)
      .then(() => {
        if (isMounted) setLoaded(true);
      })
      .catch((failure: Error) => {
        if (isMounted) setError(failure);
      });
    return () => {
      isMounted = false;
    };
    // The library does not reload when the map changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [loaded, error];
}
