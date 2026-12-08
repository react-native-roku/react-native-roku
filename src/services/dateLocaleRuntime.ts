import { warnOnce } from "../host/degrade";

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

function formatOptions(kind: Kind, options?: Intl.DateTimeFormatOptions) {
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
    return typeof value === "string" && value !== "dateFormat not implemented";
  } catch {
    return false;
  }
}

const observers = new Set<() => string | null | undefined>();
let restore: (() => void) | undefined;
let english: typeof import("./intlEnglishFormat") | undefined;
let configuredZone: string | undefined;

function prepareFormatter() {
  if (typeof globalThis.Intl?.DateTimeFormat !== "function") {
    // FormatJS also installs Date wrappers. Keep the host's leased methods so
    // the VM's original descriptors can still be restored when the host retires.
    const previous = methodNames.map((name) =>
      Object.getOwnPropertyDescriptor(Date.prototype, name),
    );
    try {
      english = require("./intlEnglishFormat") as typeof import("./intlEnglishFormat");
      english.installEnglishDateAndNumberFormats();
    } finally {
      methodNames.forEach((name, index) => {
        const descriptor = previous[index];
        if (descriptor) Object.defineProperty(Date.prototype, name, descriptor);
        else Reflect.deleteProperty(Date.prototype, name);
      });
    }
  }
  if (english) {
    let zone: string | null | undefined;
    for (const observe of observers) zone = observe();
    if (zone && zone !== configuredZone) {
      configuredZone = zone;
      try {
        english.configureIntlTimeZone(zone);
      } catch {
        warnOnce(
          "date-locale-zone",
          "C23_TIME_ZONE",
          "The Roku time zone is unavailable for locale date formatting.",
        );
      }
    }
  }
  return Intl.DateTimeFormat;
}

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
        const settings = formatOptions(methods[method], options);
        const Formatter = prepareFormatter();
        return new Formatter(locales, settings).format(value);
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
