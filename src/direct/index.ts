import { RokuHostError } from "../scene/sceneGraph.types";

export { createDirectRoot, createDirectRoot as createNativeRoot } from "./root";

// The raw root's caller-supplied prepareFields protocol still belongs to the
// planned renderer. It has no per-node equivalent in the M1 RN experiment.
export const createSceneRoot: typeof import("../renderer/SceneRoot").createSceneRoot = () => {
  throw new RokuHostError(
    "DIRECT_RAW_ROOT",
    "The direct-commit experiment currently supports React Native roots only.",
  );
};
