// Opt-in English locale data. Dependency order is part of the FormatJS contract.
import "@formatjs/intl-getcanonicallocales/polyfill.js";
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { shouldPolyfill as shouldPolyfillCollator } from "@formatjs/intl-collator/should-polyfill.js";
import { RokuHostError } from "../scene/sceneGraph.types";
import { addTimeZoneDataLazily } from "./intlTimeZoneData";

function acceptsLocaleData(formatter: object | undefined): boolean {
  const constructor = formatter as { readonly __addLocaleData?: unknown } | undefined;
  return typeof constructor?.__addLocaleData === "function";
}

// Reuse an app's FormatJS constructor so registering English keeps its existing locales.
if (!acceptsLocaleData(Intl.NumberFormat)) require("./vendor/intlEnglish/numberFormat.js");
require("./vendor/intlEnglish/numberFormatEnglish.js");
if (!acceptsLocaleData(Intl.DateTimeFormat)) require("./vendor/intlEnglish/dateTimeFormat.js");

// Upstream date locale modules decode data before checking native support.
if (acceptsLocaleData(Intl.DateTimeFormat)) {
  require("./vendor/intlEnglish/dateTimeFormatEnglish.js");
  addTimeZoneDataLazily(() => require("./vendor/intlEnglish/goldenTimeZones.js"));
}
if (shouldPolyfillCollator()) {
  // Keep the complete pinned collation data off the boot path until a caller
  // actually reads the constructor. Preserve a native or caller-provided value.
  const intl = Intl;
  let fallback: (typeof import("@formatjs/intl-collator"))["Collator"] | undefined;
  const setCollator = (value: unknown) => {
    Object.defineProperty(intl, "Collator", { configurable: true, writable: true, value });
  };
  Object.defineProperty(intl, "Collator", {
    configurable: true,
    get() {
      fallback ??= (require("@formatjs/intl-collator") as typeof import("@formatjs/intl-collator"))
        .Collator;
      if (Object.getOwnPropertyDescriptor(intl, "Collator")?.configurable) setCollator(fallback);
      return fallback;
    },
    set: setCollator,
  });
}

// Roku names that are not IANA identifiers; standard aliases pass through the
// formatter's own validation. Never infer a zone from a model or current offset.
const timeZones: Readonly<Record<string, string>> = Object.freeze({
  "US/Puerto Rico-Virgin Islands": "America/Puerto_Rico",
  "US/Guam": "Pacific/Guam",
  "US/Samoa": "Pacific/Pago_Pago",
});

/** Call before application formatting. Native Intl keeps its own system zone;
 * the polyfill requires an explicit observed device zone or fixture zone. */
export function configureIntlTimeZone(timeZone?: string): {
  source: "native" | "polyfill";
  timeZone: string;
} {
  const formatter = Intl.DateTimeFormat as typeof Intl.DateTimeFormat & {
    __setDefaultTimeZone?: (zone: string) => void;
    getDefaultTimeZone?: () => string;
  };
  if (typeof formatter.__setDefaultTimeZone !== "function")
    return { source: "native", timeZone: new formatter().resolvedOptions().timeZone };
  if (!timeZone?.trim())
    throw new RokuHostError(
      "C23_TIME_ZONE",
      "Intl requires an observed device time zone before application startup",
    );
  const zone = timeZones[timeZone.trim()] ?? timeZone.trim();
  // FormatJS validates and canonicalizes the zone (aliases included) before it
  // changes the process default, so a rejected observation cannot corrupt
  // existing formatting. Constructing a formatter here would also parse every
  // English date pattern (2.5 s on a Roku Ultra) before the application starts.
  formatter.__setDefaultTimeZone(zone);
  const canonical =
    typeof formatter.getDefaultTimeZone === "function"
      ? formatter.getDefaultTimeZone()
      : new formatter().resolvedOptions().timeZone;
  return { source: "polyfill", timeZone: canonical };
}

/** Configure the Intl zone from a system's observed time zone and follow its changes.
 * Returns a callback that stops following; call it when the application is disposed. */
export function bindIntlTimeZone(system?: {
  getSnapshot(): { readonly timeZone?: string | null };
  subscribe(listener: (event: { readonly type: string }) => void): () => void;
}): () => void {
  const apply = () => {
    configureIntlTimeZone(system?.getSnapshot().timeZone ?? undefined);
  };
  apply();
  return (
    system?.subscribe((event) => {
      if (event.type === "timeZone") apply();
    }) ?? (() => {})
  );
}
