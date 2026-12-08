import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { nativeComponents, packageRoot } from "../index.mjs";
import { generateSdkEntry } from "../project.mjs";

export function generatedChannel(t, options = {}) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-generated-channel-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = generateSdkEntry({ directory: root, name: "Consumer", ...options });
  const files = new Map([
    ["source/Main.brs", result.mainSource],
    [
      `components/${result.scene}.xml`,
      readFileSync(resolve(root, `native/${result.scene}.xml`), "utf8"),
    ],
    [
      `components/${result.scene}.brs`,
      readFileSync(resolve(root, `native/${result.scene}.brs`), "utf8"),
    ],
  ]);
  for (const name of Object.values(nativeComponents))
    for (const extension of ["xml", "brs"])
      files.set(
        `components/${name}.${extension}`,
        readFileSync(resolve(packageRoot, "native/components", `${name}.${extension}`), "utf8"),
      );
  return files;
}
