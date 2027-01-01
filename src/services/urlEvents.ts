import { nativeLinkingSystem, subscribeNativeSystem } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";
export const getInitialURL = async (): Promise<string | null> =>
  nativeLinkingSystem()?.getSnapshot().initialURL ?? null;
export const canOpenURL = async (): Promise<boolean> => false;
export async function openURL(): Promise<never> {
  throw new RokuHostError(
    "C09_EXTERNAL_URL",
    "The Roku launcher has no external URL capability installed",
  );
}

export type URLListener = (event: { url: string }) => void;
export interface EmitterSubscription {
  remove(): void;
}
export function addEventListener(type: "url", handler: URLListener): EmitterSubscription {
  const remove = subscribeNativeSystem((event) => {
    if (event.type === type && typeof event.value === "string") handler({ url: event.value });
  });
  return { remove };
}
