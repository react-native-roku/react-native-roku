/**
 * Roku implementation of the `ExpoLinking` native module.
 *
 * The module has two functions and one event (ios/ExpoLinkingModule.swift):
 *
 *   getLinkingURL()   the link the app was opened with, or the latest link it received
 *   clearInitialURL() forget the launch link (getLinkingURL then answers null until a new link arrives)
 *   onURLReceived     { url } for each link delivered while the app runs
 *
 * Roku delivers links to a channel through `platform.linking`. `getLinkingURL` is
 * read unbound by the library (`useState(ExpoLinking.getLinkingURL)`), so both
 * functions are plain closures that do not use `this`.
 */
import { NativeModule } from "../expo-modules-core/classes.ts";

/** The part of react-native-roku's platform object this module uses. */
type RokuPlatform = {
  linking: {
    current(): string | null;
    subscribe(listener: (url: string) => void): () => void;
  };
};

export default function createExpoLinking(platform: RokuPlatform) {
  /** The link that was current when `clearInitialURL` ran; it no longer counts. */
  let cleared: string | null | undefined;
  let unsubscribe: (() => void) | undefined;

  class ExpoLinkingModule extends NativeModule {
    getLinkingURL = (): string | null => {
      const url = platform.linking.current() ?? null;
      return url !== null && url === cleared ? null : url;
    };
    clearInitialURL = (): void => {
      cleared = platform.linking.current() ?? null;
    };
    override startObserving(eventName: string): void {
      if (eventName !== "onURLReceived" || unsubscribe) return;
      unsubscribe = platform.linking.subscribe((url) => {
        // A link that arrives after the clear is a new one, even if it repeats the old text.
        cleared = undefined;
        this.emit("onURLReceived", { url });
      });
    }
    override stopObserving(eventName: string): void {
      if (eventName !== "onURLReceived") return;
      unsubscribe?.();
      unsubscribe = undefined;
    }
  }
  return new ExpoLinkingModule();
}
