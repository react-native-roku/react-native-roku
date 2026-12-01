import { degraded } from "../host/degrade";
import { canOpenURL, getInitialURL, openURL } from "../services/expoLinking";

export interface LinkingSubscription {
  remove(): void;
}

/** A Roku channel cannot open another app, a web page or the system settings,
 * and it is launched with routes by the host rather than by a URL. Launch URLs
 * are therefore always absent and `url` events never fire; the subscription
 * exists so shared code can register and clean up normally. */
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
    if (type !== "url")
      degraded(
        "C09_LINKING_EVENT",
        `Linking event ${String(type)} does not exist on Roku; the handler is never called.`,
      );
    void handler;
    return { remove: () => undefined };
  },
  openSettings: async (): Promise<void> => {
    degraded(
      "C09_EXTERNAL_URL",
      "Roku apps cannot open the system settings from a channel; openSettings opens nothing.",
    );
  },
});
