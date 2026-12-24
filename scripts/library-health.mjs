#!/usr/bin/env node
// Report observed operations. A native declaration alone says nothing about behavior.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value) => typeof value === "string" && value.trim() !== "";

function observation(result, path) {
  if (!record(result) || !["tv", "host", "unsupported"].includes(result.status))
    throw Error(path + ": expected tv, host or unsupported");
  const { status, devices, reason } = result;
  if (result.cost !== undefined && !text(result.cost))
    throw Error(path + ": expected measured cost");
  if (status === "tv") {
    if (
      !Array.isArray(devices) ||
      !devices.length ||
      !devices.every((device) => text(device?.model) && text(device.os))
    )
      throw Error(path + ": tv requires a Roku model and OS for every device");
    return { status, devices };
  }
  if (status === "unsupported") {
    if (!text(reason)) throw Error(path + ": unsupported requires the documented error");
    return { status, reason };
  }
  return { status };
}

/** Read one package or a folder containing unpacked packages. Never execute their code. */
export async function libraryHealth(packagesRoot) {
  if (!existsSync(packagesRoot)) return [];
  const directories = existsSync(resolve(packagesRoot, "roku-support.json"))
    ? [packagesRoot]
    : readdirSync(packagesRoot)
        .sort()
        .map((name) => resolve(packagesRoot, name));
  const rows = [];
  for (const directory of directories) {
    const file = resolve(directory, "roku-support.json");
    if (!existsSync(file)) continue;
    const manifest = read(resolve(directory, "package.json"));
    const field = manifest["react-native-roku"];
    const libraries = field?.libraries
      ? Object.keys(field.libraries)
      : field
        ? [field.for ?? manifest.name]
        : [];
    const inventoryFile = resolve(directory, "roku-inventory.json");
    const inventory = existsSync(inventoryFile) ? read(inventoryFile) : undefined;
    const support = read(file);
    if (!record(support)) throw Error(file + ": expected a map of libraries");
    for (const library of Object.keys(support).sort()) {
      if (!libraries.includes(library)) throw Error(file + ": undeclared library " + library);
      const spec = field.libraries?.[library] ?? field;
      const details = inventory?.[library];
      const files = Object.keys(spec.files ?? {});
      const platform = details?.platformFiles ?? {};
      if (
        !record(platform) ||
        Object.entries(platform).some(
          ([key, path]) =>
            !files.includes(key) || !text(path) || !/\.roku\.[cm]?[jt]sx?$/.test(path),
        )
      )
        throw Error(inventoryFile + ": invalid platform file for " + library);
      const kind =
        spec.entry || spec.subpaths || files.some((key) => !Object.hasOwn(platform, key))
          ? "replacement"
          : files.length
            ? "platform file"
            : "binding";
      if (
        inventory !== undefined &&
        (!record(details) ||
          details.class !== kind ||
          !Number.isInteger(details.lines) ||
          details.lines < 1 ||
          !text(details.tested) ||
          !Array.isArray(details.privateImports) ||
          !details.privateImports.every(text))
      )
        throw Error(inventoryFile + ": invalid " + kind + " inventory for " + library);
      const operations = support[library];
      if (!record(operations) || !Object.keys(operations).length)
        throw Error(file + ": expected operations for " + library);
      for (const operation of Object.keys(operations).sort()) {
        if (!text(operation)) throw Error(file + ": missing operation name");
        rows.push({
          library,
          operation,
          class: kind,
          lines: details?.lines,
          tested: details?.tested ?? (library === manifest.name ? manifest.version : undefined),
          privateImports: details?.privateImports,
          ...observation(operations[operation], file + ": " + library + " " + operation),
          cost: operations[operation].cost,
          range:
            library === manifest.name ? manifest.version : manifest.peerDependencies?.[library],
          provider: manifest.name,
          version: manifest.version,
        });
      }
    }
  }
  return rows;
}

export function formatHealth(rows) {
  const cell = (s) => s.replaceAll("|", "&#124;").replace(/[\r\n]+/g, " ");
  const lines = [
    "| Library | Class | Lines | Tested | Version range | Operation | Support | Device or error | Measured cost | Private imports |",
    "| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const row of rows) {
    const detail =
      row.devices?.map(({ model, os }) => model + " (Roku OS " + os + ")").join(", ") ??
      row.reason ??
      "";
    lines.push(
      "| " +
        [
          row.library,
          row.class,
          String(row.lines ?? "—"),
          row.tested ?? "—",
          row.range ?? "",
          row.operation,
          row.status,
          detail,
          row.cost ?? "—",
          row.privateImports?.join(", ") || "—",
        ]
          .map(cell)
          .join(" | ") +
        " |",
    );
  }
  return lines.join("\n") + "\n";
}

if (import.meta.main) {
  const directory = process.argv
    .find((arg) => arg.startsWith("--packages="))
    ?.slice("--packages=".length);
  const root = directory
    ? resolve(directory)
    : resolve(dirname(fileURLToPath(import.meta.url)), "..", "packages");
  const rows = await libraryHealth(root);
  process.stdout.write(
    process.argv.includes("--json") ? JSON.stringify(rows, null, 2) + "\n" : formatHealth(rows),
  );
}
