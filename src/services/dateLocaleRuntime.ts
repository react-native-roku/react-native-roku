import { formatEnglishDate } from "./dateEnglish";

const methods = {
  toLocaleDateString: "date",
  toLocaleTimeString: "time",
  toLocaleString: "both",
} as const;
type Method = keyof typeof methods;
type Kind = (typeof methods)[Method];
const methodNames = Object.keys(methods) as Method[];
const dateFields = ["weekday", "year", "month", "day"] as const;
const timeFields = ["dayPeriod", "hour", "minute", "second", "fractionalSecondDigits"] as const;

export function dateLocaleOptions(kind: Kind, options?: Intl.DateTimeFormatOptions) {
  if (options === null) throw new TypeError("Date formatting options must not be null");
  const result = Object.create(
    options === undefined ? null : Object(options),
  ) as Intl.DateTimeFormatOptions;
  if (
    (kind === "date" && result.timeStyle !== undefined) ||
    (kind === "time" && result.dateStyle !== undefined)
  )
    throw new TypeError("Date formatting style is incompatible with the Date method");
  if (
    result.dateStyle !== undefined ||
    result.timeStyle !== undefined ||
    (kind !== "time" && dateFields.some((field) => result[field] !== undefined)) ||
    (kind !== "date" && timeFields.some((field) => result[field] !== undefined))
  )
    return result;
  const defaults = [
    ...(kind === "time" ? [] : ["year", "month", "day"]),
    ...(kind === "date" ? [] : ["hour", "minute", "second"]),
  ];
  for (const field of defaults)
    Object.defineProperty(result, field, { value: "numeric", configurable: true });
  return result;
}

function hasDateMethod(method: Method): boolean {
  try {
    const value = new Date(0)[method]("en-US");
    // Roku firmware can include a trailing NUL in the Unicode stub's result.
    return typeof value === "string" && !/^dateFormat not implemented\0*$/.test(value);
  } catch {
    return false;
  }
}

const observers = new Set<() => string | null | undefined>();
let restore: (() => void) | undefined;
/** Keep working VM methods. Fill Roku's locale Date stubs when an app uses them. */
export function installRokuDateFormatting(observeZone: () => string | null | undefined) {
  if (!restore) {
    const patches: (() => void)[] = [];
    for (const method of methodNames) {
      if (hasDateMethod(method)) continue;
      const previous = Object.getOwnPropertyDescriptor(Date.prototype, method);
      const format = function (
        this: Date,
        locales?: Intl.LocalesArgument,
        options?: Intl.DateTimeFormatOptions,
      ) {
        const value = Date.prototype.getTime.call(this);
        if (!Number.isFinite(value)) return "Invalid Date";
        const settings = dateLocaleOptions(methods[method], options);
        const Formatter = globalThis.Intl?.DateTimeFormat;
        if (typeof Formatter === "function") return new Formatter(locales, settings).format(value);
        let zone: string | null | undefined;
        for (const observe of observers) zone = observe();
        return formatEnglishDate(new Date(value), locales, settings, zone);
      };
      Object.defineProperty(Date.prototype, method, {
        value: format,
        configurable: true,
        writable: true,
      });
      patches.push(() => {
        if (Date.prototype[method] !== format) return;
        if (previous) Object.defineProperty(Date.prototype, method, previous);
        else Reflect.deleteProperty(Date.prototype, method);
      });
    }
    if (!patches.length) return undefined;
    restore = () => patches.forEach((retire) => retire());
  }
  const observer = () => observeZone();
  observers.add(observer);
  return () => {
    if (!observers.delete(observer) || observers.size) return;
    restore?.();
    restore = undefined;
  };
}
