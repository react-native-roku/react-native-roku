/**
 * `expo-keep-awake` on Roku. A Roku channel cannot keep the screen saver away:
 * Roku suspends it only while video plays. These calls succeed and do nothing,
 * so a screen that asks to stay awake still runs, and `isAvailableAsync`
 * resolves false to say so.
 */
export const ExpoKeepAwakeTag = "ExpoKeepAwakeDefaultTag";
export const KeepAwakeEventState = Object.freeze({ RELEASE: "release" } as const);
export type KeepAwakeEventState = (typeof KeepAwakeEventState)[keyof typeof KeepAwakeEventState];
export type KeepAwakeEvent = { readonly state: KeepAwakeEventState };
export type KeepAwakeListener = (event: KeepAwakeEvent) => void;
export type KeepAwakeOptions = {
  readonly suppressDeactivateWarnings?: boolean;
  readonly listener?: KeepAwakeListener;
};

/** False: a Roku channel cannot keep the screen saver away outside video playback. */
export async function isAvailableAsync(): Promise<boolean> {
  return false;
}

/** Accepted; does nothing on Roku. */
export function useKeepAwake(_tag?: string, _options?: KeepAwakeOptions): void {}

/** Accepted; does nothing on Roku. */
export async function activateKeepAwake(_tag?: string): Promise<void> {}

/** Accepted; does nothing on Roku. */
export async function activateKeepAwakeAsync(_tag?: string): Promise<void> {}

/** Accepted; does nothing on Roku. */
export async function deactivateKeepAwake(_tag?: string): Promise<void> {}

/** Never called on Roku: nothing is held to be released. */
export function addListener(
  _tagOrListener: string | KeepAwakeListener,
  _listener?: KeepAwakeListener,
): { remove(): void } {
  return { remove() {} };
}
