// Reading the focused control from the ECP `query/app-ui` tree.

const decodeEntities = (text) =>
  text
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

function decodeName(raw) {
  const text = decodeEntities(raw);
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * The name (`nativeID`) of the deepest focused node that has one, or null when
 * the tree shows none. Focus is a chain: every ancestor of the focused control
 * reports `focused="true"` too, so the last named node in document order is the
 * control itself. A node without a `nativeID` has a generated `_roku-` name; it
 * is returned as is, so a journey fails with what the device really showed
 * instead of skipping to an ancestor.
 */
export function parseFocusedControl(xml) {
  let found = null;
  for (const tag of xml.matchAll(/<[A-Za-z][\w:.-]*\s[^>]*>/g)) {
    const text = tag[0];
    if (!/\bfocused="true"/.test(text)) continue;
    const name = /\bname="([^"]*)"/.exec(text)?.[1];
    if (name) found = decodeName(name);
  }
  return found;
}

/** Resolve the same launch-local observation on both ECP and the recording host. */
export function labFocusSelector(mode, native, observation) {
  const { mode: source, focus } = observation ?? {};
  if (
    native?.startsWith("roku-error") ||
    source !== mode ||
    !focus ||
    typeof focus.selector !== "string"
  )
    return null;
  if (mode === "native" && (!native || native !== focus.id)) return null;
  return focus.selector || null;
}

/** A prebuilt channel must supply its own fresh observation, from the current launch. */
export function createFocusReader(client, { mode, observation, launched } = {}) {
  return async () => {
    const xml = await client.query("app-ui");
    const native = parseFocusedControl(xml);
    if (!mode) return native;
    if (!/<plugin\b[^>]*\bid="dev"/.test(xml) || native?.startsWith("roku-error")) return null;
    const record = observation()?.findLast(
      ({ t, text }) => t >= launched() && text.includes("RNR_LAB_FOCUS "),
    );
    if (!record) return null;
    try {
      return labFocusSelector(mode, native, JSON.parse(record.text.split("RNR_LAB_FOCUS ").at(-1)));
    } catch {
      return null;
    }
  };
}
