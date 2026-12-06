import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, resolve } from "node:path";
import { RokuUserError } from "./errors.mjs";
import sdkToolchain from "./toolchain.cjs";

const packageDirectory = "images/rnr-channel";
const slots = {
  icon: {
    hd: ["mm_icon_focus_hd", 290, 218],
    fhd: ["mm_icon_focus_fhd", 540, 405],
  },
  splash: {
    sd: ["splash_screen_sd", 720, 480],
    hd: ["splash_screen_hd", 1280, 720],
    fhd: ["splash_screen_fhd", 1920, 1080],
  },
};

export function channelArtwork(config, path) {
  const assets = [];
  for (const [kind, variants] of Object.entries(slots)) {
    const images = config[kind];
    if (images === undefined) continue;
    if (!images || typeof images !== "object" || Array.isArray(images))
      throw new RokuUserError(`${path}: "${kind}" must map Roku resolutions to image paths.`);
    for (const [resolution, source] of Object.entries(images)) {
      const slot = Object.hasOwn(variants, resolution) ? variants[resolution] : undefined;
      if (!slot) throw new RokuUserError(`${path}: unknown "${kind}" resolution "${resolution}".`);
      const [key, width, height] = slot;
      const label = `roku.config.json ${kind}.${resolution}`;
      const extension = typeof source === "string" ? extname(source).toLowerCase() : "";
      if (![".png", ".jpg", ".jpeg"].includes(extension) || isAbsolute(source))
        throw new RokuUserError(`${label} needs a project-relative PNG or JPEG path.`);
      const format = extension === ".png" ? "png" : "jpeg";
      const file = `${packageDirectory}/${key}.${format === "png" ? "png" : "jpg"}`;
      assets.push({ key, width, height, file, source, format, label });
    }
  }
  return assets;
}

/** Validate every configured image before updating the SDK's static assets. */
export async function stageChannelArtwork(assets, root, destination) {
  const images = await Promise.all(
    assets.map(async ({ source, format, width, height, label, file }) => {
      let bytes, metadata;
      try {
        bytes = readFileSync(resolve(root, source));
        metadata = await sdkToolchain
          .toolchainRequire(
            root,
            "@roku-sdk/tooling",
          )("sharp")(bytes)
          .metadata();
      } catch (error) {
        throw new RokuUserError(`${label} cannot read "${source}": ${error.message}`);
      }
      if (
        metadata.format !== format ||
        metadata.width !== width ||
        metadata.height !== height ||
        (metadata.pages ?? 1) !== 1
      )
        throw new RokuUserError(`${label} expects a static ${width}x${height} ${format} image.`);
      return [resolve(destination, file), bytes];
    }),
  );
  const staged = new Map(images);
  for (const [file, bytes] of staged) {
    if (existsSync(file) && readFileSync(file).equals(bytes)) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  for (const variants of Object.values(slots)) {
    for (const [key] of Object.values(variants)) {
      for (const extension of ["png", "jpg"]) {
        const file = resolve(destination, packageDirectory, `${key}.${extension}`);
        if (!staged.has(file)) rmSync(file, { force: true });
      }
    }
  }
}
