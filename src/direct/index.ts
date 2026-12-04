import type { CreateNativeRoot } from "./engine.types";
import { RokuHostError } from "../scene/sceneGraph.types";

export const createDirectRoot: CreateNativeRoot = createUnavailableRoot;

export { createDirectRoot as createNativeRoot };

// The raw SceneGraph entry shares the selected reconciler in a Roku bundle.
export const createSceneRoot: typeof import("../renderer/SceneRoot").createSceneRoot =
  createUnavailableRoot;

function createUnavailableRoot(): never {
  throw new RokuHostError(
    "DIRECT_COMMIT_PENDING",
    "The direct commit engine is not implemented yet",
  );
}
