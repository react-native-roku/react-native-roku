import { formatEnglishDate } from "./dateEnglish";
import { dateLocaleOptions } from "./dateLocaleRuntime";

const utcAliases = new Set(["utc", "gmt", "etc/utc", "etc/gmt"]);

/** A compact fallback for applications that format dates before their first render. */
export function createPortableIntl(localZone: string | null | undefined) {
  function DateTimeFormat(locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
    const settings = dateLocaleOptions("date", options);
    const requestedZone = settings.timeZone;
    const zone =
      requestedZone !== undefined && utcAliases.has(String(requestedZone).toLowerCase())
        ? "UTC"
        : (localZone ?? undefined);
    const at = (timestamp: number) =>
      formatEnglishDate(new Date(timestamp), locales, settings, localZone);
    // Validate the caller's options on construction, before it stores the bound formatter.
    at(0);
    return {
      format(value: number | Date = Date.now()) {
        const timestamp = +value;
        if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8.64e15)
          throw new RangeError("Invalid time value");
        return at(timestamp);
      },
      resolvedOptions() {
        return { locale: "en-US", calendar: "gregory", numberingSystem: "latn", timeZone: zone };
      },
    };
  }
  return { DateTimeFormat };
}
