import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { relative, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { withRokuBabelTransformer } from "./metro.cjs";
import { createRokuImageAssets, packageRokuMetroAsset } from "./assets.cjs";

const root = resolve(import.meta.dirname, "..");
const sharp = createRequire(resolve(root, "node_modules/@roku-sdk/tooling/package.json"))("sharp");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 24);
const image = (width, height, background, format = "png") =>
  sharp({ create: { width, height, channels: 4, background } })
    [format]()
    .toBuffer();

test("Metro image preparation preserves other platforms and immutable transform arguments", async () => {
  const generatedDirectory = mkdtempSync(resolve(tmpdir(), "roku-raster-transform-"));
  try {
    const uri = `data:image/png;base64,${(await image(2, 3, "red")).toString("base64")}`;
    const args = {
      filename: "image.ts",
      src: `export const image='${uri}';`,
      options: { projectRoot: root, platform: "web" },
    };
    const upstream = {
      transform(value) {
        assert.equal(this, upstream);
        return value;
      },
    };
    const transformer = withRokuBabelTransformer(upstream, {
      root,
      imageAssets: { generatedDirectory },
    });
    assert.equal(transformer.transform(args), args);
    const rokuArgs = { ...args, options: { ...args.options, platform: "roku" } };
    const source = rokuArgs.src;
    const result = await transformer.transform(rokuArgs);
    assert.equal(rokuArgs.src, source);
    assert.ok(result.src.includes(source));
    assert.ok(result.src.includes("registerPackagedImage"));
    const wrapped = withRokuBabelTransformer(transformer, { root });
    assert.equal((await wrapped.transform(rokuArgs)).src, result.src);
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("prepared Metro image snapshots refuse source or manifest drift and preserve upstream lifetime", () => {
  const generatedDirectory = mkdtempSync(resolve(tmpdir(), "roku-image-snapshot-"));
  try {
    const filename = resolve(root, "src/image-snapshot.ts");
    const src = 'export const image="original";';
    const preparedSourcesPath = resolve(generatedDirectory, "prepared.json");
    writeFileSync(
      preparedSourcesPath,
      JSON.stringify({
        [filename]: {
          sha256: createHash("sha256").update(src).digest("hex"),
          contents: 'export const image="prepared";',
        },
      }),
    );
    const upstream = {
      transform(args) {
        assert.equal(this, upstream);
        return args;
      },
    };
    const transformer = withRokuBabelTransformer(upstream, {
      root,
      imageAssets: false,
      preparedSourcesPath,
    });
    const args = { filename, src, options: { projectRoot: root, platform: "roku" } };
    assert.match(transformer.transform(args).src, /prepared/);
    assert.equal(args.src, src);
    const other = { ...args, options: { ...args.options, platform: "web" } };
    assert.equal(transformer.transform(other), other);
    assert.throws(() => transformer.transform({ ...args, src: src + "\n" }), /source changed/);
    const wrapped = withRokuBabelTransformer(transformer, { root });
    assert.equal(wrapped.transform(args).src, transformer.transform(args).src);
    writeFileSync(preparedSourcesPath, "{}");
    assert.throws(() => wrapped.getCacheKey(), /snapshot changed/);
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("raster assets preserve bytes, convert WebP and retain per-source identities", async () => {
  const generatedDirectory = mkdtempSync(resolve(tmpdir(), "roku-raster-assets-"));
  try {
    const compiler = createRokuImageAssets({ root, generatedDirectory });
    const webp = await image(4, 6, "red", "webp");
    const png = await sharp(webp).png().toBuffer();
    const descriptor = await compiler.packageImage(webp, "z.webp", "webp");
    assert.deepEqual(descriptor, { uri: `pkg:/images/asset-${sha(png)}.png`, width: 4, height: 6 });
    assert.deepEqual(
      readFileSync(resolve(generatedDirectory, "assets", descriptor.uri.split("/").at(-1))),
      png,
    );
    await compiler.packageImage(webp, "a.webp", "webp");
    assert.equal(compiler.inventory().size, 1);
    assert.equal(compiler.inventory().values().next().value.source, "a.webp");
    assert.equal(
      compiler
        .inventory(new Set(["z.webp"]))
        .values()
        .next().value.source,
      "z.webp",
    );
    assert.equal(compiler.inventory(new Set()).size, 0);
    await assert.rejects(
      () => compiler.packageImage(png, "no.gif", "gif"),
      /Unsupported Roku raster/,
    );
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("Metro density selection and cache restoration retain logical dimensions and SDK imports", async () => {
  const generatedDirectory = mkdtempSync(resolve(tmpdir(), "roku-raster-density-"));
  try {
    const files = [
      resolve(generatedDirectory, "picture@0.5x.png"),
      resolve(generatedDirectory, "picture@2x.png"),
    ];
    const low = await image(2, 3, "red"),
      high = await image(8, 12, "blue");
    writeFileSync(files[0], low);
    writeFileSync(files[1], high);
    const raw = {
      files,
      scales: [0.5, 2],
      name: "picture",
      type: "png",
      width: 4,
      height: 6,
      custom: "kept",
    };
    const options = { root, generatedDirectory };
    const prepared = await packageRokuMetroAsset(raw, options);
    assert.equal(prepared.custom, "kept");
    assert.deepEqual(prepared.files, files);
    assert.deepEqual(prepared.rokuSource, {
      uri: `pkg:/images/asset-${sha(high)}.png`,
      width: 4,
      height: 6,
    });
    assert.deepEqual(
      (await packageRokuMetroAsset(raw, { ...options, scale: 3 })).rokuSource,
      prepared.rokuSource,
    );
    assert.equal(
      (await packageRokuMetroAsset(raw, { ...options, scale: 0.25 })).rokuSource.uri,
      `pkg:/images/asset-${sha(low)}.png`,
    );
    rmSync(resolve(generatedDirectory, "assets"), { recursive: true });
    rmSync(resolve(generatedDirectory, "asset-metadata"), { recursive: true });
    const compiler = createRokuImageAssets(options);
    await compiler.restoreMetroAssets([prepared]);
    assert.deepEqual(
      readFileSync(resolve(generatedDirectory, "assets", `asset-${sha(high)}.png`)),
      high,
    );
    const module = resolve(generatedDirectory, "native/images.ts");
    const inventory = compiler.writeSdkModule(module);
    assert.equal(inventory.size, 1);
    assert.equal(
      compiler.writeSdkModule(
        resolve(generatedDirectory, "native/selected.ts"),
        new Set([relative(root, files[1])]),
      ).size,
      1,
      "SDK filtering must accept Metro's selected density-module identity",
    );
    assert.match(
      readFileSync(module, "utf8"),
      /import \* as image0 from "\.\.\/assets\/asset-[a-f0-9]{24}\.png"/,
    );
    await assert.rejects(
      () => packageRokuMetroAsset({ ...raw, scales: [1, 1] }, options),
      /Review the Metro/,
    );
    await assert.rejects(
      () => packageRokuMetroAsset({ ...raw, width: 99 }, options),
      /Inconsistent Metro/,
    );
    await assert.rejects(
      () =>
        compiler.restoreMetroAssets([
          { ...prepared, rokuSource: { ...prepared.rokuSource, width: 99 } },
        ]),
      /Cached Roku raster changed/,
    );
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("embedded values keep exact authored strings and ignore comments while preparing dependencies", async () => {
  const generatedDirectory = mkdtempSync(resolve(tmpdir(), "roku-raster-embedded-"));
  try {
    const compiler = createRokuImageAssets({ root, generatedDirectory });
    const uri = `data:image/png;base64,${(await image(2, 3, "red")).toString("base64")}`;
    const original = `export const values=[${JSON.stringify(uri)},'${uri}',\`${uri}\`];\nexport const node=<Image source="${uri}"/>;`;
    const prepared = await compiler.prepareEmbeddedSource(
      resolve(root, "src/fixture.tsx"),
      original,
      { inline: true },
    );
    assert.ok(prepared.endsWith(original));
    assert.equal(prepared.split("\n").filter((line) => line.startsWith("import ")).length, 1);
    assert.equal(compiler.inventory().size, 1);
    const comment = `// ${JSON.stringify(uri)}\nexport const x=1;`;
    assert.equal(await compiler.prepareEmbeddedSource("comment.ts", comment), comment);
    assert.equal(
      await compiler.prepareEmbeddedSource("plain.ts", "export const x=1;"),
      "export const x=1;",
    );
    const prefix = 'export const accepts=source=>source.startsWith("data:image/");';
    assert.equal(await compiler.prepareEmbeddedSource("prefix.ts", prefix), prefix);
    const directive = await compiler.prepareEmbeddedSource(
      "directive.ts",
      `"use client";\nexport const image='${uri}';`,
      { inline: true },
    );
    assert.ok(directive.startsWith('"use client";'));
    assert.ok(directive.includes(`export const image='${uri}';`));
    const config = compiler.metroConfiguration();
    assert.ok(readFileSync(config.assetPlugins[0], "utf8").includes("packageRokuMetroAsset"));
    assert.match(readFileSync(config.assetRegistryPath, "utf8"), /registerAsset/);
    await assert.rejects(
      () =>
        compiler.prepareEmbeddedSource("bad.ts", 'export const x="data:image/png;base64,garbage"'),
      /Invalid embedded|Input buffer/,
    );
    await assert.rejects(
      () => compiler.prepareEmbeddedSource("bad.ts", 'export const x="data:image/svg+xml,<svg/>"'),
      /Unsupported embedded/,
    );
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("embedded image preparation preserves dynamic URI prefixes and rejects complete unsupported images", async () => {
  const generatedDirectory = mkdtempSync(resolve(tmpdir(), "roku-raster-prefix-"));
  try {
    const compiler = createRokuImageAssets({ root, generatedDirectory });
    const source = [
      'export const accepts=value=>value.startsWith("data:image/");',
      'export const png=payload=>"data:image/png;base64,"+payload;',
      "export const gif=payload=>'data:image/gif;base64,'+payload;",
      "export const svg=payload=>`data:image/svg+xml,`+payload;",
    ].join("\n");
    for (const inline of [false, true])
      assert.equal(
        await compiler.prepareEmbeddedSource("constructors.mjs", source, { inline }),
        source,
      );
    assert.equal(compiler.inventory().size, 0);
    await assert.rejects(
      () =>
        compiler.prepareEmbeddedSource(
          "complete-gif.mjs",
          'export const image="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";',
        ),
      /Unsupported embedded/,
    );
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("esbuild resolves the original embedded value to its packaged Poster and retires the mounted image", async () => {
  mkdirSync(resolve(root, ".local"), { recursive: true });
  const generatedDirectory = mkdtempSync(resolve(root, ".local/roku-raster-esbuild-"));
  try {
    const compiler = createRokuImageAssets({ root, generatedDirectory });
    const png = await image(2, 3, "red");
    const uri = `data:image/png;base64,${png.toString("base64")}`;
    writeFileSync(resolve(generatedDirectory, "picture.png"), png);
    const entry = resolve(generatedDirectory, "entry.tsx"),
      outfile = resolve(generatedDirectory, "application.mjs");
    writeFileSync(
      entry,
      `
      import {createElement} from "react";
      import {createNativeRoot} from "react-native-roku";
      import {RecordingSceneGraph} from "react-native-roku/testing";
      import {Image} from "react-native-roku/image";
      import raster from "./picture.png";
      const authored='${uri}';
      type AuthoredURI='${uri}';
      const values=["${uri}",'${uri}',\`${uri}\`];
      const keyed={"${uri}":42};
      const Artwork=()=> <Image source="${uri}" style={{width:20,height:20}}/>;
      export function qualify(){
        const scene=new RecordingSceneGraph();
        const baselineNodes=scene.nodes.size;
        const root=createNativeRoot(scene,{viewport:{width:800,height:600},text:{prepare(){},metrics:()=>({lineHeight:20,width:()=>10})}});
        root.render(createElement(Artwork));
        const poster=[...scene.nodes.values()].find(node=>node.type==="poster");
        const result={authored,values,keys:Object.keys(keyed),raster,uri:poster?.fields.uri};
        root.unmount();
        return {...result,listeners:scene.listenerCount,nodes:scene.nodes.size,baselineNodes};
      }
    `,
    );
    await build({
      absWorkingDir: root,
      nodePaths: [resolve(root, "node_modules")],
      entryPoints: [entry],
      outfile,
      bundle: true,
      format: "esm",
      platform: "neutral",
      target: "es2021",
      jsx: "automatic",
      define: { __DEV__: "false", "process.env.NODE_ENV": '"production"' },
      plugins: [compiler.esbuildPlugin(), rokuPlugin({ root, generatedDirectory })],
    });
    const module = await import(pathToFileURL(outfile).href);
    const result = module.qualify();
    assert.equal(result.authored, uri);
    assert.deepEqual(result.values, [uri, uri, uri]);
    assert.deepEqual(result.keys, [uri]);
    assert.equal(result.uri, `pkg:/images/asset-${sha(png)}.png`);
    assert.deepEqual(result.raster, { uri: result.uri, width: 2, height: 3 });
    assert.equal(result.listeners, 0);
    assert.equal(result.nodes, result.baselineNodes);
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("caps only stored pixels in both asset paths and preserves logical dimensions", async () => {
  const generatedDirectory = mkdtempSync(resolve(tmpdir(), "roku-downscale-"));
  try {
    const options = { root, generatedDirectory, maxImageDimension: 32 };
    const compiler = createRokuImageAssets(options);
    const input = await image(160, 80, "red", "webp");
    const uri = await compiler.packageImage(input, "cover.webp", "webp");
    assert.equal(uri.width, 160);
    assert.equal(uri.height, 80);
    const meta = await sharp(
      resolve(generatedDirectory, "assets", uri.uri.split("/").at(-1)),
    ).metadata();
    assert.equal(meta.width, 32);
    assert.equal(meta.height, 16);
    const original = resolve(generatedDirectory, "cover.webp");
    writeFileSync(original, input);
    const metro = await packageRokuMetroAsset(
      { type: "webp", name: "cover", files: [original], scales: [1], width: 160, height: 80 },
      options,
    );
    assert.deepEqual(metro.rokuSource, uri);
    const small = await image(12, 4, "blue");
    const prepared = await compiler.packageImage(small, "small.png", "png");
    assert.equal(
      readFileSync(resolve(generatedDirectory, "assets", prepared.uri.split("/").at(-1))).equals(
        small,
      ),
      true,
    );
    assert.throws(
      () => createRokuImageAssets({ ...options, maxImageDimension: -1 }),
      /positive integer/,
    );
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }
});

test("both bundlers draw simple Android vectors and replace unsupported assets once per format", async (t) => {
  const appRoot = mkdtempSync(resolve(tmpdir(), "roku-portable-assets-"));
  t.after(() => rmSync(appRoot, { recursive: true, force: true }));
  const generatedDirectory = resolve(appRoot, "generated");
  const vector = `<?xml version="1.0" encoding="utf-8"?>
    <vector xmlns:android="http://schemas.android.com/apk/res/android"
      android:width="12dp" android:height="8dp" android:viewportWidth="6" android:viewportHeight="4">
      <path android:fillColor="#FFFF0000" android:pathData="M0,0H6V4H0Z" />
    </vector>`;
  const fixtures = {
    "draw.xml": vector,
    "layer.xml": "<layer-list/>",
    "second-layer.xml": "<animated-vector/>",
    "offline.db": "SQLite fixture",
  };
  for (const [name, contents] of Object.entries(fixtures))
    writeFileSync(resolve(appRoot, name), contents);
  const options = { root: appRoot, generatedDirectory };
  const compiler = createRokuImageAssets(options);
  const result = await build({
    stdin: {
      contents: `export default [${Object.keys(fixtures)
        .map((name) => `require("./${name}")`)
        .join(",")}];`,
      resolveDir: appRoot,
    },
    plugins: [compiler.esbuildPlugin()],
    bundle: true,
    write: false,
    logLevel: "silent",
    format: "esm",
  });
  const { default: sources } = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
  );
  assert.equal(sources[0].width, 12);
  assert.equal(sources[0].height, 8);
  const pixels = (asset) =>
    sharp(resolve(generatedDirectory, "assets", asset.uri.split("/").at(-1)))
      .ensureAlpha()
      .raw()
      .toBuffer();
  assert.deepEqual((await pixels(sources[0])).subarray(0, 4), Buffer.from([255, 0, 0, 255]));
  assert.deepEqual(sources[1], sources[2]);
  assert.deepEqual(sources[3], { uri: "", type: "db" });
  assert.deepEqual(await pixels(sources[1]), Buffer.from([0, 0, 0, 0]));
  assert.deepEqual(
    compiler.assetWarnings().map((warning) => warning.match(/\.([a-z]+)\b/)[1]),
    ["db", "xml"],
  );
  for (const [index, name] of Object.keys(fixtures).entries()) {
    const metro = await packageRokuMetroAsset(
      { type: name.split(".").at(-1), name, files: [resolve(appRoot, name)], scales: [1] },
      options,
    );
    assert.deepEqual(metro.rokuSource, sources[index]);
  }
  assert.equal(compiler.assetWarnings().length, 2);
});

test("both bundlers give WAV imports an immutable native sound URI and stage the original bytes for the SDK", async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-wave-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const generatedDirectory = resolve(root, "generated");
  const wav = Buffer.from(
    "524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000",
    "hex",
  );
  const asset = resolve(root, "tap.wav");
  writeFileSync(asset, wav);
  const name = "asset-" + createHash("sha256").update(wav).digest("hex").slice(0, 24) + ".wav";
  const expected = { uri: "pkg:/sounds/" + name, type: "wav" };
  const options = { root, generatedDirectory };
  const compiler = createRokuImageAssets(options);
  const result = await build({
    stdin: { contents: 'export default require("./tap.wav");', resolveDir: root },
    plugins: [compiler.esbuildPlugin()],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
  });
  const esbuildAsset = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
  );
  assert.deepEqual(esbuildAsset.default, expected);
  const descriptor = { type: "wav", name: "tap", scales: [1], files: [asset] };
  const metroAsset = await packageRokuMetroAsset(descriptor, options);
  const { registerAsset } = await import(
    pathToFileURL(compiler.metroConfiguration().assetRegistryPath)
  );
  assert.deepEqual(registerAsset(metroAsset), expected);
  assert.throws(() =>
    registerAsset({ rokuSource: { ...expected, uri: "https://example.invalid/tap.wav" } }),
  );
  rmSync(resolve(generatedDirectory, "asset-metadata"), { recursive: true });
  await compiler.restoreMetroAssets([metroAsset]);
  const module = resolve(generatedDirectory, "resources.ts");
  assert.deepEqual(
    [...compiler.writeSdkModule(module, undefined, { includeSounds: true })],
    [[name, { source: "tap.wav", type: "wav" }]],
  );
  assert.equal(compiler.inventory().size, 0);
  assert.equal(compiler.writeSdkModule(module).size, 0);
  assert.match(readFileSync(module, "utf8"), /import sound0 from ".*\.wav";/);
  assert.deepEqual(readFileSync(resolve(generatedDirectory, "assets", name)), wav);
});

test("ordinary MP4 imports stage only the used video bytes under the channel package", async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-video-assets-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const generatedDirectory = resolve(root, "generated");
  const packageDirectory = resolve(root, "pkg");
  const bytes = Buffer.from("00000014667479706d703432000000006d703432", "hex");
  const name = "asset-" + sha(bytes) + ".mp4";
  const expected = { uri: "pkg:/videos/rnr-assets/" + name, type: "mp4" };
  const asset = resolve(root, "clip.mp4");
  writeFileSync(asset, bytes);
  const compiler = createRokuImageAssets({ root, generatedDirectory });
  const result = await build({
    absWorkingDir: root,
    stdin: { contents: 'export default require("./clip.mp4");', resolveDir: root },
    write: false,
    bundle: true,
    format: "esm",
    plugins: [compiler.esbuildPlugin()],
    metafile: true,
  });
  assert.ok(Object.hasOwn(result.metafile.inputs, "clip.mp4"));
  const bundled = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64")
  );
  assert.deepEqual(bundled.default, expected);
  const descriptor = { type: "mp4", name: "clip", scales: [1], files: [asset] };
  const prepared = await packageRokuMetroAsset(descriptor, { root, generatedDirectory });
  assert.deepEqual(prepared.rokuSource, expected);
  const config = compiler.metroConfiguration();
  const { registerAsset } = await import(pathToFileURL(config.assetRegistryPath).href);
  assert.deepEqual(registerAsset(prepared), expected);
  assert.throws(() =>
    registerAsset({ rokuSource: { ...expected, uri: "https://fixture.invalid/clip.mp4" } }),
  );
  const used = new Set(["clip.mp4"]);
  assert.deepEqual(
    [...compiler.writeVideoAssets(packageDirectory, used)],
    [[name, { source: "clip.mp4", type: "mp4" }]],
  );
  const target = resolve(packageDirectory, "videos/rnr-assets", name);
  assert.deepEqual(readFileSync(target), bytes);
  const sdk = resolve(generatedDirectory, "sdk-assets.ts");
  assert.equal(compiler.writeSdkModule(sdk, used, { includeSounds: true }).size, 0);
  assert.doesNotMatch(readFileSync(sdk, "utf8"), /\.mp4/);
  assert.equal(compiler.writeVideoAssets(packageDirectory, new Set()).size, 0);
  assert.throws(() => readFileSync(target), { code: "ENOENT" });
});

test("MP3 imports in both frontend paths retain the original bytes in the SDK package", async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-mp3-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const generatedDirectory = resolve(root, "generated");
  const packageDirectory = resolve(root, "pkg");
  const file = resolve(root, "music.mp3");
  const bytes = Buffer.from("49443304000000000000fffb9064", "hex");
  writeFileSync(file, bytes);
  const name = "asset-" + sha(bytes) + ".mp3";
  const expected = { uri: "pkg:/audio/rnr-assets/" + name, type: "mp3" };
  const options = { root, generatedDirectory };
  const compiler = createRokuImageAssets(options);
  const bundled = await build({
    absWorkingDir: root,
    stdin: { contents: 'export default require("./music.mp3");', resolveDir: root },
    plugins: [compiler.esbuildPlugin()],
    bundle: true,
    write: false,
    format: "esm",
    logLevel: "silent",
  });
  const esbuild = await import(
    "data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].contents).toString("base64")
  );
  assert.deepEqual(esbuild.default, expected);
  const fromMetro = await packageRokuMetroAsset(
    { type: "mp3", name: "music", files: [file], scales: [1] },
    options,
  );
  const { registerAsset } = await import(
    pathToFileURL(compiler.metroConfiguration().assetRegistryPath)
  );
  assert.deepEqual(registerAsset(fromMetro), expected);
  assert.throws(() =>
    registerAsset({ rokuSource: { ...expected, uri: expected.uri.replace(".mp3", ".mp4") } }),
  );
  rmSync(resolve(generatedDirectory, "asset-metadata"), { recursive: true });
  await compiler.restoreMetroAssets([fromMetro]);
  const resources = resolve(generatedDirectory, "resources.ts");
  assert.equal(compiler.writeSdkModule(resources, undefined, { includeSounds: true }).size, 0);
  assert.doesNotMatch(readFileSync(resources, "utf8"), /\.mp3/);
  const used = new Set(["music.mp3"]);
  assert.deepEqual(
    [...compiler.writeAudioAssets(packageDirectory, used)],
    [[name, { source: "music.mp3", type: "mp3" }]],
  );
  const staged = resolve(packageDirectory, "audio/rnr-assets", name);
  assert.deepEqual(readFileSync(staged), bytes);
  assert.equal(compiler.writeAudioAssets(packageDirectory, new Set()).size, 0);
  assert.throws(() => readFileSync(staged), { code: "ENOENT" });
});

test("esbuild packages a Babel-aliased raster without a 1x file at logical size", async (t) => {
  const app = mkdtempSync(resolve(tmpdir(), "roku-raster-alias-"));
  t.after(() => rmSync(app, { force: true, recursive: true }));
  const files = [
    "node_modules/babel-plugin-module-resolver/index.js",
    "package.json",
    "babel.config.cjs",
    "src/app.js",
    "resources/art/logo@2x.png",
    "resources/art/logo@3x.png",
  ];
  const low = await image(8, 12, "red"),
    high = await image(12, 18, "blue");
  const contents = [
    `module.exports = () => ({
      visitor: {
        ImportDeclaration(path, state) {
          const [alias, target] = Object.entries(state.opts.alias)[0];
          const source = path.node.source;
          if (source.value.startsWith(alias + "/")) {
            const { relative, dirname, resolve } = require("node:path");
            source.value = relative(dirname(state.filename), resolve(state.cwd, source.value.replace(alias, target)));
          }
        }
      }
    });`,
    '{"name":"raster-alias"}',
    'module.exports = { plugins: [["module-resolver", { alias: { art: "./resources/art" } }]] };',
    'import logo from "art/logo.png"; export default logo;',
    low,
    high,
  ];
  for (const [index, file] of files.entries()) {
    const path = resolve(app, file);
    mkdirSync(resolve(path, ".."), { recursive: true });
    writeFileSync(path, contents[index]);
  }
  const bytes = await image(1, 1, "black");
  const generatedDirectory = resolve(app, ".roku");
  const images = createRokuImageAssets({ root: app, generatedDirectory });
  const output = resolve(app, "out.mjs");
  const bundle = () =>
    build({
      absWorkingDir: app,
      entryPoints: ["src/app.js"],
      bundle: true,
      format: "esm",
      outfile: output,
      metafile: true,
      logLevel: "silent",
      plugins: [images.esbuildPlugin()],
    });
  const result = await bundle();
  const { default: logo } = await import(pathToFileURL(output));
  assert.deepEqual(logo, { uri: `pkg:/images/asset-${sha(low)}.png`, width: 4, height: 6 });
  const inputs = new Set(Object.keys(result.metafile.inputs));
  assert.equal(
    images.inventory(inputs).size,
    1,
    JSON.stringify({ inputs: [...inputs], actual: [...images.inventory()] }),
  );

  writeFileSync(resolve(app, "resources/art/logo.png"), bytes);
  await bundle();
  const { default: exact } = await import(pathToFileURL(output) + "?exact");
  assert.deepEqual(exact, { uri: `pkg:/images/asset-${sha(bytes)}.png`, width: 1, height: 1 });
});

test("esbuild resolves a package raster when the image and platform plugins are both active", async (t) => {
  const app = mkdtempSync(resolve(tmpdir(), "roku-package-raster-"));
  t.after(() => rmSync(app, { force: true, recursive: true }));
  const bytes = await image(3, 5, "red");
  const imagePackage = resolve(app, "node_modules/published-art");
  mkdirSync(imagePackage, { recursive: true });
  writeFileSync(resolve(app, "package.json"), '{"name":"app"}');
  writeFileSync(resolve(imagePackage, "package.json"), '{"name":"published-art"}');
  writeFileSync(resolve(imagePackage, "icon.png"), bytes);
  writeFileSync(
    resolve(app, "app.js"),
    'import icon from "published-art/icon.png"; export default icon;',
  );
  const generatedDirectory = resolve(app, ".roku");
  const images = createRokuImageAssets({ root: app, generatedDirectory });
  const output = resolve(app, "out.mjs");
  let attempts = 0;
  await build({
    absWorkingDir: app,
    entryPoints: ["app.js"],
    bundle: true,
    format: "esm",
    outfile: output,
    logLevel: "silent",
    plugins: [
      {
        name: "bound-raster-resolution",
        setup(builder) {
          builder.onResolve({ filter: /^published-art\/icon\.png$/ }, () => {
            assert.ok(++attempts <= 6, "Image and platform resolution must terminate");
          });
        },
      },
      images.esbuildPlugin(),
      rokuPlugin({ root: app, generatedDirectory }),
    ],
  });
  assert.ok(attempts <= 6, `Package raster resolved ${attempts} times`);
  const { default: icon } = await import(pathToFileURL(output));
  assert.deepEqual(icon, { uri: `pkg:/images/asset-${sha(bytes)}.png`, width: 3, height: 5 });
});

test("an explicit @1x image takes precedence over a full-size fallback in a density set", async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "roku-density-fallback-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = ["icon.png", "icon@1x.png", "icon@2x.png"].map((name) => resolve(dir, name));
  const high = await image(8, 12, "blue"),
    low = await image(4, 6, "red");
  writeFileSync(files[0], high);
  writeFileSync(files[1], low);
  writeFileSync(files[2], high);
  const options = { root: dir, generatedDirectory: resolve(dir, "out"), scale: 1 };
  for (const paths of [files, [files[1], files[0], files[2]]]) {
    const data = {
      type: "png",
      name: "icon",
      files: paths,
      scales: [1, 1, 2],
      width: 8,
      height: 12,
    };
    const result = await packageRokuMetroAsset(data, options);
    assert.deepEqual(result.rokuSource, {
      uri: `pkg:/images/asset-${sha(low)}.png`,
      width: 4,
      height: 6,
    });
    await createRokuImageAssets(options).restoreMetroAssets([result]);
  }
  const output = await build({
    stdin: {
      contents: 'import icon from "./icon.png";console.log(icon)',
      resolveDir: dir,
      sourcefile: "main.js",
    },
    write: false,
    bundle: true,
    plugins: [createRokuImageAssets(options).esbuildPlugin()],
  });
  assert.ok(output.outputFiles[0].text.includes(sha(low)));
});
