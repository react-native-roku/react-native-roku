import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function hasSpatialLab(root) {
  const config = resolve(root, "roku.config.json");
  if (!existsSync(config)) return false;
  try {
    return JSON.parse(readFileSync(config, "utf8"))?.labFocus === "spatial-navigation";
  } catch {
    // readRokuConfig owns configuration diagnostics.
    return false;
  }
}

/** Keep every upstream export and the exact entry the app's bundler resolved,
 * including TypeScript path aliases pointing to a workspace source checkout. */
export function spatialLabEntry(root, upstream) {
  const dir = resolve(root, ".roku/generated/lab");
  mkdirSync(dir, { recursive: true });
  const wrapper = fileURLToPath(
    new URL("../src/react-native/root/withLabSpatialFocus.ts", import.meta.url),
  );
  const target = resolve(
    dir,
    "spatial-" + createHash("sha256").update(upstream).digest("hex").slice(0, 16) + ".mjs",
  );
  const source = [
    "export * from " + JSON.stringify(upstream) + ";",
    "import {SpatialNavigationFocusableView as Upstream} from " + JSON.stringify(upstream) + ";",
    "import {withLabSpatialFocus} from " + JSON.stringify(wrapper) + ";",
    "export const SpatialNavigationFocusableView = withLabSpatialFocus(Upstream);",
    "",
  ].join("\n");
  if (!existsSync(target) || readFileSync(target, "utf8") !== source) writeFileSync(target, source);
  return target;
}
