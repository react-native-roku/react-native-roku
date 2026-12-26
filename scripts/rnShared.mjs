// What the surface, ledger and diff scripts share. It imports nothing, so the
// diff and the intake report run without an install.

/** Bumped to v2 when surfaces began to record expanded types. */
export const SURFACE_SCHEMA = "react-native-roku-rn-surface/v2";
export const MEMBER_FIELDS = ["props", "members", "instanceMembers"];

/** Stable code-unit order, independent of the machine's locale. */
export const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const sortedObject = (entries) =>
  Object.fromEntries([...entries].sort(([a], [b]) => compare(a, b)));
