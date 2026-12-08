import { warnOnce } from "../host/degrade";

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const numberWidths = ["numeric", "2-digit"] as const;
const textWidths = ["short", "long", "narrow"] as const;
const monthWidths = [...numberWidths, ...textWidths] as const;
const styles = ["full", "long", "medium", "short"] as const;
const hourCycles = ["h11", "h12", "h23", "h24"] as const;
const zoneNames = [
  "short",
  "long",
  "shortOffset",
  "longOffset",
  "shortGeneric",
  "longGeneric",
] as const;

function option<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "symbol") throw new TypeError("Expected a date option string");
  const name = String(value) as T;
  if (!allowed.includes(name)) throw new RangeError("Invalid date option: " + name);
  return name;
}

// Validate ordinary language tags without requiring Intl to be installed.
function englishLocale(locales: Intl.LocalesArgument) {
  if (locales === null) throw new TypeError("Date locales must not be null");
  const list = typeof locales === "string" ? [locales] : Object(locales);
  let english = locales === undefined || !list.length;
  let regionalEnglish = false;
  let cycle: (typeof hourCycles)[number] | undefined;
  for (let index = 0; index < list.length; index++) {
    if (!(index in list)) continue;
    const locale: unknown = list[index];
    if (typeof locale !== "string" && (typeof locale !== "object" || locale === null))
      throw new TypeError("Expected a date locale string");
    const tag = String(locale).toLowerCase();
    const languageTag =
      /^(?:[a-z]{2,3}|[a-z]{5,8})(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?(?:-(?:[a-z0-9]{5,8}|\d[a-z0-9]{3}))*(?:-[0-9a-wy-z](?:-[a-z0-9]{2,8})+)*(?:-x(?:-[a-z0-9]{1,8})+)?$/;
    if (!languageTag.test(tag)) throw new RangeError("Invalid date locale: " + tag);
    if (!english && /^en(?:-|$)/.test(tag)) {
      english = true;
      const region = /^en(?:-[a-z]{4})?-([a-z]{2}|\d{3})(?:-|$)/.exec(tag)?.[1];
      regionalEnglish = region !== undefined && region !== "us";
      const match = /-u-(?:[a-z0-9]{2,8}-)*hc-(h11|h12|h23|h24)(?:-|$)/.exec(tag);
      cycle = match?.[1] as typeof cycle;
    }
  }
  return { english, regionalEnglish, cycle };
}

function digits(value: number, two = false): string {
  return two && value < 10 ? "0" + value : String(value);
}

function nameWidth(name: string, width: (typeof textWidths)[number]): string {
  if (width === "long") return name;
  return name.slice(0, width === "short" ? 3 : 1);
}

type MarkDatePart = (type: Intl.DateTimeFormatPartTypes, value: string) => string;
const plainPart: MarkDatePart = (_type, value) => value;

function dateFields(
  date: Date,
  utc: boolean,
  options: Pick<Intl.DateTimeFormatOptions, "weekday" | "year" | "month" | "day">,
  part: MarkDatePart,
): string {
  const { weekday, year, month, day } = options;
  const monthIndex = utc ? date.getUTCMonth() : date.getMonth();
  const yearValue = utc ? date.getUTCFullYear() : date.getFullYear();
  const calendarYear = yearValue > 0 ? yearValue : 1 - yearValue;
  const w = weekday
    ? part("weekday", nameWidth(weekdays[utc ? date.getUTCDay() : date.getDay()], weekday))
    : "";
  const y = year
    ? part(
        "year",
        digits(year === "2-digit" ? calendarYear % 100 : calendarYear, year === "2-digit"),
      )
    : "";
  const d = day
    ? part("day", digits(utc ? date.getUTCDate() : date.getDate(), day === "2-digit"))
    : "";
  if (!month) {
    if (w) {
      // The short weekday and two-digit year use the year-first skeleton without a day.
      if (!d && weekday === "short" && year === "2-digit") return w + " " + y;
      if (!d) return y ? y + " " + w : w;
      return d + " " + w + (y ? " " + y : "");
    }
    if (y && d)
      return year === "2-digit" && day === "numeric" ? d + " " + y : y + " (day: " + d + ")";
    return y || d;
  }
  const numeric = month === "numeric" || month === "2-digit";
  const m = part(
    "month",
    numeric ? digits(monthIndex + 1, month === "2-digit") : nameWidth(months[monthIndex], month),
  );
  if (!d) {
    if (y) return m + (numeric ? "/" : " ") + y + (w ? " " + w : "");
    if (!w) return m;
    if (
      (weekday === "short" && month !== "numeric" && month !== "short") ||
      (weekday === "long" && month === "narrow")
    )
      return w + " (month: " + m + ")";
    return m + " " + w;
  }
  const datePart = numeric ? m + "/" + d + (y ? "/" + y : "") : m + " " + d + (y ? ", " + y : "");
  return w ? w + ", " + datePart : datePart;
}

function timeFields(
  date: Date,
  utc: boolean,
  options: Pick<Intl.DateTimeFormatOptions, "hour" | "minute" | "second">,
  cycle: (typeof hourCycles)[number],
  fraction: number,
  part: MarkDatePart,
): string {
  const { hour, minute, second } = options;
  const hours = utc ? date.getUTCHours() : date.getHours();
  const minutes = utc ? date.getUTCMinutes() : date.getMinutes();
  const seconds = utc ? date.getUTCSeconds() : date.getSeconds();
  const fractional = fraction
    ? part("fractionalSecond", ("00" + date.getUTCMilliseconds()).slice(-3).slice(0, fraction))
    : "";
  if (!hour) {
    if (minute && !second) return part("minute", String(minutes));
    if (second)
      return (
        (minute
          ? part("minute", digits(minutes, true)) + ":" + part("second", digits(seconds, true))
          : part("second", String(seconds))) + (fractional ? "." + fractional : "")
      );
    return fractional;
  }
  const twelve = cycle === "h11" || cycle === "h12";
  let hourValue = twelve ? hours % 12 : hours;
  if (hourValue === 0 && (cycle === "h12" || cycle === "h24")) hourValue = twelve ? 12 : 24;
  let result = part("hour", digits(hourValue, !twelve || hour === "2-digit"));
  if (minute) {
    result += ":" + part("minute", digits(minutes, true));
    if (second)
      result += ":" + part("second", digits(seconds, true)) + (fractional ? "." + fractional : "");
  }
  if (twelve) result += " " + part("dayPeriod", hours < 12 ? "AM" : "PM");
  if (second && !minute) {
    if (cycle === "h24" || (cycle === "h23" && hour === "2-digit" && second === "numeric"))
      return part("second", String(seconds)) + " (hour: " + result + ")";
    result += " (second: " + part("second", String(seconds)) + ")";
  }
  return result;
}

function zoneLabel(date: Date, utc: boolean, name: (typeof zoneNames)[number]): string {
  const offset = utc ? 0 : -date.getTimezoneOffset();
  const longOffset = name === "longOffset";
  if (!offset) {
    if (name === "short") return "UTC";
    if (name === "long") return "Coordinated Universal Time";
    return "GMT";
  }
  const value = Math.abs(offset);
  const minutes = value % 60;
  return (
    "GMT" +
    (offset < 0 ? "-" : "+") +
    digits(Math.floor(value / 60), longOffset) +
    (minutes || longOffset ? ":" + digits(minutes, true) : "")
  );
}

function warnDateFallback() {
  warnOnce(
    "date-locale",
    "C23_TIME_ZONE",
    'Roku Date formatting uses US English; unsupported languages and zones use the device time zone. Import "react-native-roku/intl/en" for English Intl with time-zone data.',
  );
}

export function formatEnglishDate(
  date: Date,
  locales: Intl.LocalesArgument,
  options: Intl.DateTimeFormatOptions,
  localZone: string | null | undefined,
  markPart = plainPart,
  warnFallback = warnDateFallback,
): string {
  const { english, regionalEnglish, cycle: localeCycle } = englishLocale(locales);
  const weekday = option(options.weekday, textWidths);
  const year = option(options.year, numberWidths);
  const month = option(options.month, monthWidths);
  const day = option(options.day, numberWidths);
  const hour = option(options.hour, numberWidths);
  const minute = option(options.minute, numberWidths);
  const second = option(options.second, numberWidths);
  const dateStyle = option(options.dateStyle, styles);
  const timeStyle = option(options.timeStyle, styles);
  const era = option(options.era, textWidths);
  const dayPeriod = option(options.dayPeriod, textWidths);
  const zoneName = option(options.timeZoneName, zoneNames);
  option(options.localeMatcher, ["lookup", "best fit"]);
  option(options.formatMatcher, ["basic", "best fit"]);
  const cycleOption = option(options.hourCycle, hourCycles);
  let cycle =
    options.hour12 === undefined
      ? (cycleOption ?? localeCycle ?? "h12")
      : options.hour12
        ? "h12"
        : "h23";
  // The implicit Date-method clock selects the locale's default cycle for
  // the requested 12- or 24-hour family.
  if (Object.prototype.hasOwnProperty.call(options, "hour"))
    cycle = cycle === "h11" ? "h12" : cycle === "h24" ? "h23" : cycle;
  let fraction = 0;
  if (options.fractionalSecondDigits !== undefined) {
    fraction = Math.floor(+options.fractionalSecondDigits);
    if (!(fraction >= 1 && fraction <= 3)) throw new RangeError("Invalid fractionalSecondDigits");
  }
  if (
    (dateStyle || timeStyle) &&
    (weekday ||
      year ||
      month ||
      day ||
      hour ||
      minute ||
      second ||
      era ||
      dayPeriod ||
      zoneName ||
      fraction)
  )
    throw new TypeError("Date formatting styles cannot be mixed with fields");

  const requestedZone: unknown = options.timeZone;
  if (typeof requestedZone === "symbol") throw new TypeError("Expected a time zone string");
  const zone = requestedZone === undefined ? undefined : String(requestedZone).toLowerCase();
  const utc = zone === "utc" || zone === "gmt" || zone === "etc/utc" || zone === "etc/gmt";
  const otherZone = zone !== undefined && !utc && zone !== localZone?.toLowerCase();
  if (
    otherZone &&
    !/^(?:[a-z][a-z0-9_+-]*(?:\/[a-z0-9_+-]+)*|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)$/.test(zone)
  )
    throw new RangeError("Invalid time zone: " + zone);
  if (
    !english ||
    regionalEnglish ||
    otherZone ||
    era ||
    dayPeriod ||
    options.calendar !== undefined ||
    options.numberingSystem !== undefined
  ) {
    warnFallback();
  }

  const useUtc = english && utc;
  const dateText = dateFields(
    date,
    useUtc,
    dateStyle
      ? {
          weekday: dateStyle === "full" ? "long" : undefined,
          year: dateStyle === "short" ? "2-digit" : "numeric",
          month: dateStyle === "short" ? "numeric" : dateStyle === "medium" ? "short" : "long",
          day: "numeric",
        }
      : { weekday, year, month, day },
    markPart,
  );
  let timeText = timeFields(
    date,
    useUtc,
    timeStyle
      ? {
          hour: "numeric",
          minute: "2-digit",
          second: timeStyle === "short" ? undefined : "2-digit",
        }
      : { hour, minute, second },
    cycle,
    fraction,
    markPart,
  );
  const suffix =
    zoneName ?? (timeStyle === "full" ? "long" : timeStyle === "long" ? "short" : undefined);
  if (suffix)
    timeText += (timeText ? " " : "") + markPart("timeZoneName", zoneLabel(date, useUtc, suffix));
  if (!dateText || !timeText) return dateText || timeText;
  const weekdayAndClock =
    weekday &&
    !year &&
    !month &&
    !day &&
    hour &&
    !dateStyle &&
    !timeStyle &&
    (minute || (!second && (cycle === "h11" || cycle === "h12")));
  const connector =
    dateStyle === "long" || dateStyle === "full" || month === "long"
      ? " at "
      : weekdayAndClock
        ? " "
        : ", ";
  return dateText + connector + timeText;
}
