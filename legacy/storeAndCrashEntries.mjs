import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { preferredEntryFile } from "../build/packageResolution.mjs";

const overrides = {
  "react-native-iap": [
    "rokuIap",
    "initConnection, endConnection, fetchProducts, getAvailablePurchases, getActiveSubscriptions, hasActiveSubscriptions, restorePurchases, requestPurchase, finishTransaction, purchaseUpdatedListener, purchaseErrorListener, useIAP",
  ],
  "@sentry/react-native": ["sentryCrash", "nativeCrash"],
  "@datadog/mobile-react-native": ["datadogProvider", "DatadogProvider"],
};

/** Keep the app's actual package and its other JS exports. These public methods need Roku mechanics. */
export function storeAndCrashEntry(name, importer, root) {
  if (!Object.hasOwn(overrides, name)) return undefined;
  const from = importer || resolve(root, "package.json");
  const pkg = preferredEntryFile(name, dirname(from)) ?? createRequire(from).resolve(name);
  const [source, methods] = overrides[name];
  const runtime = fileURLToPath(new URL("../src/services/" + source + ".ts", import.meta.url));
  const code =
    "export * from " +
    JSON.stringify(pkg) +
    ";\n" +
    "export { " +
    methods +
    " } from " +
    JSON.stringify(runtime) +
    ";\n";
  const digest = createHash("sha256").update(code).digest("hex").slice(0, 16);
  const target = resolve(root, ".roku/package-entries", source + "-" + digest + ".mjs");
  if (!existsSync(target) || readFileSync(target, "utf8") !== code) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, code);
  }
  return target;
}
