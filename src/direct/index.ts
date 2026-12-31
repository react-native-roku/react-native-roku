export { createDirectRoot, createDirectRoot as createNativeRoot } from "./root";
import type { NativeCommitRoot } from "./engine.types";
import { createRawSceneRoot } from "./rawRoot";

export const createSceneRoot: (...args: Parameters<typeof createRawSceneRoot>) => NativeCommitRoot =
  createRawSceneRoot;
