// Opt-in English locale data, including collation.
import { shouldPolyfill as shouldPolyfillCollator } from "@formatjs/intl-collator/should-polyfill.js";
import { installEnglishDateAndNumberFormats } from "./intlEnglishFormat";

export { bindIntlTimeZone, configureIntlTimeZone } from "./intlEnglishFormat";

installEnglishDateAndNumberFormats();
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
