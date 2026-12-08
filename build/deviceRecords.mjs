import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * A module device record says which adapter modules passed their checks on a
 * device with a released archive. scripts/write-device-record.mjs writes it
 * from the release's device evidence and journey runs on builds of that
 * archive; the registry's modules then point at it instead of "pending".
 */
export const deviceRecordSchema = "react-native-roku-module-device-record/v1";
export const deviceRecordDirectory = "compatibility/device-records";

/** The registry modules that one check of a device journey covers. */
export function coveredModules(journey, check) {
  const covered = journey?.checks?.[check];
  return covered === undefined ? [] : [covered].flat();
}

/** Reads a committed record, or returns undefined when it is missing or not JSON. */
export function readDeviceRecord(root, path) {
  try {
    return JSON.parse(readFileSync(resolve(root, path), "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * What is wrong with a module's `device` entry: it is "pending", or
 * {"release", "record"} naming a committed record of that release in which
 * every check covering the module passed. Returns an empty list when it is
 * valid.
 */
export function deviceRecordProblems(root, registry, name) {
  const device = registry.modules[name]?.device;
  if (device === "pending") return [];
  if (
    !device ||
    typeof device !== "object" ||
    typeof device.release !== "string" ||
    typeof device.record !== "string" ||
    Object.keys(device).length !== 2
  )
    return [`${name}: "device" must be "pending" or {"release": VERSION, "record": PATH}`];
  if (!device.record.startsWith(deviceRecordDirectory + "/") || device.record.includes(".."))
    return [`${name}: the device record must be in ${deviceRecordDirectory}/`];
  const record = readDeviceRecord(root, device.record);
  if (!record) return [`${name}: cannot read ${device.record}`];
  const problems = [];
  if (record.schema !== deviceRecordSchema)
    problems.push(`${device.record} is not a module device record`);
  if (record.version !== device.release)
    problems.push(`${device.record} records ${record.version}, not ${device.release}`);
  if (
    !/^[a-f0-9]{40}$/.test(record.sourceCommit ?? "") ||
    !/^[a-f0-9]{64}$/.test(record.artifactSha256 ?? "")
  )
    problems.push(`${device.record} does not name the release commit and archive`);
  if (record.failed?.[name]) problems.push(`${device.record} records ${name} failing`);
  const entries = record.modules?.[name];
  if (!Array.isArray(entries) || !entries.length)
    return [...problems, `${device.record} does not record ${name} passing`];
  for (const entry of entries) {
    const [id, check] = String(entry).split(":");
    if (!coveredModules(registry.deviceJourneys?.[id], check).includes(name))
      problems.push(`${device.record}: ${entry} does not cover ${name} in the registry`);
    const ran = record.journeys?.find((journey) => journey.id === id);
    if (typeof ran?.checks?.[check] !== "string" || !ran.checks[check].startsWith("PASS"))
      problems.push(`${device.record}: ${entry} did not pass`);
  }
  return problems;
}
