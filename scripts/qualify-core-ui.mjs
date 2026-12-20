// Compare the shared core UI fixture (examples/minimal/src/coreUiFixture.tsx)
// between the Roku Canvas preview and React Native Web in Chromium.
//
//   node scripts/qualify-core-ui.mjs [--archive=FILE.tgz] [--output=NEW_DIRECTORY] [--keep]
//     Packs this checkout (or uses --archive), generates a Roku app from it and a
//     React Native Web app, serves both on free loopback ports, compares them and
//     stops the servers. This is what `pnpm test:parity` runs.
//   node scripts/qualify-core-ui.mjs ROKU_URL RN_WEB_URL NEW_OUTPUT
//     Compares two servers you started yourself.
//   node scripts/qualify-core-ui.mjs --native-stills NEW_OUTPUT STATE0.jpg STATE1.jpg STATE2.jpg
//     Scores Roku developer-installer screenshots with the same probes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { openTestBrowser, until } from "./browserHarness.mjs";
import { prepareQualificationRun } from "./qualificationRun.mjs";

const packageRoot = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const nativeStills = args[0] === "--native-stills";
const serve = !nativeStills && (args.length === 0 || args.every((arg) => arg.startsWith("--")));
const option = (name) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) || undefined;
if (!serve && args.length !== (nativeStills ? 5 : 3))
  throw Error(
    "Usage: qualify-core-ui.mjs [--archive=FILE.tgz] [--output=NEW_DIRECTORY], ROKU_URL RN_WEB_URL NEW_OUTPUT, " +
      "or --native-stills NEW_OUTPUT STATE0.jpg STATE1.jpg STATE2.jpg",
  );
const output = resolve(
  serve
    ? (option("output") ??
        resolve(packageRoot, ".local/parity", new Date().toISOString().replaceAll(":", "-")))
    : nativeStills
      ? args[1]
      : args[2],
);
mkdirSync(dirname(output), { recursive: true });
mkdirSync(output);

// Logical viewport coordinates, at scale 1. Single-pixel samples isolate the stroke and mask from
// one another. The other 3×3 regions stay clear of
// shape boundaries, glyphs, and antialiasing. Alpha permits 2 levels of rounding.
const base = [32, 32, 32, 255];
const cell = [128, 144, 128, 255];
const probes = [
  ["wrap:top", 107, 7, [base, cell, base]],
  ["wrap:bottom", 7, 21, [cell, base, cell]],
  ...[
    [13, 41],
    [74, 41],
    [74, 102],
    [13, 102],
  ].map(([x, y], index) => ["clip:corner-" + index, x, y, [base, base, base]]),
  ["image:cover-left", 14, 70, Array(3).fill([240, 40, 0, 255])],
  ["image:cover-right", 73, 70, Array(3).fill([0, 40, 240, 255])],
  ["overlay:z-index", 44, 88, Array(3).fill([255, 255, 255, 255])],
  ["overlay:lower-visible", 29, 81, Array(3).fill([0, 128, 0, 255])],
  ["focus:outside-stroke", 42, 37, Array(3).fill([255, 255, 0, 255])],
  [
    "opacity:mount-update-remove",
    105,
    52,
    [144, 88, 255].map((value) => [value, value, value, 255]),
  ],
];
const origin = { x: 96, y: 64 };
const width = 1920,
  height = 1080;
const events = (step) => {
  const result = ["mount", "commit:0"];
  for (let index = 0; index < step; index++) result.push(`press:${index}`, `commit:${index + 1}`);
  return result;
};
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function score(backend, step, capture) {
  const decoded = spawnSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "image2pipe",
      "-i",
      "pipe:0",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "pipe:1",
    ],
    { input: capture, maxBuffer: width * height * 4 + 65536, timeout: 10000 },
  );
  assert.equal(decoded.status, 0, "Capture decode failed");
  const bytes = decoded.stdout;
  assert.equal(bytes.length, width * height * 4);
  return probes.map(([id, x, y, colors]) => {
    const expected = colors[step];
    const attempts = [];
    const radius =
      nativeStills || /^(focus|clip):/.test(id) || id === "overlay:lower-visible" ? 0 : 1;
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        const start = ((origin.y + y + dy) * width + origin.x + x + dx) * 4;
        attempts.push([...bytes.subarray(start, start + 4)]);
      }
    const delta = Math.max(
      ...attempts.flatMap((actual) => actual.map((value, i) => Math.abs(value - expected[i]))),
    );
    const tolerance = nativeStills ? 12 : id.startsWith("opacity:") ? 2 : 0;
    return {
      backend,
      state: step,
      id,
      x,
      y,
      expected,
      attempts,
      tolerance,
      passed: delta <= tolerance,
    };
  });
}

async function observe(backend, url) {
  const browser = await openTestBrowser(url);
  const readEvents = () => browser.evaluate("globalThis.__CORE_UI_EVENTS__");
  try {
    await browser.call("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const states = [];
    for (let step = 0; step < 3; step++) {
      if (step && backend === "react-native-web") {
        for (const type of ["mousePressed", "mouseReleased"])
          await browser.call("Input.dispatchMouseEvent", {
            type,
            x: origin.x + 32,
            y: origin.y + 130,
            button: "left",
            clickCount: 1,
          });
      } else if (step) {
        for (const type of ["keyDown", "keyUp"]) {
          await browser.call("Input.dispatchKeyEvent", {
            type,
            key: "Enter",
            code: "Enter",
            windowsVirtualKeyCode: 13,
          });
        }
      }
      let trace;
      try {
        trace = await until(
          async () => {
            const observed = await readEvents();
            return (
              observed?.includes("image:load") && observed.includes("commit:" + step) && observed
            );
          },
          { timeout: 5000 },
        );
      } catch {
        const observed = await browser.evaluate(
          "({ trace: globalThis.__CORE_UI_EVENTS__, status: document.querySelector('#status')?.textContent })",
        );
        throw Error(`${backend}/state ${step}/fixture did not commit: ${JSON.stringify(observed)}`);
      }
      assert.deepEqual(
        trace.filter((event) => event !== "image:load"),
        events(step),
        `${backend}/state ${step}/Pressable trace`,
      );
      assert.equal(
        trace.filter((event) => event === "image:load").length,
        1,
        `${backend}/state ${step}/Image load count`,
      );
      await browser.evaluate(
        "new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))",
      );
      const base64 =
        backend === "roku-canvas"
          ? await browser.evaluate(
              "document.querySelector('canvas').toDataURL('image/png').split(',')[1]",
            )
          : (await browser.call("Page.captureScreenshot", { format: "png" })).data;
      const capture = Buffer.from(base64, "base64");
      assert.equal(capture.readUInt32BE(16), width);
      assert.equal(capture.readUInt32BE(20), height);
      const filename = `${backend}-state-${step}.png`;
      writeFileSync(resolve(output, filename), capture, { flag: "wx" });
      states.push({
        filename,
        sha256: digest(capture),
        trace,
        probes: score(backend, step, capture),
      });
    }
    return { chromium: browser.version.product, states };
  } finally {
    await browser.close();
  }
}

function observeNative(paths) {
  const states = paths.map((path, step) => {
    const capture = readFileSync(path);
    assert.equal(capture.subarray(0, 3).toString("hex"), "ffd8ff", "Expected an installer JPEG");
    const ffprobe = spawnSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", path],
      { encoding: "utf8", timeout: 10000 },
    );
    assert.equal(ffprobe.status, 0, "Capture dimensions could not be determined");
    assert.equal(ffprobe.stdout.trim(), `${width}x${height}`);
    return {
      filename: basename(path),
      sha256: digest(capture),
      probes: score("roku-installer-jpeg", step, capture),
    };
  });
  return { states };
}

// Versions documented for the React Native Web reference in docs/qualification.md.
const webDependencies = {
  react: "19.2.8",
  "react-dom": "19.2.8",
  "react-native-web": "0.21.2",
};
const launcher = (mount) => `import { CoreUiFixture } from "./coreUiFixture";
${mount === "dom" ? 'import { createRoot } from "react-dom/client";\n' : ""}
// A stable callback, so the fixture's effects run once per real change.
const events: string[] = [];
(globalThis as { __CORE_UI_EVENTS__?: string[] }).__CORE_UI_EVENTS__ = events;
const record = (event: string) => {
  events.push(event);
};
${
  mount === "dom"
    ? 'createRoot(document.getElementById("root")!).render(<CoreUiFixture left={96} top={64} onEvent={record} />);'
    : "export default function App() {\n  return <CoreUiFixture left={96} top={64} onEvent={record} />;\n}"
}
`;

/**
 * Generate a Roku app from the archive and a React Native Web app with the same
 * fixture, and serve both on free loopback ports.
 */
async function startParityServers(archiveOption) {
  const work = prepareQualificationRun({ projectRoot: packageRoot, label: "parity" });
  const run = (command, commandArgs, cwd) => {
    const result = spawnSync(command, commandArgs, {
      cwd,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, CI: "1" },
    });
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw Error(`${command} ${commandArgs.join(" ")} failed\n${result.stdout}\n${result.stderr}`);
    return result.stdout;
  };
  const fixture = resolve(packageRoot, "examples/minimal/src/coreUiFixture.tsx");
  const archive = resolve(archiveOption ?? join(work, "runtime.tgz"));
  if (!archiveOption) run("pnpm", ["pack", "--out", archive], packageRoot);
  console.log(`Generating the Roku app from ${archive}`);
  const unpacked = join(work, "unpacked");
  mkdirSync(unpacked);
  run("tar", ["-xzf", archive, "-C", unpacked], work);
  const app = join(work, "roku-app");
  run(
    process.execPath,
    [
      join(unpacked, "package/bin/react-native-roku.mjs"),
      "init",
      app,
      "--template=counter",
      `--package=file:${archive}`,
    ],
    work,
  );
  run("pnpm", ["install", "--prefer-offline", "--ignore-scripts"], app);
  copyFileSync(fixture, join(app, "src/coreUiFixture.tsx"));
  writeFileSync(join(app, "src/App.tsx"), launcher("roku"));
  const appRequire = createRequire(join(app, "package.json"));
  const { createRokuProjectDevServer } = await import(
    pathToFileURL(appRequire.resolve("react-native-roku/build/project")).href
  );
  const roku = await createRokuProjectDevServer(app, { port: 0 });
  let web;
  try {
    const built = roku.snapshot();
    if (built.state !== "ready") throw Error(`The Roku preview did not build: ${built.error}`);

    console.log("Building the React Native Web reference");
    const webRoot = join(work, "web");
    mkdirSync(join(webRoot, "src"), { recursive: true });
    writeFileSync(
      join(webRoot, "package.json"),
      JSON.stringify({ name: "core-ui-web", private: true, dependencies: webDependencies }),
    );
    run(
      "pnpm",
      ["install", "--prefer-offline", "--ignore-scripts", "--no-frozen-lockfile"],
      webRoot,
    );
    copyFileSync(fixture, join(webRoot, "src/coreUiFixture.tsx"));
    writeFileSync(join(webRoot, "src/index.tsx"), launcher("dom"));
    const dist = join(webRoot, "dist");
    mkdirSync(dist);
    // The starter's Inter 400 bytes, from the generated Roku app.
    copyFileSync(
      appRequire.resolve("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
      join(dist, "Inter_400Regular.ttf"),
    );
    const { build } = await import("esbuild");
    await build({
      absWorkingDir: webRoot,
      entryPoints: [join(webRoot, "src/index.tsx")],
      outfile: join(dist, "app.js"),
      bundle: true,
      format: "iife",
      platform: "browser",
      jsx: "automatic",
      alias: { "react-native": "react-native-web" },
      define: { "process.env.NODE_ENV": '"production"' },
      logLevel: "warning",
    });
    writeFileSync(
      join(dist, "index.html"),
      '<!doctype html><html><head><meta charset="utf-8"><title>Core UI on React Native Web</title>' +
        "<style>@font-face{font-family:Inter;src:url(/Inter_400Regular.ttf)}html,body{margin:0;background:#101014}</style>" +
        '</head><body><div id="root"></div><script src="/app.js"></script></body></html>',
    );
    const types = { ".html": "text/html", ".js": "text/javascript", ".ttf": "font/ttf" };
    web = createServer((request, response) => {
      const path = new URL(request.url, "http://localhost").pathname;
      const file = resolve(dist, "." + (path === "/" ? "/index.html" : path));
      if (!file.startsWith(dist + sep) || !types[extname(file)]) {
        response.writeHead(404).end();
        return;
      }
      try {
        const body = readFileSync(file);
        response.writeHead(200, { "Content-Type": types[extname(file)] }).end(body);
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise((done) => web.listen(0, "127.0.0.1", done));
  } catch (error) {
    await roku.close();
    throw error;
  }
  return {
    rokuUrl: roku.url,
    webUrl: `http://127.0.0.1:${web.address().port}/`,
    archiveSha256: digest(readFileSync(archive)),
    webDependencies,
    async close() {
      web.closeAllConnections();
      await new Promise((done) => web.close(done));
      await roku.close();
    },
  };
}

let servers;
if (serve) servers = await startParityServers(option("archive"));
const observations = nativeStills
  ? [Promise.resolve().then(() => observeNative(args.slice(2)))]
  : [
      observe("roku-canvas", servers?.rokuUrl ?? args[0]),
      observe("react-native-web", servers?.webUrl ?? args[1]),
    ];
let results;
try {
  results = (await Promise.allSettled(observations)).map((result) =>
    result.status === "fulfilled" ? result.value : { error: String(result.reason) },
  );
} finally {
  await servers?.close();
}
const passed = results.every(
  (result) =>
    result.states?.length === 3 &&
    result.states.every((state) => state.probes.every((probe) => probe.passed)),
);
const report = {
  status: passed ? "passed" : "failed",
  scope: nativeStills ? "installer still pixels" : "chromium comparison",
  viewport: { width, height, scale: 1 },
  ...(servers && {
    archiveSha256: servers.archiveSha256,
    reactNativeWeb: servers.webDependencies,
  }),
  results,
};
writeFileSync(resolve(output, "core-ui.json"), JSON.stringify(report, null, 2) + "\n", {
  flag: "wx",
});
for (const result of results) {
  if (result.error) console.error(result.error);
  for (const state of result.states ?? [])
    for (const probe of state.probes) {
      if (!probe.passed)
        console.error(
          `${probe.backend}/state ${probe.state}/${probe.id} (${probe.x}, ${probe.y}): ${probe.attempts[Math.floor(probe.attempts.length / 2)]} vs ${probe.expected}, ±${probe.tolerance}`,
        );
    }
}
console.log(`Core UI comparison ${report.status}. Report: ${resolve(output, "core-ui.json")}`);
if (!passed) process.exitCode = 1;
