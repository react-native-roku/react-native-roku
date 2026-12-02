import { EventEmitter } from "./nativeModules";
import { RokuHostError } from "../scene/sceneGraph.types";
import { degraded } from "../host/degrade";
import {
  addEventListener as listenForURL,
  canOpenURL,
  getInitialURL,
  openURL,
} from "../services/expoLinking";

export interface LinkingSubscription {
  remove(): void;
}

const events = new EventEmitter();
let incoming: LinkingSubscription | undefined;
function disconnectIfIdle() {
  if (events.listenerCount("url") === 0) {
    incoming?.remove();
    incoming = undefined;
  }
}
function listen(type: "url", listener: (event: { url: string }) => void, context?: unknown) {
  incoming ??= listenForURL("url", (event) => events.emit("url", event));
  const subscription = events.addListener(type, (event) =>
    listener.call(context, event as { url: string }),
  );
  return {
    remove() {
      subscription.remove();
      disconnectIfIdle();
    },
  };
}
export const Linking = Object.freeze({
  openURL: (url: string): Promise<never> => {
    void url;
    return openURL();
  },
  canOpenURL: (url: string): Promise<boolean> => {
    void url;
    return canOpenURL();
  },
  getInitialURL: (): Promise<string | null> => getInitialURL(),
  addEventListener(type: "url", handler: (event: { url: string }) => void): LinkingSubscription {
    if (type !== "url") {
      degraded(
        "C09_LINKING_EVENT",
        `Linking event ${String(type)} does not exist on Roku; the handler is never called.`,
      );
      return { remove: () => undefined };
    }
    return listen(type, handler);
  },
  addListener: listen,
  listenerCount: (type: "url") => events.listenerCount(type),
  removeAllListeners(type?: "url" | null) {
    events.removeAllListeners(type ?? undefined);
    disconnectIfIdle();
  },
  emit: (type: "url", event: { url: string }) => events.emit(type, event),
  async sendIntent(_action: string, _extras?: readonly unknown[]): Promise<void> {
    throw new RokuHostError("C09_EXTERNAL_URL", "An Android intent has no destination on Roku.");
  },
  openSettings: async (): Promise<void> => {
    degraded(
      "C09_EXTERNAL_URL",
      "Roku apps cannot open the system settings from a channel; openSettings opens nothing.",
    );
  },
});
