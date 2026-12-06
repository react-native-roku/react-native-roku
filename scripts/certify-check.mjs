// node scripts/certify-check.mjs CHANNEL.zip [--json] [--max-package-mb=4] [--metafile=PATH]
//
// Static pre-certification checks on a built channel ZIP: the manifest, the icon and
// splash images, the package size, and a few strings in the packaged code. It reads
// the ZIP and an optional SDK metafile; it never runs the channel or contacts Roku. Each finding names
// the certification criterion it comes from (docs/roku-certification.md lists them).
//
// The result is a hint, not a verdict. Roku's own Static Analysis and Channel Behavior
// Analysis tests in the Developer Dashboard decide whether an app publishes, and they
// can change monthly. Exit status: 0 when no finding is an error, 1 when one is, 2 for
// a usage problem or a file that is not a ZIP.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

/** Roku's limit on the app package, in megabytes (certification criterion 3.7). */
export const defaultMaxPackageMb = 4;

class CertifyUsageError extends Error {}

/** Reads a ZIP's central directory. Returns entries by name; each has `read()`. */
export function readZip(archive) {
  const bytes = Buffer.from(archive);
  const searchFrom = Math.max(0, bytes.length - 22 - 0xffff);
  let end = -1;
  for (let at = bytes.length - 22; at >= searchFrom; at -= 1)
    if (bytes.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  if (end < 0) throw new CertifyUsageError("Not a ZIP file: no end-of-archive record.");
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff)
    throw new CertifyUsageError("ZIP64 archives are not supported.");
  const entries = new Map();
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50)
      throw new CertifyUsageError("The ZIP central directory is damaged.");
    const method = bytes.readUInt16LE(at + 10);
    const compressedSize = bytes.readUInt32LE(at + 20);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extraLength = bytes.readUInt16LE(at + 30);
    const commentLength = bytes.readUInt16LE(at + 32);
    const localAt = bytes.readUInt32LE(at + 42);
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue;
    entries.set(name, {
      name,
      size,
      compressedSize,
      read() {
        if (bytes.readUInt32LE(localAt) !== 0x04034b50)
          throw new CertifyUsageError(`The ZIP entry ${name} is damaged.`);
        const start =
          localAt + 30 + bytes.readUInt16LE(localAt + 26) + bytes.readUInt16LE(localAt + 28);
        const data = bytes.subarray(start, start + compressedSize);
        if (method === 0) return Buffer.from(data);
        if (method === 8) return inflateRawSync(data);
        throw new CertifyUsageError(`The ZIP entry ${name} uses unsupported method ${method}.`);
      },
    });
  }
  return entries;
}

/** Width and height of a PNG or JPEG, or undefined when the bytes are neither. */
export function imageSize(bytes) {
  if (
    bytes.length >= 24 &&
    bytes.readUInt32BE(0) === 0x89504e47 &&
    bytes.readUInt32BE(12) === 0x49484452
  )
    return { type: "png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return undefined;
      const marker = bytes[at + 1];
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      const length = bytes.readUInt16BE(at + 2);
      const startOfFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (startOfFrame)
        return {
          type: "jpeg",
          height: bytes.readUInt16BE(at + 5),
          width: bytes.readUInt16BE(at + 7),
        };
      at += 2 + length;
    }
  }
  return undefined;
}

/** Parses manifest text into entries. Names are case-sensitive, as on a Roku. */
export function parseManifest(text) {
  const values = new Map();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const at = trimmed.indexOf("=");
    if (at > 0) values.set(trimmed.slice(0, at).trim(), trimmed.slice(at + 1).trim());
  }
  return values;
}

// The sizes are the manifest page's "Specification" column
// (https://developer.roku.com/dev/docs/channel-manifest). Static Analysis reports a
// size mismatch as a warning and a missing mm_icon_focus_hd as an error.
const images = [
  { key: "mm_icon_focus_fhd", width: 540, height: 405, missing: "warn" },
  { key: "mm_icon_focus_hd", width: 290, height: 218, missing: "error" },
  { key: "splash_screen_fhd", width: 1920, height: 1080, missing: "info" },
  { key: "splash_screen_hd", width: 1280, height: 720, missing: "warn" },
  { key: "splash_screen_sd", width: 720, height: 480, missing: "info" },
];

// Packages whose presence in the bundle changes what Roku expects of the app. Names
// come from the bundler's metafile (or a source map), which lists every input path.
const adPackages = [
  "react-native-google-mobile-ads",
  "react-native-admob",
  "@react-native-firebase/admob",
  "react-native-fbads",
  "react-native-applovin-max",
  "react-native-ironsource-mediation",
  "react-native-appodeal",
  "react-native-vungle",
  "react-native-unity-ads",
  "react-native-ima",
  "react-native-pubmatic-openwrap-sdk",
];
const purchasePackages = [
  "react-native-iap",
  "expo-iap",
  "react-native-purchases",
  "@revenuecat/purchases-js",
  "expo-in-app-purchases",
  "react-native-billing",
];
const videoPackages = ["react-native-video", "expo-video", "expo-av"];
const prohibitedBrightScript = [
  [/\bLaunchApp\s*\(/i, "roAppManager.LaunchApp() is prohibited (criteria 2.4, 4.6, 5.3)."],
  [
    /\bShowChannelStoreSpringboard\s*\(/i,
    "roAppManager.ShowChannelStoreSpringboard() is deprecated (criterion 2.4).",
  ],
  [
    /\bUpdateLastKeypressTime\s*\(/i,
    "UpdateLastKeypressTime() is no longer permitted (criteria 2.4, 4.6, 5.3).",
  ],
];

const textFile = /\.(brs|xml|js|json|txt|mjs|cjs)$|(^|\/)manifest$/;

/** Reads a channel ZIP and returns `{ findings, facts }`. Never throws for a bad channel. */
export function certifyChannel(archive, { maxPackageMb = defaultMaxPackageMb, metafile } = {}) {
  const entries = readZip(archive);
  const findings = [];
  const add = (severity, id, requirement, message) =>
    findings.push({ severity, id, requirement, message });
  const text = (name) => entries.get(name)?.read().toString("utf8");

  const manifestText = text("manifest");
  if (manifestText === undefined) {
    add("error", "manifest-missing", "6.1", "The package has no manifest at its root.");
    return { findings, facts: { entries: entries.size } };
  }
  const manifest = parseManifest(manifestText);
  if (!manifestText.endsWith("\n"))
    add(
      "warn",
      "manifest-last-newline",
      "manifest page",
      "The manifest's last line has no newline; Roku may not parse it.",
    );

  // Name: "The app naming must not include or use the Roku name" (certification
  // criteria, Submitting apps; Roku Pay requirement RP 1.1).
  const title = manifest.get("title") ?? manifest.get("screensaver_title");
  if (!title) add("error", "title-missing", "6.4", "The manifest has no title.");
  else if (/roku/i.test(title))
    add(
      "error",
      "title-roku",
      "Submitting apps; RP 1.1",
      `The title "${title}" contains "Roku"; the app name must not include the Roku name. Set displayName in roku.config.json.`,
    );
  if (manifest.has("screensaver_title"))
    add(
      "error",
      "screensaver-title",
      "4.5",
      "screensaver_title belongs to stand-alone screensavers; an app may not include a screensaver.",
    );

  const numbers = ["major_version", "minor_version", "build_version"].map((key) =>
    Number(manifest.get(key)),
  );
  if (numbers.some((value) => !Number.isInteger(value) || value < 0))
    add(
      "error",
      "version-invalid",
      "6.1",
      "major_version, minor_version and build_version must all be whole numbers.",
    );
  else if (numbers.every((value) => value === 0))
    add(
      "error",
      "version-zero",
      "6.1",
      "All version attributes are 0; the version cannot be 0.0.0.",
    );

  const resolutions = (manifest.get("ui_resolutions") ?? "sd,hd").split(",").map((v) => v.trim());
  if (resolutions.some((value) => !["sd", "hd", "fhd"].includes(value)))
    add(
      "error",
      "ui-resolutions",
      "manifest page",
      `ui_resolutions has an unknown value: ${manifest.get("ui_resolutions")}.`,
    );
  else if (!resolutions.includes("fhd"))
    add(
      "warn",
      "ui-resolutions-fhd",
      "6.4",
      "ui_resolutions does not include fhd; Roku TVs are 1080p and 4K.",
    );

  for (const { key, width, height, missing } of images) {
    const path = manifest.get(key);
    if (path === undefined) {
      add(missing, `${key}-missing`, "6.4", `The manifest has no ${key} (${width}x${height}).`);
      continue;
    }
    const file = path.replace(/^pkg:\//, "");
    const entry = entries.get(file);
    if (!entry) {
      add("error", `${key}-file`, "6.4", `${key} points at ${path}, which is not in the package.`);
      continue;
    }
    const size = imageSize(entry.read());
    if (!size) add("error", `${key}-format`, "6.4", `${path} is not a PNG or JPEG image.`);
    else if (size.width !== width || size.height !== height)
      add(
        "warn",
        `${key}-size`,
        "6.4",
        `${path} is ${size.width}x${size.height}; Roku specifies ${width}x${height} for ${key}.`,
      );
    else if (!new RegExp(`\\.${size.type === "jpeg" ? "jpe?g" : "png"}$`, "i").test(file))
      add(
        "error",
        `${key}-extension`,
        "6.4",
        `${path} is a ${size.type.toUpperCase()} image; its file name and file type must match.`,
      );
  }

  if (manifest.get("rsg_version") !== "1.3")
    add(
      "warn",
      "rsg-version",
      "Static Analysis, upcoming enforcement",
      `rsg_version is ${manifest.get("rsg_version") ?? "not set"}. Static Analysis lists rsg_version=1.3 with minimum firmware 15.1.0 as an error from October 1, 2026; check what it says for an RSG 2.0 SDK package.`,
    );

  // Size. The criterion says 4 MB; the ZIP's own size is the closest figure here.
  const total = [...entries.values()].reduce((sum, entry) => sum + entry.compressedSize, 0);
  const archiveBytes = Buffer.byteLength(archive);
  const megabytes = archiveBytes / (1024 * 1024);
  if (megabytes > maxPackageMb)
    add(
      "error",
      "package-size",
      "3.7",
      `The ZIP is ${megabytes.toFixed(2)} MB; Roku's limit is ${maxPackageMb} MB. The largest entries: ${largest(entries)}.`,
    );
  else if (megabytes > maxPackageMb * 0.75)
    add(
      "warn",
      "package-size-near",
      "3.7",
      `The ZIP is ${megabytes.toFixed(2)} MB of ${maxPackageMb} MB. The largest entries: ${largest(entries)}.`,
    );
  const maps = [...entries.values()]
    .filter((entry) => /\.map$|(^|\/)metafile\.json$/.test(entry.name))
    .reduce((sum, entry) => sum + entry.compressedSize, 0);
  if (maps > 0 && megabytes > maxPackageMb * 0.5)
    add(
      "info",
      "package-maps",
      "3.7",
      `Source maps and the bundle metafile take ${(maps / 1048576).toFixed(2)} MB of the ZIP; confirm what Roku counts before shipping them.`,
    );

  // Strings in the packaged code. A BrightScript match is what Static Analysis reads;
  // a match only in JavaScript may not satisfy it.
  const sources = new Map();
  for (const [name, entry] of entries)
    if (
      textFile.test(name) &&
      !name.endsWith(".map") &&
      name !== "metafile.json" &&
      entry.size < 64 * 1048576
    )
      sources.set(name, entry.read().toString("utf8"));
  const where = (pattern) =>
    [...sources].filter(([, content]) => pattern.test(content)).map(([name]) => name);
  const inBrightScript = (pattern) => where(pattern).some((name) => name.endsWith(".brs"));

  const beacon = where(/AppLaunchComplete/);
  if (!beacon.length)
    add("error", "beacon-launch", "3.2", 'No "AppLaunchComplete" beacon was found in the package.');
  else if (!beacon.some((name) => name.endsWith(".brs")))
    add(
      "warn",
      "beacon-launch-js",
      "3.2",
      `"AppLaunchComplete" appears only in ${beacon.join(", ")}, not in BrightScript. The lab console shows whether Roku records it; confirm Static Analysis finds it.`,
    );

  if (manifest.get("supports_input_launch") !== "1")
    add(
      "error",
      "input-launch",
      "5.2",
      "The manifest lacks supports_input_launch=1. Deep links sent to a running app need it, and Static Analysis reports the criterion as an error.",
    );
  if (!where(/roInput|setLaunchParamsUpdateHandler|launchParams/).length)
    add(
      "error",
      "deep-link-handler",
      "5.1, 5.2",
      "Nothing in the package reads launch parameters or roInput events, so contentId and mediaType deep links cannot reach the app.",
    );

  if (!inBrightScript(/EnableMemoryWarningEvent/i))
    add(
      "warn",
      "memory-monitor",
      "Static Analysis, upcoming enforcement",
      "No roAppMemoryMonitor EnableMemoryWarningEvent call in BrightScript. Static Analysis made registering for the Memory Monitor APIs an error from October 1, 2026; a JavaScript runtime hook cannot be proved by a string search.",
    );

  for (const [name, content] of sources)
    if (name.endsWith(".brs"))
      for (const [pattern, message] of prohibitedBrightScript)
        if (pattern.test(content))
          add("error", "prohibited-api", "Static Analysis", `${name}: ${message}`);

  // Packages the bundler recorded. The metafile and source maps list input paths.
  const bundledInputs = [...entries.keys()]
    .filter((name) => /(^|\/)metafile\.json$|\.map$/.test(name))
    .map((name) => entries.get(name).read().toString("utf8"));
  const inputs = [...bundledInputs, metafile].join("\n");
  const uses = (packages) =>
    packages.filter((name) =>
      new RegExp(`node_modules/${name.replace(/[/@.]/g, (c) => "\\" + c)}/`).test(inputs),
    );
  const ads = uses(adPackages);
  const purchases = uses(purchasePackages);
  const video = uses(videoPackages);
  const libs = (manifest.get("bs_libs_required") ?? "").split(",").map((v) => v.trim());

  if (ads.length)
    add(
      libs.includes("roku_ads_lib") ? "warn" : "error",
      "ads-sdk",
      "RAF 1.1, ADS 1.1",
      `The bundle includes ${ads.join(", ")}. Ads must go through the Roku Advertising Framework (and a non-Roku ad SDK must be disclosed and approved).${libs.includes("roku_ads_lib") ? "" : " The manifest lacks bs_libs_required=roku_ads_lib."}`,
    );
  if (purchases.length)
    add(
      "error",
      "purchase-sdk",
      "2.1, 2.5, RP",
      `The bundle includes ${purchases.join(", ")}. Purchases must use Roku Pay; no other payment method may be offered.`,
    );
  if (video.length)
    add(
      "warn",
      "video-captions",
      "4.7, 4.8, 4.9",
      `The bundle includes ${video.join(", ")}. Confirm closed captions (On, Off, On instant replay, On mute), trick-play thumbnails for VOD over 15 minutes, and instant replay work in your player.`,
    );

  const facts = {
    title: title ?? null,
    entries: entries.size,
    archiveBytes,
    compressedBytes: total,
    moduleInventory: metafile !== undefined || bundledInputs.length > 0,
    ads,
    purchases,
    video,
  };
  return { findings, facts };
}

function largest(entries) {
  return [...entries.values()]
    .sort((a, b) => b.compressedSize - a.compressedSize)
    .slice(0, 3)
    .map((entry) => `${entry.name} ${(entry.compressedSize / 1048576).toFixed(2)} MB`)
    .join(", ");
}

/** Runs the command line; returns the exit status. */
export function main(argv, { out = console.log, err = console.error } = {}) {
  const flags = argv.filter((arg) => arg.startsWith("--"));
  const files = argv.filter((arg) => !arg.startsWith("--"));
  const max = flags.find((flag) => flag.startsWith("--max-package-mb="));
  const metafile = flags.find((flag) => flag.startsWith("--metafile="));
  const maxPackageMb = max ? Number(max.slice(max.indexOf("=") + 1)) : defaultMaxPackageMb;
  if (
    files.length !== 1 ||
    !(maxPackageMb > 0) ||
    metafile === "--metafile=" ||
    flags.some((flag) => flag !== "--json" && flag !== max && flag !== metafile)
  ) {
    err(
      "Usage: node scripts/certify-check.mjs CHANNEL.zip [--json] [--max-package-mb=4] [--metafile=PATH]",
    );
    return 2;
  }
  let result;
  try {
    result = certifyChannel(readFileSync(files[0]), {
      maxPackageMb,
      metafile: metafile === undefined ? undefined : readFileSync(metafile.slice(11), "utf8"),
    });
  } catch (error) {
    err(`${basename(files[0])}: ${error.message}`);
    return 2;
  }
  const errors = result.findings.filter((finding) => finding.severity === "error").length;
  if (flags.includes("--json")) out(JSON.stringify({ ...result, errors }, null, 2));
  else {
    for (const { severity, id, requirement, message } of result.findings)
      out(`${severity.toUpperCase().padEnd(5)} ${id} [${requirement}] ${message}`);
    out(`${errors} error(s), ${result.findings.length - errors} other finding(s).`);
  }
  return errors ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main(process.argv.slice(2));
