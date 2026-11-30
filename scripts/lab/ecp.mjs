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

/** An `app-ui` reader over a Roku device client. */
export function createFocusReader(client) {
  return async () => parseFocusedControl(await client.query("app-ui"));
}
