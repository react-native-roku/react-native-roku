import { useEffect, useState } from "react";

/** The result of a simulated request, undefined until it arrives. Ignores a result that comes after the key changed. */
export function useLoaded<T>(key: string, load: () => Promise<T>, label?: string): T | undefined {
  const [state, setState] = useState<{ key: string; value: T }>();
  useEffect(() => {
    let current = true;
    load().then((value) => {
      if (!current) return;
      if (label) console.log(`RNR_TV_WAVE ${label} ${key}`);
      setState({ key, value });
    });
    return () => {
      current = false;
    };
    // The loader is a function of the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state.value : undefined;
}
