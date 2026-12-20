import { formatEnglishDate } from "./dateEnglish";
import { dateLocaleOptions } from "./dateLocaleRuntime";
import { warnOnce } from "../host/degrade";

const english = "en-US";
const utcAliases = new Set(["utc", "gmt", "etc/utc", "etc/gmt"]);
const names = [
  "DateTimeFormat",
  "NumberFormat",
  "PluralRules",
  "Collator",
  "RelativeTimeFormat",
  "ListFormat",
] as const;

function warnFallback() {
  warnOnce(
    "portable-intl",
    "C23_TIME_ZONE",
    'Roku is using compact US English Intl formatters. Alternate zones use UTC. Import "react-native-roku/intl/en" for English Intl with named time-zone data.',
  );
}

function supportedLocalesOf(locales?: Intl.LocalesArgument): string[] {
  const requested = locales === undefined ? [] : Array.isArray(locales) ? locales : [locales];
  const supported = new Set<string>();
  for (const requestedLocale of requested) {
    const parts = String(requestedLocale).split("-");
    if (parts[0].toLowerCase() !== "en" || parts.some((part) => !/^[a-z0-9]{1,8}$/i.test(part)))
      continue;
    let extension = false;
    supported.add(
      parts
        .map((part, index) => {
          extension ||= part.length === 1;
          if (index === 0 || extension) return part.toLowerCase();
          if (part.length === 2) return part.toUpperCase();
          if (part.length === 4) return part[0].toUpperCase() + part.slice(1).toLowerCase();
          return part.toLowerCase();
        })
        .join("-"),
    );
  }
  return [...supported];
}

function formatter<Options, Result>(create: (options?: Options) => Result) {
  function PortableFormatter(_locales?: Intl.LocalesArgument, options?: Options) {
    warnFallback();
    return create(options);
  }
  return Object.assign(PortableFormatter, { supportedLocalesOf });
}

function joinParts(parts: readonly { value: string }[]): string {
  return parts.map(({ value }) => value).join("");
}

function createDateTimeFormat(
  localZone: string | null | undefined,
  options?: Intl.DateTimeFormatOptions,
) {
  const settings = dateLocaleOptions("date", options);
  const requested =
    settings.timeZone === undefined ? undefined : String(settings.timeZone).toLowerCase();
  const zone =
    requested === undefined ||
    (!utcAliases.has(requested) && requested === localZone?.toLowerCase())
      ? (localZone ?? undefined)
      : "UTC";
  if (requested !== undefined && zone === "UTC")
    Object.defineProperty(settings, "timeZone", { value: "UTC" });
  const dateFor = (value: number | Date): Date => {
    const date = new Date(+value);
    if (!Number.isFinite(date.getTime())) throw new RangeError("Invalid time value");
    return date;
  };
  // Validate at construction even if the application only keeps the formatter for later.
  formatEnglishDate(new Date(0), english, settings, localZone, undefined, warnFallback);
  const format = (value: number | Date = Date.now()) =>
    formatEnglishDate(dateFor(value), english, settings, localZone, undefined, warnFallback);
  return {
    format,
    formatToParts(value: number | Date = Date.now()): Intl.DateTimeFormatPart[] {
      const parts: Intl.DateTimeFormatPart[] = [];
      // The English formatter inserts a fragment index where it renders a field.
      // Reading the fragments in output order preserves style-specific punctuation.
      const marked = formatEnglishDate(
        dateFor(value),
        english,
        settings,
        localZone,
        (type, text) => {
          parts.push({ type, value: text });
          return `\0${parts.length - 1}\0`;
        },
        warnFallback,
      );
      return marked.split("\0").flatMap((part, index) => {
        if (index % 2) return [parts[Number(part)]];
        return part ? [{ type: "literal", value: part }] : [];
      });
    },
    formatRange(start: Date | number, end: Date | number) {
      if (+start > +end) throw new RangeError("Invalid time range");
      const left = format(start),
        right = format(end);
      return left === right ? left : `${left} – ${right}`;
    },
    resolvedOptions() {
      return {
        ...options,
        locale: english,
        calendar: "gregory",
        numberingSystem: "latn",
        timeZone: zone,
      };
    },
  };
}

function createNumberFormat(options: Intl.NumberFormatOptions = {}) {
  const { style = "decimal", currency, notation, useGrouping = true, unit } = options;
  const minimumFractionDigits = options.minimumFractionDigits ?? (style === "currency" ? 2 : 0);
  const maximumFractionDigits =
    options.maximumFractionDigits ??
    Math.max(minimumFractionDigits, style === "decimal" && notation !== "compact" ? 3 : 0);
  if (
    minimumFractionDigits > maximumFractionDigits ||
    maximumFractionDigits > 20 ||
    minimumFractionDigits < 0
  )
    throw new RangeError("Invalid fraction digit range");
  const minimumIntegerDigits = options.minimumIntegerDigits ?? 1;
  const compact = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1000, "K"],
  ] as const;
  const currencies: Record<string, string> = {
    USD: "$",
    EUR: "€",
    GBP: "£",
    JPY: "¥",
    CAD: "CA$",
    AUD: "A$",
  };
  const formatToParts = (input: number | bigint): Intl.NumberFormatPart[] => {
    const number = Number(input);
    const negative = number < 0 || Object.is(number, -0);
    const parts: Intl.NumberFormatPart[] = [];
    const add = (type: Intl.NumberFormatPartTypes, value: string) => parts.push({ type, value });
    const sign = options.signDisplay as string | undefined;
    if (sign !== "never" && !(sign === "exceptZero" && !number)) {
      if (negative && !(sign === "negative" && !number)) add("minusSign", "-");
      else if (!negative && (sign === "always" || sign === "exceptZero")) add("plusSign", "+");
    }
    if (style === "currency" && currency) {
      const code = currency.toUpperCase();
      add("currency", options.currencyDisplay === "code" ? code : (currencies[code] ?? code));
      if (parts.at(-1)?.value === code) add("literal", "\u00a0");
    }
    const absolute = Math.abs(number) * (style === "percent" ? 100 : 1);
    const compactUnit =
      notation === "compact" && Number.isFinite(absolute)
        ? compact.find(([scale]) => absolute >= scale)
        : undefined;
    if (!Number.isFinite(number)) {
      add(Number.isNaN(number) ? "nan" : "infinity", Number.isNaN(number) ? "NaN" : "∞");
    } else {
      const decimal =
        typeof input === "bigint" && style !== "percent" && !compactUnit
          ? (input < 0n ? -input : input).toString()
          : (absolute / (compactUnit?.[0] ?? 1)).toFixed(maximumFractionDigits);
      const [integer, fractional = ""] = decimal.split(".");
      const padded = integer.padStart(minimumIntegerDigits, "0");
      const groups =
        useGrouping && !compactUnit && /^\d+$/.test(padded)
          ? padded.replace(/\B(?=(\d{3})+(?!\d))/g, ",").split(",")
          : [padded];
      groups.forEach((group, index) => {
        if (index) add("group", ",");
        add("integer", group);
      });
      const fraction = fractional.replace(/0+$/, "").padEnd(minimumFractionDigits, "0");
      if (fraction) {
        add("decimal", ".");
        add("fraction", fraction);
      }
      if (compactUnit) add("compact", compactUnit[1]);
    }
    if (style === "percent") add("percentSign", "%");
    if (style === "unit" && unit) {
      add("literal", " ");
      add("unit", unit);
    }
    return parts;
  };
  return {
    format: (value: number | bigint) => joinParts(formatToParts(value)),
    formatToParts,
    resolvedOptions: () => ({
      ...options,
      style,
      locale: english,
      numberingSystem: "latn",
      minimumFractionDigits,
      maximumFractionDigits,
      minimumIntegerDigits,
    }),
  };
}

function createPluralRules(options: Intl.PluralRulesOptions = {}) {
  const { type = "cardinal", maximumFractionDigits = 3 } = options;
  const select = (value: number): string => {
    const number = Math.abs(Number(value));
    if (!Number.isFinite(number)) return "other";
    const rounded = Number(number.toFixed(Math.min(20, maximumFractionDigits)));
    if (type !== "ordinal")
      return rounded === 1 && !options.minimumFractionDigits ? "one" : "other";
    if (rounded % 100 >= 11 && rounded % 100 <= 13) return "other";
    if (rounded % 10 === 1) return "one";
    if (rounded % 10 === 2) return "two";
    if (rounded % 10 === 3) return "few";
    return "other";
  };
  return {
    select,
    selectRange: (_start: number, _end: number) => "other",
    resolvedOptions: () => ({
      ...options,
      type,
      locale: english,
      pluralCategories: type === "ordinal" ? ["few", "one", "two", "other"] : ["one", "other"],
    }),
  };
}

function createCollator(options: Intl.CollatorOptions = {}) {
  const { sensitivity = "variant", numeric = false, ignorePunctuation = false } = options;
  const normalize = (input: string): string => {
    let value = String(input);
    if (typeof value.normalize === "function") value = value.normalize("NFD");
    if (sensitivity === "base" || sensitivity === "case")
      value = value.replace(/[\u0300-\u036f]/g, "");
    if (sensitivity === "base" || sensitivity === "accent") value = value.toLowerCase();
    return ignorePunctuation
      ? value.replace(/[\s\u0021-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u007e\u2000-\u206f]/g, "")
      : value;
  };
  const compareText = (left: string, right: string) => (left === right ? 0 : left < right ? -1 : 1);
  const compare = (left: string, right: string): number => {
    const a = normalize(left),
      b = normalize(right);
    if (!numeric) return compareText(a, b);
    const segmentsA = a.match(/\d+|\D+/g) ?? [],
      segmentsB = b.match(/\d+|\D+/g) ?? [];
    for (let index = 0; index < Math.min(segmentsA.length, segmentsB.length); index++) {
      let aSegment = segmentsA[index],
        bSegment = segmentsB[index];
      if (/^\d/.test(aSegment) && /^\d/.test(bSegment)) {
        aSegment = aSegment.replace(/^0+(?=\d)/, "");
        bSegment = bSegment.replace(/^0+(?=\d)/, "");
        if (aSegment.length !== bSegment.length)
          return Math.sign(aSegment.length - bSegment.length);
      }
      const result = compareText(aSegment, bSegment);
      if (result) return result;
    }
    return Math.sign(segmentsA.length - segmentsB.length);
  };
  return {
    compare,
    resolvedOptions: () => ({
      ...options,
      locale: english,
      sensitivity,
      numeric,
      ignorePunctuation,
    }),
  };
}

function createRelativeTimeFormat(options: Intl.RelativeTimeFormatOptions = {}) {
  const { numeric = "always", style = "long" } = options;
  const number = createNumberFormat();
  const aliases: Record<string, readonly string[]> = {
    second: ["", "now"],
    day: ["yesterday", "today", "tomorrow"],
  };
  const formatToParts = (
    value: number,
    rawUnit: Intl.RelativeTimeFormatUnit,
  ): Intl.RelativeTimeFormatPart[] => {
    const unit = rawUnit.replace(/s$/, "") as Intl.RelativeTimeFormatUnitSingular;
    if (!Number.isFinite(value)) throw new RangeError("Invalid relative time value");
    const literal = (text: string): Intl.RelativeTimeFormatPart => ({
      type: "literal",
      value: text,
    });
    if (numeric === "auto" && Number.isInteger(value) && Math.abs(value) <= 1) {
      const named = aliases[unit]?.[value + 1];
      if (named) return [literal(named)];
      if (unit !== "second" && unit !== "minute" && unit !== "hour")
        return [literal(`${value < 0 ? "last" : value > 0 ? "next" : "this"} ${unit}`)];
    }
    const before = value < 0 || Object.is(value, -0);
    const parts = number.formatToParts(Math.abs(value)).map(({ type, value: part }) => ({
      type,
      value: part,
      unit,
    })) as Intl.RelativeTimeFormatPart[];
    return [
      ...(before ? [] : [literal("in ")]),
      ...parts,
      literal(` ${unit}${Math.abs(value) === 1 ? "" : "s"}${before ? " ago" : ""}`),
    ];
  };
  return {
    format: (value: number, unit: Intl.RelativeTimeFormatUnit) =>
      joinParts(formatToParts(value, unit)),
    formatToParts,
    resolvedOptions: () => ({ locale: english, numeric, style, numberingSystem: "latn" }),
  };
}

function createListFormat(options: Intl.ListFormatOptions = {}) {
  const { style = "long", type = "conjunction" } = options;
  const formatToParts = (
    items: Iterable<string> = [],
  ): ReturnType<Intl.ListFormat["formatToParts"]> => {
    const elements = [...items];
    const connector = type === "disjunction" ? "or" : style === "short" ? "&" : "and";
    const compound = type === "disjunction" || (type === "conjunction" && style !== "narrow");
    const separator = type === "unit" && style === "narrow" ? " " : ", ";
    const parts: ReturnType<Intl.ListFormat["formatToParts"]> = [];
    elements.forEach((value, index) => {
      if (typeof value !== "string") throw new TypeError("List items must be strings");
      if (index) {
        const join =
          compound && index === elements.length - 1
            ? `${elements.length > 2 ? ", " : " "}${connector} `
            : separator;
        parts.push({ type: "literal", value: join });
      }
      parts.push({ type: "element", value });
    });
    return parts;
  };
  return {
    format: (items?: Iterable<string>) => joinParts(formatToParts(items)),
    formatToParts,
    resolvedOptions: () => ({ locale: english, style, type }),
  };
}

export function needsPortableIntl(namespace: unknown): boolean {
  if (!namespace) return true;
  const current = Object(namespace) as Record<string, unknown>;
  return names.some((name) => typeof current[name] !== "function");
}

export function createPortableIntl(localZone: string | null | undefined, existing?: object) {
  const fallbacks = {
    DateTimeFormat: formatter((options?: Intl.DateTimeFormatOptions) =>
      createDateTimeFormat(localZone, options),
    ),
    NumberFormat: formatter(createNumberFormat),
    PluralRules: formatter(createPluralRules),
    Collator: formatter(createCollator),
    RelativeTimeFormat: formatter(createRelativeTimeFormat),
    ListFormat: formatter(createListFormat),
  };
  return new Proxy(existing ?? (Object.create(null) as object), {
    get(target, key, receiver) {
      // Leave ownership probes through `in` and descriptors on the real namespace.
      // A polyfill can fill its missing properties without replacing working Intl APIs.
      const supplied = Reflect.get(target, key, receiver);
      if (supplied !== undefined || !Object.hasOwn(fallbacks, key)) return supplied;
      const own = Reflect.getOwnPropertyDescriptor(target, key);
      if (own && !own.configurable && ("value" in own ? !own.writable : !own.get)) return supplied;
      return fallbacks[key as keyof typeof fallbacks];
    },
  });
}
