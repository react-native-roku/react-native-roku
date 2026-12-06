import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { crc32, deflateRawSync } from "node:zlib";
import {
  certifyChannel,
  imageSize,
  main,
  parseManifest,
  readZip,
} from "../scripts/certify-check.mjs";

/** A ZIP with the given `{ name: Buffer | string }` entries; `stored` skips compression. */
function zip(files, { stored = false } = {}) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const packed = stored ? data : deflateRawSync(data);
    const method = stored ? 0 : 8;
    const label = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(label.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(method, 10);
    head.writeUInt32LE(crc32(data), 16);
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(label.length, 28);
    head.writeUInt32LE(offset, 42);
    locals.push(local, label, packed);
    central.push(head, label);
    offset += local.length + label.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** The signature and header of a PNG of the given size; enough to read its size. */
function png(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const length = Buffer.alloc(4);
  length.writeUInt32BE(13);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    length,
    Buffer.from("IHDR"),
    header,
    Buffer.alloc(4),
  ]);
}

/** A JPEG with one frame header of the given size. */
function jpeg(width, height) {
  const frame = Buffer.alloc(19);
  frame.writeUInt16BE(17, 0);
  frame[2] = 8;
  frame.writeUInt16BE(height, 3);
  frame.writeUInt16BE(width, 5);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0]), frame]);
}

const goodManifest = `title=Acme Video
major_version=1
minor_version=2
build_version=3
ui_resolutions=fhd
rsg_version=1.3
supports_input_launch=1
mm_icon_focus_fhd=pkg:/images/icon_fhd.png
mm_icon_focus_hd=pkg:/images/icon_hd.png
splash_screen_fhd=pkg:/images/splash_fhd.jpg
splash_screen_hd=pkg:/images/splash_hd.jpg
splash_screen_sd=pkg:/images/splash_sd.jpg
`;

/** A channel that satisfies every static check; tests override one part. */
const goodChannel = () => ({
  manifest: goodManifest,
  "images/icon_fhd.png": png(540, 405),
  "images/icon_hd.png": png(290, 218),
  "images/splash_fhd.jpg": jpeg(1920, 1080),
  "images/splash_hd.jpg": jpeg(1280, 720),
  "images/splash_sd.jpg": jpeg(720, 480),
  "source/Main.brs":
    'sub Main(args)\n m.memory = CreateObject("roAppMemoryMonitor")\n m.memory.EnableMemoryWarningEvent(true)\n scene.signalBeacon("AppLaunchComplete")\n m.input = CreateObject("roInput")\nend sub\n',
});

const check = (files, options) => certifyChannel(zip(files), options);
const ids = (result, severity) =>
  result.findings.filter((finding) => finding.severity === severity).map((finding) => finding.id);

test("a channel that meets the static checks has no findings", () => {
  const result = check(goodChannel());
  assert.deepEqual(result.findings, []);
  assert.equal(result.facts.title, "Acme Video");
});

test("reads stored and compressed ZIP entries", () => {
  for (const stored of [true, false]) {
    const entries = readZip(zip({ a: "hello", "b/c.txt": "world" }, { stored }));
    assert.deepEqual([...entries.keys()], ["a", "b/c.txt"]);
    assert.equal(entries.get("b/c.txt").read().toString(), "world");
  }
});

test("reads PNG and JPEG sizes and rejects other bytes", () => {
  assert.deepEqual(imageSize(png(540, 405)), { type: "png", width: 540, height: 405 });
  assert.deepEqual(imageSize(jpeg(1920, 1080)), { type: "jpeg", width: 1920, height: 1080 });
  assert.equal(imageSize(Buffer.from("GIF89a....")), undefined);
});

test("parses manifest lines, ignoring comments and blank lines", () => {
  const manifest = parseManifest("# c\n\ntitle=A=B\r\nmajor_version = 2\n");
  assert.equal(manifest.get("title"), "A=B");
  assert.equal(manifest.get("major_version"), "2");
});

test("a missing manifest is the only finding", () => {
  const result = check({ "source/Main.brs": "sub Main()\nend sub\n" });
  assert.deepEqual(ids(result, "error"), ["manifest-missing"]);
});

test("a title that names Roku is an error", () => {
  const files = goodChannel();
  files.manifest = goodManifest.replace("Acme Video", "Roku Player");
  assert.deepEqual(ids(check(files), "error"), ["title-roku"]);
});

test("version 0.0.0 and non-numeric versions are errors", () => {
  const zero = goodChannel();
  zero.manifest = goodManifest
    .replace("major_version=1", "major_version=0")
    .replace("minor_version=2", "minor_version=0")
    .replace("build_version=3", "build_version=00000");
  assert.deepEqual(ids(check(zero), "error"), ["version-zero"]);
  const text = goodChannel();
  text.manifest = goodManifest.replace("build_version=3", "build_version=x");
  assert.deepEqual(ids(check(text), "error"), ["version-invalid"]);
});

test("a missing HD icon is an error and a missing FHD icon a warning", () => {
  const files = goodChannel();
  files.manifest = goodManifest
    .replace("mm_icon_focus_hd=pkg:/images/icon_hd.png\n", "")
    .replace("mm_icon_focus_fhd=pkg:/images/icon_fhd.png\n", "");
  const result = check(files);
  assert.deepEqual(ids(result, "error"), ["mm_icon_focus_hd-missing"]);
  assert.deepEqual(ids(result, "warn"), ["mm_icon_focus_fhd-missing"]);
});

test("an image the manifest names but the package lacks is an error", () => {
  const files = goodChannel();
  delete files["images/splash_hd.jpg"];
  assert.deepEqual(ids(check(files), "error"), ["splash_screen_hd-file"]);
});

test("an image of the wrong size is a warning", () => {
  const files = goodChannel();
  files["images/icon_hd.png"] = png(300, 200);
  const result = check(files);
  assert.deepEqual(ids(result, "warn"), ["mm_icon_focus_hd-size"]);
  assert.match(result.findings[0].message, /300x200.*290x218/);
});

test("a file name and file type that disagree is an error", () => {
  const files = goodChannel();
  files["images/icon_hd.png"] = jpeg(290, 218);
  assert.deepEqual(ids(check(files), "error"), ["mm_icon_focus_hd-extension"]);
});

test("a manifest that does not list fhd warns", () => {
  const files = goodChannel();
  files.manifest = goodManifest.replace("ui_resolutions=fhd", "ui_resolutions=hd");
  assert.deepEqual(ids(check(files), "warn"), ["ui-resolutions-fhd"]);
});

test("a package over the size limit is an error, and near it a warning", () => {
  const files = goodChannel();
  // Random bytes do not compress, so the ZIP is about as large as the entry (1.53 MB).
  files["fonts/big.ttf"] = randomBytes(1_600_000);
  const result = check(files, { maxPackageMb: 1 });
  assert.deepEqual(ids(result, "error"), ["package-size"]);
  assert.match(result.findings[0].message, /fonts\/big\.ttf/);
  assert.deepEqual(ids(check(files, { maxPackageMb: 2 }), "warn"), ["package-size-near"]);
  assert.deepEqual(check(files, { maxPackageMb: 4 }).findings, []);
});

test("a beacon only in JavaScript is a warning; no beacon at all is an error", () => {
  const files = goodChannel();
  files["source/Main.brs"] = files["source/Main.brs"].replace(
    'scene.signalBeacon("AppLaunchComplete")',
    "",
  );
  files["source/compiled/index.js"] = 'signal("AppLaunchComplete");';
  assert.deepEqual(ids(check(files), "warn"), ["beacon-launch-js"]);
  delete files["source/compiled/index.js"];
  assert.deepEqual(ids(check(files), "error"), ["beacon-launch"]);
});

test("deep links need supports_input_launch and a handler", () => {
  const files = goodChannel();
  files.manifest = goodManifest.replace("supports_input_launch=1\n", "");
  files["source/Main.brs"] = files["source/Main.brs"].replace(
    'm.input = CreateObject("roInput")',
    "",
  );
  assert.deepEqual(ids(check(files), "error"), ["input-launch", "deep-link-handler"]);
});

test("memory monitor registration is a warning when it is not in BrightScript", () => {
  const files = goodChannel();
  files["source/Main.brs"] = files["source/Main.brs"].replace(
    "m.memory.EnableMemoryWarningEvent(true)",
    "",
  );
  assert.deepEqual(ids(check(files), "warn"), ["memory-monitor"]);
});

test("a prohibited BrightScript API is an error", () => {
  const files = goodChannel();
  files["components/Bad.brs"] = 'sub go()\n CreateObject("roAppManager").LaunchApp("1")\nend sub\n';
  const result = check(files);
  assert.deepEqual(ids(result, "error"), ["prohibited-api"]);
  assert.match(result.findings[0].message, /components\/Bad\.brs/);
});

test("rsg_version other than 1.3 is a warning", () => {
  const files = goodChannel();
  files.manifest = goodManifest.replace("rsg_version=1.3", "rsg_version=2.0");
  assert.deepEqual(ids(check(files), "warn"), ["rsg-version"]);
});

test("an ad SDK needs the Roku Advertising Framework library", () => {
  const files = goodChannel();
  files["metafile.json"] =
    '{"inputs":{"../node_modules/react-native-google-mobile-ads/src/index.ts":{}}}';
  const result = check(files);
  assert.deepEqual(ids(result, "error"), ["ads-sdk"]);
  assert.match(result.findings.at(-1).message, /bs_libs_required=roku_ads_lib/);
  files.manifest += "bs_libs_required=roku_ads_lib\n";
  assert.deepEqual(ids(check(files), "error"), []);
  assert.deepEqual(ids(check(files), "warn"), ["ads-sdk"]);
});

test("a payment SDK is an error and a video package a captions reminder", () => {
  const files = goodChannel();
  files["source/compiled/index.js.map"] =
    '{"sources":["../node_modules/react-native-iap/src/index.ts","../node_modules/react-native-video/src/Video.tsx"]}';
  const result = check(files);
  assert.deepEqual(ids(result, "error"), ["purchase-sdk"]);
  assert.deepEqual(ids(result, "warn"), ["video-captions"]);
});

test("a screensaver title in an app is an error", () => {
  const files = goodChannel();
  files.manifest += "screensaver_title=Pretty\n";
  assert.deepEqual(ids(check(files), "error"), ["screensaver-title"]);
});

test("a manifest that does not end in a newline warns", () => {
  const files = goodChannel();
  files.manifest = goodManifest.trimEnd();
  assert.deepEqual(ids(check(files), "warn"), ["manifest-last-newline"]);
});

test("the command line reports findings and sets the exit status", () => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-certify-"));
  try {
    const good = join(directory, "good.zip");
    const bad = join(directory, "bad.zip");
    const text = join(directory, "not.zip");
    const metafile = join(directory, "metafile.json");
    writeFileSync(good, zip(goodChannel()));
    writeFileSync(metafile, '{"inputs":{"node_modules/react-native-iap/src/index.ts":{}}}');
    const files = goodChannel();
    files.manifest = goodManifest.replace("Acme Video", "My Roku App");
    writeFileSync(bad, zip(files));
    writeFileSync(text, "plain text");
    const run = (...argv) => {
      const lines = [];
      const status = main(argv, {
        out: (line) => lines.push(line),
        err: (line) => lines.push(line),
      });
      return { status, output: lines.join("\n") };
    };
    assert.equal(run(good).status, 0);
    assert.equal(JSON.parse(run(good, "--json").output).facts.moduleInventory, false);
    const inventory = run(good, "--json", `--metafile=${metafile}`);
    assert.equal(inventory.status, 1);
    assert.equal(JSON.parse(inventory.output).facts.moduleInventory, true);
    assert.deepEqual(ids(JSON.parse(inventory.output), "error"), ["purchase-sdk"]);
    const failed = run(bad);
    assert.equal(failed.status, 1);
    assert.match(failed.output, /ERROR title-roku/);
    assert.equal(JSON.parse(run(bad, "--json").output).errors, 1);
    assert.equal(run(text).status, 2);
    assert.match(run(text).output, /Not a ZIP file/);
    assert.equal(run().status, 2);
    assert.equal(run(good, "--max-package-mb=0").status, 2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
