const { createHash, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { basename, dirname, extname, isAbsolute, relative, resolve, sep } = require("node:path");
const { toolchainRequire } = require("./toolchain.cjs");
const { resolveBabelAssetAlias } = require("./babelAssetAliases.cjs");
const { builtinResolution } = require("./esbuildResolution.cjs");
const { androidDrawableSvg } = require("./androidDrawable.cjs");

const rasterExtension = /\.(png|jpe?g|webp)$/i;
const extraImageExtension = /\.(?:avif|bmp|gif|heic|ktx|psd|svg|tiff?|xml)$/i;
const importAssetExtension =
  /\.(?:avif|bmp|gif|heic|ktx|jpe?g|png|psd|svg|tiff?|webp|xml|aac|aiff|caf|db|html|m4a|m4v|mov|mpe?g|pdf|webm|woff2?|ya?ml|zip)$/i;
const densitySuffix = /@(\d+(?:\.\d+)?)x$/;
function rasterDensity(file) {
  return Number(densitySuffix.exec(basename(file, extname(file)))?.[1]) || 1;
}
function pickDensity(variants, scale) {
  const ordered = variants.sort((first, second) => first.scale - second.scale);
  return ordered.find((variant) => variant.scale >= scale) ?? ordered.at(-1);
}
function explicitUnit(file) {
  const ext = extname(file);
  return file.slice(0, -ext.length) + "@1x" + ext;
}
function rasterVariant(file, scale) {
  if (existsSync(file) && !(rasterExtension.test(file) && existsSync(explicitUnit(file))))
    return file;
  const directory = dirname(file);
  const extension = extname(file);
  const stem = basename(file, extension);
  if (densitySuffix.test(stem) || !existsSync(directory)) return undefined;
  const variants = readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isFile() || !entry.name.startsWith(stem + "@") || extname(entry.name) !== extension)
      return [];
    const suffix = basename(entry.name, extension).slice(stem.length);
    const density = Number(densitySuffix.exec(suffix)?.[1]);
    return density > 0 ? [{ path: resolve(directory, entry.name), scale: density }] : [];
  });
  return pickDensity(variants, scale)?.path;
}

const sha = (value) => createHash("sha256").update(value).digest("hex");
const slash = (path) => path.split(sep).join("/");
function write(path, contents) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, contents);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}
function settings(options) {
  if (typeof options?.generatedDirectory !== "string" || !options.generatedDirectory)
    throw Error("Roku image assets require an owned generatedDirectory");
  const root = resolve(options.root ?? process.cwd());
  const scale = options.scale ?? 1;
  if (!(Number.isFinite(scale) && scale > 0)) throw Error("Roku image scale must be positive");
  const maxImageDimension = options.maxImageDimension;
  if (
    maxImageDimension !== undefined &&
    (!Number.isSafeInteger(maxImageDimension) || maxImageDimension < 1)
  )
    throw Error("maxImageDimension must be a positive integer");
  return {
    root,
    generatedDirectory: resolve(root, options.generatedDirectory),
    scale,
    maxImageDimension,
  };
}
function recordAsset(generatedDirectory, record) {
  write(
    resolve(
      generatedDirectory,
      "asset-metadata",
      `${record.name}-${sha(record.source).slice(0, 24)}.json`,
    ),
    JSON.stringify(record) + "\n",
  );
}

const streamAssetDirectories = Object.freeze({
  mp3: "audio/rnr-assets",
  mp4: "videos/rnr-assets",
});

/** Name media by content so packages can import same-named files independently. */
function packageMedia(file, type, root, generatedDirectory) {
  const bytes = readFileSync(file);
  const name = `asset-${sha(bytes).slice(0, 24)}.${type}`;
  const output = resolve(generatedDirectory, "assets", name);
  if (!existsSync(output) || !readFileSync(output).equals(bytes)) write(output, bytes);
  recordAsset(generatedDirectory, { name, source: slash(relative(root, file)), type });
  const directory = type === "wav" ? "sounds" : streamAssetDirectories[type];
  return { uri: `pkg:/${directory}/${name}`, type };
}

/** Shared raster preparation for esbuild, Metro workers and cache-hit builds. */
exports.createRokuImageAssets = function createRokuImageAssets(options) {
  const { root, generatedDirectory, scale, maxImageDimension } = settings(options);
  let sharp;
  const metadataDirectory = resolve(generatedDirectory, "asset-metadata");
  if (options.reset) rmSync(metadataDirectory, { recursive: true, force: true });
  function rasterTool() {
    return (sharp ??= toolchainRequire(root, "@roku-sdk/tooling")("sharp"));
  }
  async function packageImage(content, source, extension) {
    extension = extension.toLowerCase();
    if (!["png", "jpg", "jpeg", "webp"].includes(extension))
      throw Error(`Unsupported Roku raster asset: ${source}`);
    if (typeof source !== "string" || !source)
      throw Error("Roku raster assets require source identity");
    const originalMetadata = await rasterTool()(content).metadata();
    if ((originalMetadata.pages ?? 1) !== 1)
      throw Error(`Roku raster needs a single static image: ${source}`);
    const { width, height } = originalMetadata;
    if (!(width > 0 && height > 0)) throw Error(`Roku raster needs dimensions: ${source}`);
    const resize = maxImageDimension !== undefined && Math.max(width, height) > maxImageDimension;
    let raster = content;
    if (resize || extension === "webp") {
      let pipeline = rasterTool()(content);
      if (resize)
        pipeline = pipeline.resize({
          width: maxImageDimension,
          height: maxImageDimension,
          fit: "inside",
          withoutEnlargement: true,
        });
      if (extension === "webp") pipeline = pipeline.png();
      raster = await pipeline.toBuffer();
    }
    const suffix = extension === "webp" ? "png" : extension === "jpeg" ? "jpg" : extension;
    const name = `asset-${sha(raster).slice(0, 24)}.${suffix}`;
    // Source dimensions belong to RN layout, even when the channel stores fewer pixels.
    const output = resolve(generatedDirectory, "assets", name);
    if (!existsSync(output) || !readFileSync(output).equals(raster)) write(output, raster);
    recordAsset(generatedDirectory, { name, source, width, height });
    return { uri: `pkg:/images/${name}`, width, height };
  }
  function unsupportedAsset(source, type, image) {
    write(
      resolve(metadataDirectory, sha(source).slice(0, 24) + ".unsupported"),
      JSON.stringify({ source, type, image }),
    );
  }
  function assetWarnings(used) {
    if (!existsSync(metadataDirectory)) return [];
    const formats = new Map();
    for (const name of readdirSync(metadataDirectory).sort()) {
      if (!name.endsWith(".unsupported")) continue;
      const { source, type, image } = JSON.parse(readFileSync(resolve(metadataDirectory, name)));
      if (used && !used.has(source)) continue;
      formats.set(type, image);
    }
    return [...formats]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([type, image]) =>
          `Roku cannot display or load some .${type} assets. Using ${image ? "transparent images" : "unavailable asset descriptors"} instead.`,
      );
  }
  async function packageImportedAsset(file, source, width, height) {
    const extension = extname(file).slice(1).toLowerCase();
    if (rasterExtension.test(file)) return packageImage(readFileSync(file), source, extension);
    const image = extraImageExtension.test(file);
    if (image) {
      const content = readFileSync(file);
      const input = extension === "xml" ? androidDrawableSvg(content) : content;
      // SVG files may reference external resources. Only rasterize the SVG generated above.
      if (input && extension !== "svg") {
        try {
          const raster = rasterTool()(input);
          if (((await raster.metadata()).pages ?? 1) === 1)
            return await packageImage(await raster.png().toBuffer(), source, "png");
        } catch {
          // The file is a valid import even when the installed decoder cannot display it.
        }
      }
    }
    unsupportedAsset(source, extension, image);
    if (!image) return { uri: "", type: extension };
    const transparent = await rasterTool()({
      create: { width: 1, height: 1, channels: 4, background: "#00000000" },
    })
      .png()
      .toBuffer();
    const placeholder = await packageImage(transparent, source, "png");
    return { ...placeholder, width: width ?? 1, height: height ?? 1 };
  }
  async function prepareEmbeddedSource(path, original, { inline = false } = {}) {
    if (resolve(root, path).startsWith(resolve(generatedDirectory, "embedded-images") + sep))
      return original;
    if (!original.includes("data:image/")) return original;
    const ts = require("@typescript/typescript6");
    const parsed = ts.createSourceFile(
      path,
      original,
      ts.ScriptTarget.Latest,
      true,
      /\.[jt]sx$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const literals = new Set();
    const occurrences = [];
    function visit(node) {
      if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
        return;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const parent = node.parent;
        if (
          ts.isTaggedTemplateExpression(parent) ||
          (ts.isExpressionStatement(parent) && parent.expression === node) ||
          ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
            parent.moduleSpecifier === node)
        )
          return;
        // Libraries may concatenate a MIME prefix with a runtime payload.
        // Only complete literals can become packaged build-time images.
        if (/^data:image\/[^,]+,[\s\S]+$/.test(node.text)) {
          literals.add(node.text);
          occurrences.push(node);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(parsed);
    const registrations = [];
    const dependencies = new Map();
    let alias = "__rokuRegisterPackagedImage";
    while (original.includes(alias)) alias += "_";
    for (const literal of literals) {
      const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(literal);
      if (!match) throw Error(`Unsupported embedded Roku raster in ${path}`);
      const content = Buffer.from(match[2], "base64");
      if (content.toString("base64").replace(/=+$/, "") !== match[2].replace(/=+$/, ""))
        throw Error(`Invalid embedded Roku raster in ${path}`);
      const asset = await packageImage(
        content,
        `${slash(relative(root, path))}#embedded`,
        match[1],
      );
      registrations.push(`${alias}(${JSON.stringify(literal)},${JSON.stringify(asset.uri)});`);
      if (!inline) {
        const dependency = resolve(
          generatedDirectory,
          "embedded-images",
          `${asset.uri.split("/").at(-1)}-${sha(literal).slice(0, 24)}.mjs`,
        );
        write(
          dependency,
          `import {registerPackagedImage} from "react-native-roku/image";\nexport const source=registerPackagedImage(${JSON.stringify(literal)},${JSON.stringify(asset.uri)});\n`,
        );
        dependencies.set(literal, dependency);
      }
    }
    // Preserve every authored value, including schema-validated strings and
    // JSX attributes. Static imports register the mapping before evaluation.
    if (!registrations.length) return original;
    if (!inline) {
      let result = original;
      for (const node of occurrences.sort((a, b) => b.getStart(parsed) - a.getStart(parsed))) {
        let replacement = `require(${JSON.stringify(dependencies.get(node.text))}).source`;
        if (ts.isJsxAttribute(node.parent)) replacement = `{${replacement}}`;
        else if (node.parent.name === node) replacement = `[${replacement}]`;
        result = result.slice(0, node.getStart(parsed)) + replacement + result.slice(node.end);
      }
      return result;
    }
    let insert = original.startsWith("#!") ? original.indexOf("\n") + 1 : 0;
    for (const statement of parsed.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
      insert = statement.end;
    }
    const prefix =
      `\nimport {registerPackagedImage as ${alias}} from "react-native-roku/image";\n` +
      registrations.join("\n") +
      "\n";
    return original.slice(0, insert) + prefix + original.slice(insert);
  }
  function resourceInventory(used) {
    const assets = new Map();
    if (!existsSync(metadataDirectory)) return assets;
    for (const name of readdirSync(metadataDirectory).sort()) {
      if (!name.endsWith(".json")) continue;
      const record = JSON.parse(readFileSync(resolve(metadataDirectory, name)));
      if (used && !used.has(record.source.replace(/#embedded$/, ""))) continue;
      const old = assets.get(record.name);
      if (!old || record.source < old.source)
        assets.set(record.name, {
          source: record.source,
          ...(record.type ? { type: record.type } : { width: record.width, height: record.height }),
        });
    }
    return new Map([...assets].sort(([a], [b]) => a.localeCompare(b)));
  }
  function imagesOnly(resources) {
    return new Map([...resources].filter(([, record]) => !record.type));
  }
  function inventory(used) {
    return imagesOnly(resourceInventory(used));
  }
  async function restoreMetroAssets(descriptors) {
    if (!Array.isArray(descriptors))
      throw Error("Roku image preparation needs Metro asset descriptors");
    for (const descriptor of descriptors) {
      const prepared = await exports.packageRokuMetroAsset(descriptor, {
        root,
        generatedDirectory,
        scale,
        maxImageDimension,
      });
      if (
        descriptor.rokuSource &&
        JSON.stringify(descriptor.rokuSource) !== JSON.stringify(prepared.rokuSource)
      )
        throw Error(`Cached Roku raster changed during preparation: ${descriptor.name}`);
    }
  }
  function metroConfiguration() {
    const plugin = resolve(generatedDirectory, "image-asset-plugin.cjs");
    const registry = resolve(generatedDirectory, "image-asset-registry.mjs");
    write(
      plugin,
      `module.exports=data=>require(${JSON.stringify(__filename)}).packageRokuMetroAsset(data,${JSON.stringify({ root, generatedDirectory, scale, maxImageDimension })});\n`,
    );
    write(
      registry,
      'export function registerAsset(data){const source=data.rokuSource;if(source&&source.font===true&&typeof source.uri==="string")return{uri:source.uri,type:source.type};if(source?.type==="wav"&&/^pkg:\\/sounds\\/asset-[a-f0-9]{24}\\.wav$/.test(source.uri))return source;if(source?.type==="mp3"&&/^pkg:[/]audio[/]rnr-assets[/]asset-[a-f0-9]{24}[.]mp3$/.test(source.uri))return source;if(source?.type==="mp4"&&/^pkg:[/]videos[/]rnr-assets[/]asset-[a-f0-9]{24}[.]mp4$/.test(source.uri))return source;if(source?.uri===""&&typeof source.type==="string")return source;if(!source||!/^pkg:\\/images\\/asset-[a-f0-9]{24}\\.(png|jpe?g)$/.test(source.uri))throw Error("Unprepared Roku raster asset");return source;}\n',
    );
    return { assetPlugins: [plugin], assetRegistryPath: registry };
  }
  function writeStreamAssets(packageDirectory, used, type) {
    const directory = resolve(packageDirectory, streamAssetDirectories[type]);
    const assets = new Map([...resourceInventory(used)].filter(([, asset]) => asset.type === type));
    const generatedName = new RegExp("^asset-[a-f0-9]{24}[.]" + type + "$");
    if (existsSync(directory))
      for (const name of readdirSync(directory))
        if (generatedName.test(name) && !assets.has(name))
          rmSync(resolve(directory, name), { force: true });
    for (const name of assets.keys())
      write(resolve(directory, name), readFileSync(resolve(generatedDirectory, "assets", name)));
    return assets;
  }
  function writeSdkModule(path, used, { includeSounds = false } = {}) {
    const assets = new Map(
      [...resourceInventory(used)].filter(
        ([, asset]) => !Object.hasOwn(streamAssetDirectories, asset.type),
      ),
    );
    write(
      path,
      [...assets.keys()]
        .map((name, i) => {
          const specifier = slash(
            relative(dirname(path), resolve(generatedDirectory, "assets", name)),
          );
          const from = JSON.stringify(specifier.startsWith(".") ? specifier : "./" + specifier);
          return name.endsWith(".wav")
            ? `import sound${i} from ${from};`
            : `import * as image${i} from ${from};`;
        })
        .join("\n") +
        `\nexport const staticAssets:readonly {readonly uri:string}[]=[${[...assets.keys()].map((name, i) => (name.endsWith(".wav") ? `{uri:sound${i}}` : `image${i}`)).join(",")}];\n`,
    );
    return includeSounds ? assets : imagesOnly(assets);
  }
  function esbuildPlugin() {
    const sourceRoot = realpathSync(root);
    return {
      name: "react-native-roku-images",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, (args) => {
          const embedded = resolve(generatedDirectory, "embedded-images") + sep;
          if (args.path.startsWith(embedded)) return { path: args.path };
          if (args.importer.startsWith(embedded) && args.path === "react-native-roku/image")
            return { path: createRequire(resolve(root, "package.json")).resolve(args.path) };
        });
        builder.onResolve({ filter: importAssetExtension }, async (args) => {
          if (!args.importer) return undefined;
          if (args.path.startsWith(".") || isAbsolute(args.path)) {
            const file = resolve(args.resolveDir, args.path);
            const variant = rasterVariant(file, scale);
            if (variant === file) return undefined;
            return variant
              ? { path: realpathSync(variant), watchDirs: [dirname(file)] }
              : undefined;
          }
          if (args.pluginData === builtinResolution) return undefined;
          const standard = await builder.resolve(args.path, {
            importer: args.importer,
            namespace: args.namespace,
            resolveDir: args.resolveDir,
            kind: args.kind,
            pluginData: builtinResolution,
          });
          if (!standard.errors.length) return undefined;
          const alias = resolveBabelAssetAlias(root, args.importer, args.path);
          const variant = alias && rasterVariant(alias.path, scale);
          if (variant)
            return {
              path: variant,
              watchFiles: alias.watchFiles,
              watchDirs: [dirname(alias.path)],
            };
        });
        builder.onLoad({ filter: /\.(?:wav|mp3|mp4)$/i }, ({ path }) => ({
          loader: "json",
          contents: JSON.stringify(
            packageMedia(path, path.split(".").at(-1).toLowerCase(), root, generatedDirectory),
          ),
        }));
        builder.onLoad({ filter: importAssetExtension }, async ({ path }) => {
          const source = await packageImportedAsset(path, slash(relative(sourceRoot, path)));
          if ("type" in source) return { loader: "json", contents: JSON.stringify(source) };
          const density = rasterDensity(path);
          return {
            loader: "json",
            contents: JSON.stringify({
              ...source,
              width: source.width / density,
              height: source.height / density,
            }),
          };
        });
        builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async ({ path }) => {
          const original = readFileSync(path, "utf8");
          if (!original.includes("data:image/")) return undefined;
          const contents = await prepareEmbeddedSource(path, original);
          if (contents === original) return undefined;
          return {
            contents,
            loader: /\.tsx?$/.test(path) ? (path.endsWith("x") ? "tsx" : "ts") : "jsx",
          };
        });
      },
    };
  }
  return {
    packageImage,
    packageImportedAsset,
    assetWarnings,
    prepareEmbeddedSource,
    inventory,
    restoreMetroAssets,
    metroConfiguration,
    writeSdkModule,
    writeAudioAssets: (directory, used) => writeStreamAssets(directory, used, "mp3"),
    writeVideoAssets: (directory, used) => writeStreamAssets(directory, used, "mp4"),
    esbuildPlugin,
  };
};

/** Metro assetPlugin: choose the first adequate density, or the largest. */
exports.packageRokuMetroAsset = async function packageRokuMetroAsset(data, options) {
  const normalized = settings(options);
  const type = data.type?.toLowerCase();
  if ((type === "wav" || Object.hasOwn(streamAssetDirectories, type)) && data.files?.length === 1)
    return {
      ...data,
      rokuSource: packageMedia(data.files[0], type, normalized.root, normalized.generatedDirectory),
    };
  // A font file is not packaged here: the build packages the fonts icon libraries use
  // (build/iconFonts.mjs). The module describes the file, as the esbuild loader does.
  if (/^(?:ttf|otf)$/i.test(data.type) && Array.isArray(data.files) && data.files.length)
    return {
      ...data,
      rokuSource: {
        font: true,
        uri: slash(relative(normalized.root, data.files[0])),
        type: data.type.toLowerCase(),
      },
    };
  if (
    !Array.isArray(data.files) ||
    !data.files.length ||
    !Array.isArray(data.scales) ||
    data.files.length !== data.scales.length ||
    data.files.some((path) => typeof path !== "string") ||
    data.scales.some((value) => !Number.isFinite(value) || value <= 0)
  )
    throw Error("Review the Metro raster descriptor");
  if (data.files.some((file) => extname(file).slice(1).toLowerCase() !== type))
    throw Error(`Unsupported Roku raster asset: ${data.files[0]}`);
  // Some packages (including React Navigation) ship icon.png as a copy of
  // the largest density alongside icon@1x.png. Metro calls both 1x and
  // measures whichever comes first. Prefer the explicit set in either order.
  let variants = data.scales.map((scale, index) => ({ scale, path: data.files[index] }));
  if (new Set(data.scales).size !== variants.length) {
    const units = variants.filter((item) => item.scale === 1);
    const fallback = units.find((item) =>
      units.some((other) => other.path === explicitUnit(item.path)),
    );
    if (!fallback || units.length !== 2 || new Set(data.scales).size !== variants.length - 1)
      throw Error("Review the Metro raster descriptor");
    variants = variants.filter((item) => item !== fallback);
    data = { ...data, width: undefined, height: undefined };
  }
  const selected = pickDensity(variants, normalized.scale);
  const compiler = exports.createRokuImageAssets(normalized);
  const source = await compiler.packageImportedAsset(
    selected.path,
    slash(relative(normalized.root, selected.path)),
    data.width === undefined ? undefined : data.width * selected.scale,
    data.height === undefined ? undefined : data.height * selected.scale,
  );
  if ("type" in source) return { ...data, rokuSource: source };
  const width = data.width ?? source.width / selected.scale;
  const height = data.height ?? source.height / selected.scale;
  if (
    !(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) ||
    Math.abs(width - source.width / selected.scale) > 1e-6 ||
    Math.abs(height - source.height / selected.scale) > 1e-6
  )
    throw Error(`Inconsistent Metro raster dimensions: ${data.name ?? data.files[0]}`);
  // Metro can identify an asset group by any resolved density file. Associate
  // the selected packaged raster with every physical member so SDK emission
  // filtering retains the group even when no 1x source exists.
  for (const path of data.files)
    recordAsset(normalized.generatedDirectory, {
      name: source.uri.split("/").at(-1),
      source: slash(relative(normalized.root, path)),
      width: source.width,
      height: source.height,
    });
  return { ...data, width, height, rokuSource: { ...source, width, height } };
};
