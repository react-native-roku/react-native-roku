/** Seed only the recording host's in-memory registry. Production channels never read this input. */
export function hostStorage(fixture, now = Date.now()) {
  const sections = new Map();
  if (fixture === undefined) return sections;
  if (fixture?.schema !== "react-native-roku-host-storage/v1" || !Array.isArray(fixture.entries))
    throw Error("Unrecognized north-star host storage fixture");
  for (const entry of fixture.entries) {
    if (
      !entry ||
      typeof entry.section !== "string" ||
      !entry.section ||
      typeof entry.key !== "string" ||
      !entry.key
    )
      throw Error("Host storage entries require a section and key");
    if (
      "json" in entry === "value" in entry ||
      ("value" in entry && typeof entry.value !== "string")
    )
      throw Error("Host storage entries need one JSON value or one raw string value");
    const values = sections.get(entry.section) ?? new Map();
    if (values.has(entry.key))
      throw Error(`Duplicate host storage key ${entry.section}/${entry.key}`);
    const value =
      "value" in entry
        ? entry.value
        : JSON.stringify(entry.json, (_key, v) =>
            v &&
            typeof v === "object" &&
            !Array.isArray(v) &&
            Object.keys(v).length === 1 &&
            v.$mountTimeMs === true
              ? now
              : v,
          );
    values.set(entry.key, value);
    sections.set(entry.section, values);
  }
  return sections;
}
