/** The packed IANA data that FormatJS's add-*-tz modules pass to `__addTZData`. */
export interface PackedTimeZoneData {
  readonly abbrvs: string;
  readonly offsets: string;
  readonly zones: readonly string[];
}

/** One transition, as FormatJS stores it: start (ms), abbreviation, offset (s), DST. */
export type TimeZoneTransition = [number, string, number, boolean];

/**
 * FormatJS decodes every zone's transitions as soon as its data module loads:
 * about 100,000 small arrays for the golden set, 0.8 s on a Roku Ultra, when an
 * application formats in one or two zones. This keeps every zone name
 * enumerable (the polyfill validates names with `Object.keys`) and decodes a
 * zone the first time a formatter reads it, into exactly the layout of the
 * upstream `unpack`.
 */
export function lazyTimeZoneData(data: PackedTimeZoneData): Record<string, TimeZoneTransition[]> {
  const abbrvs = data.abbrvs.split("|");
  const offsets = data.offsets.split("|").map((n) => parseInt(n, 36));
  const zones: Record<string, TimeZoneTransition[]> = {};
  for (const packed of data.zones) {
    const end = packed.indexOf("|");
    const name = end < 0 ? packed : packed.slice(0, end);
    const store = (value: TimeZoneTransition[]) => {
      Object.defineProperty(zones, name, {
        value,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    };
    Object.defineProperty(zones, name, {
      configurable: true,
      enumerable: true,
      get() {
        const value = packed
          .split("|")
          .slice(1)
          .map((entry): TimeZoneTransition => {
            const [start, abbrv, offset, dst] = entry.split(",");
            return [
              start === "" ? -Infinity : parseInt(start, 36),
              abbrvs[+abbrv],
              offsets[+offset],
              dst === "1",
            ];
          });
        store(value);
        return value;
      },
      set: store,
    });
  }
  return zones;
}

/** Load a FormatJS time-zone data module with lazily decoded zones. */
export function addTimeZoneDataLazily(load: () => void): void {
  const formatter = Intl.DateTimeFormat as typeof Intl.DateTimeFormat & {
    __addTZData?: (data: PackedTimeZoneData) => void;
    tzData?: unknown;
  };
  const addTZData = formatter.__addTZData;
  if (typeof addTZData !== "function") return load();
  formatter.__addTZData = (data) => {
    formatter.tzData = lazyTimeZoneData(data);
  };
  try {
    load();
  } finally {
    // Later explicit data (an application adding every zone) keeps upstream behavior.
    formatter.__addTZData = addTZData;
  }
}
