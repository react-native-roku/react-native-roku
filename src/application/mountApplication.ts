import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeInput } from "../react-native/NativeInput";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { installNativeAnimationFrames } from "../services/nativeTimers";
import { installWebRuntime } from "../services/installWebRuntime";
import { installRandomValueGlobals } from "../services/randomValueGlobals";
import { warnOnce } from "../host/degrade";
import type { RokuHostContext, MountedRokuApplication } from "../host/host.types";
import { registeredApplication } from "./AppRegistry";
import { createElement, Fragment, type ReactNode } from "react";
import { AlertHost, clearAlerts } from "../react-native/alertQueue";
import type { NativeRootOptions } from "../react-native/nativeRoot.types";
import type { SceneRoot } from "../renderer/SceneRoot";
import type { SceneGraphPort } from "../scene/sceneGraph.types";
import type { WebTransport } from "../services/webRuntime";
import { startupMark } from "../scene/startupTrace";
import { RokuErrorScreen } from "./errorScreen";

export interface RokuApplicationContent {
  readonly element: ReactNode;
  dispose?(): void | Promise<void>;
}

export interface RokuApplicationContext extends Omit<NativeRootOptions, "input"> {
  readonly scene: SceneGraphPort;
  readonly webTransport?: WebTransport;
}

export interface RokuApplicationOptions<Content extends RokuApplicationContent> {
  /** Runs after host allocation, before lazy content creation. A throwing setup
   * owns rollback of resources it has not yet returned to this lifetime.
   * Return a synchronous retirement callback; resources needed by asynchronous
   * content disposal belong to the content's own disposer. */
  setup?(): void | (() => void);
  createContent(): Content;
  /** Host mode preserves the caller's fetch/global policy. */
  webRuntime?: "portable" | "host";
  /**
   * After an uncaught render or native error, show an error screen with a
   * Reload button instead of a blank screen (the default). A render error
   * during startup then leaves the application mounted instead of throwing.
   * Pass false to keep the tree empty and have startup render errors throw.
   */
  errorScreen?: boolean;
}

export interface MountedApplication<
  Content extends RokuApplicationContent,
> extends MountedRokuApplication {
  readonly content: Content;
  /** Diagnostics and host input transport; this lifetime owns its disposal. */
  readonly input: NativeInput;
  dispose(): Promise<void>;
}

/** One React root/input lifetime for registered and custom application entries.
 * The root owns text/raster providers; the SDK host may separately retry their
 * idempotent disposal. Timer compatibility is process-scoped and idempotent. */
export function mountApplication<Content extends RokuApplicationContent>(
  context: RokuApplicationContext,
  options: RokuApplicationOptions<Content>,
): MountedApplication<Content> {
  installNativeAnimationFrames();
  const input = new NativeInput();
  const system = context.system ?? new NativeSystemState({ appState: "active" });
  let root: SceneRoot | undefined, content: Content | undefined;
  let releaseWeb: (() => void) | undefined, releaseSetup: (() => void) | void;
  let retired = false,
    disposal: Promise<void> | undefined,
    showingError = false;
  const app = () => createElement(Fragment, null, content!.element, createElement(AlertHost));
  // An uncaught render or native error leaves React with no tree. Show an
  // error screen instead of a blank one; Reload renders the app again.
  const onError: NonNullable<RokuApplicationContext["onError"]> = (error, kind) => {
    context.onError?.(error, kind);
    if (kind !== "uncaught" || options.errorScreen === false || retired || !content) return;
    // The error screen owns the error: it must not reach the runtime, where
    // Roku closes a channel on an uncaught JavaScript exception.
    if (showingError) return true;
    showingError = true;
    setTimeout(() => {
      if (retired) return;
      root!.render(
        createElement(RokuErrorScreen, {
          error,
          onReload() {
            if (retired || !showingError) return;
            showingError = false;
            root!.render(app());
          },
        }),
      );
    }, 0);
    return true;
  };
  const dispose = (): Promise<void> => {
    if (disposal) return disposal;
    // Publish the transaction before invoking consumer or React cleanup, both
    // of which may synchronously reenter disposal.
    let resolve!: () => void, reject!: (error: unknown) => void;
    disposal = new Promise<void>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    retired = true;
    const failures: unknown[] = [];
    const attempt = (work: () => void) => {
      try {
        work();
      } catch (error) {
        failures.push(error);
      }
    };
    attempt(() => root?.unmount());
    attempt(() => input.dispose());
    attempt(clearAlerts);
    // Subscriptions lose authority before consumer cleanup can yield or mount
    // another root. Global web leases remain available for that cleanup's IO.
    attempt(() => releaseSetup?.());
    let consumer: void | Promise<void>;
    attempt(() => {
      consumer = content?.dispose?.();
    });
    void Promise.resolve(consumer!)
      .catch((error) => {
        failures.push(error);
      })
      .then(() => {
        attempt(() => releaseWeb?.());
        if (failures.length) reject(failures[0]);
        else resolve();
      });
    return disposal;
  };
  try {
    startupMark("root-create-start");
    root = createNativeRoot(context.scene, { ...context, system, input, onError });
    if (options.webRuntime !== "host") releaseWeb = installWebRuntime(context.webTransport);
    if (options.webRuntime !== "host" && context.services) {
      try {
        // These globals are process-scoped like the explicit random-values alias.
        // Calls always consult the current device binding for secure entropy.
        installRandomValueGlobals();
      } catch {
        warnOnce(
          "crypto-globals",
          "C21_RANDOM_VALUES",
          "The host does not allow installing standard crypto methods; they remain unavailable.",
        );
      }
    }
    releaseSetup = options.setup?.();
    startupMark("app-load-start");
    content = options.createContent();
    startupMark("render-start");
    try {
      root.render(app());
    } catch (error) {
      // The error screen replaces a tree that failed to render; the app lives on.
      if (!showingError) throw error;
    }
    startupMark("render-returned");
  } catch (error) {
    // Startup remains synchronous. Observe asynchronous cleanup without
    // replacing the allocation/setup/content/render error that the caller sees.
    void dispose().catch(() => undefined);
    throw error;
  }
  return {
    content,
    input,
    remote: (event) => !retired && input.dispatch(event),
    publishSystem: (snapshot) => {
      if (!retired) root!.runSync(() => system.publish(snapshot));
    },
    whenCommitted: () => (retired ? Promise.resolve() : root!.whenCommitted()),
    dispose,
  };
}

export function mountRegisteredApplication(
  context: RokuHostContext,
  options: {
    appKey: string;
    load(): void;
    initialProps?: Record<string, unknown>;
    webRuntime?: "portable" | "host";
    /** See {@link RokuApplicationOptions.errorScreen}. */
    errorScreen?: boolean;
  },
): MountedRokuApplication {
  return mountApplication(context, {
    webRuntime: options.webRuntime,
    errorScreen: options.errorScreen,
    createContent() {
      options.load();
      return { element: registeredApplication(options.appKey, options.initialProps) };
    },
  });
}
