// SceneGraph can put a Text nativeID on its wrapper and draw the raster
// in an unnamed Poster beside the hidden fallback Label.
export function settingsRastersLoaded(xml) {
  const pending = new Set(["settings-tracked", "settings-shadowed"]);
  const stack = [];
  for (const [, closing, type, attrs, selfClosing] of xml.matchAll(
    /<(\/?)([A-Za-z][\w-]*)([^<>]*?)(\/?)>/g,
  )) {
    if (closing) {
      if (stack.pop()?.type !== type) return false;
      continue;
    }
    const parent = stack.at(-1);
    const name = /\sname="([^"]*)"/.exec(attrs)?.[1];
    const hidden = parent?.hidden || attrs.includes('visible="false"');
    if (
      type === "Poster" &&
      !hidden &&
      /\suri="tmp:\/react-native-roku-text-[^"]+\.png"/.test(attrs) &&
      attrs.includes('loadStatus="3"')
    ) {
      const owner = name || (parent?.type === "RenderableNode" && parent.name);
      pending.delete(owner);
    }
    if (!selfClosing) stack.push({ type, name, hidden });
  }
  return !stack.length && pending.size === 0;
}
