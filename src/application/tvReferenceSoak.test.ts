/// <reference path="../../examples/tv-reference/src/assets.d.ts" />
import { expect, it } from "vitest";
import { countTemporaryFiles } from "../../examples/tv-reference/soak/temporaryFiles";
import { rows } from "../../examples/tv-reference/src/data";
import { soakRows, soakSeed } from "../../examples/tv-reference/soak/data";

it("generates fresh catalog text on every cycle while preserving the default fixture shape", () => {
  const first = soakRows(1);
  const next = soakRows(2);
  expect(first).toEqual(soakRows(1, soakSeed));
  expect(first).not.toEqual(soakRows(1, soakSeed + 1));
  expect(first.map((row) => row.length)).toEqual(rows.map((row) => row.length));
  expect(next.flat().map(({ id, art, backdrop }) => ({ id, art, backdrop }))).toEqual(
    rows.flat().map(({ id, art, backdrop }) => ({ id, art, backdrop })),
  );
  const all = [...first.flat(), ...next.flat()];
  expect(new Set(all.map(({ title }) => title)).size).toBe(all.length);
  expect(new Set(all.map(({ synopsis }) => synopsis)).size).toBe(all.length);
});

it("counts files and bytes recursively, excluding directories and files evicted during the sample", async () => {
  const directories = new Map([
    ["tmp:/", ["name space", "font.png", "already gone"]],
    ["tmp:/name%20space/", ["raster.png", "empty"]],
  ]);
  const files = new Map<string, { exists: boolean; isDirectory?: boolean; size?: number }>([
    ["tmp:/name%20space", { exists: true, isDirectory: true }],
    ["tmp:/font.png", { exists: true, size: 200 }],
    ["tmp:/name%20space/raster.png", { exists: true, size: 201 }],
    ["tmp:/name%20space/empty", { exists: true, size: 0 }],
  ]);
  const native = {
    request: async ({ op, uri }: { op: string; uri: string }) =>
      op === "list" ? directories.get(uri)! : (files.get(uri) ?? { exists: false }),
  };
  await expect(countTemporaryFiles(native)).resolves.toEqual({ count: 3, bytes: 401 });
  files.set("tmp:/font.png", { exists: true });
  await expect(countTemporaryFiles(native)).rejects.toThrow("Temporary file size was not reported");
});
