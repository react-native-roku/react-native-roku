/** Expo SDK 58 waits for an effect before drawing a Material Symbol. On Roku
 * a packaged font is already available when React renders the view. */
export const expoSymbolViewFile =
  /[/\\]node_modules[/\\]expo-symbols[/\\]build[/\\]SymbolView\.js$/;

export function prepareExpoSymbolView(source) {
  const state = /\bconst \[loaded, setLoaded\] = useState\(false\);/;
  if (!state.test(source) || !source.includes("loadAsync({")) return source;
  return (
    'import { isLoaded as rnrIsSymbolFontLoaded } from "expo-font";\n' +
    source.replace(
      state,
      "const [loaded, setLoaded] = useState(() => rnrIsSymbolFontLoaded(font.name));",
    )
  );
}
