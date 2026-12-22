import type { Plugin } from "esbuild";
export declare function rokuPlugin(options?: {
  root?: string;
  library?: import("./project.mjs").LibraryBindings["library"];
  generatedDirectory?: string;
}): Plugin;
