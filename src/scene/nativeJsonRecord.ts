/** Native string fields are initially empty. A delivered value must be a JSON record. */
export function nativeJsonRecord<T extends object>(
  value: unknown,
  warn: () => void,
): T | undefined {
  if (value === "") return undefined;
  if (typeof value === "string") {
    try {
      const record: unknown = JSON.parse(value);
      if (record !== null && typeof record === "object" && !Array.isArray(record))
        return record as T;
    } catch {
      // A malformed publication never affects the current request.
    }
  }
  warn();
  return undefined;
}
