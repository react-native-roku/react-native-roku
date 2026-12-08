declare const __RNR_PERF_TRACE__: boolean;
declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;
declare const __RNR_DISABLE_MASK_REPAINT__: boolean;
import { KeyHandler } from "@roku-sdk/components";
import { classicKeyHandlerFields } from "./classicKeyHandler";
import {
  createElement,
  createEffect,
  onCleanup,
  onMount,
  tmTransaction,
  type JSX,
} from "@roku-sdk/solid";
import { useInput } from "@roku-sdk/runtime/input";
import { useLaunchConfig } from "@roku-sdk/runtime/launch-config";
import { launchURL } from "./launchURL";
import { useLifecycle } from "@roku-sdk/runtime/lifecycle";
import { getAudioGuide } from "@roku-sdk/runtime/audio-guide";
import { getDeviceInfo } from "@roku-sdk/runtime/device-info";
import { getAppInfo } from "@roku-sdk/runtime/app-info";
import { getAppMemoryMonitor } from "@roku-sdk/runtime/app-memory-monitor";
import { getSignalBeacon } from "@roku-sdk/runtime/signal-beacon";
import { beginLaunch, launchCommitted } from "../application/launchComplete";
import { degraded } from "../host/degrade";
import { routeOf, RouterSelectHold } from "./focusRouterEvent";
import { performanceTrace, startupMark, traceFocus } from "./performanceTrace";
import { SdkRequestNode } from "./SdkRequestNode";
import { SdkFileTask } from "./SdkFileTask";
import { SdkDeviceFacts } from "./SdkDeviceFacts";
import { SdkSceneGraph } from "./SdkSceneGraph";
import { createRenderPulse } from "./renderPulse";
import { SdkTextMetrics } from "./SdkTextMetrics";
import { resolveUiResolution } from "./uiResolution";
import { SdkTextRasterTransport } from "./SdkTextRasterTransport";
import { createFontImages } from "../services/fontImages";
import { createSdkDeviceServices } from "./SdkDeviceServices";
import { createSdkWebTransport } from "./SdkWebTransport";
import { createSecureTextSockets } from "./SdkSecureTextSocket";
import { SdkTextEntry } from "./SdkTextEntry";
import { nativeTextureBounds, type TextureBounds } from "../graphics/textureBounds";
import { TextRasterCache } from "../graphics/TextRasterCache";
import { RokuKeySession } from "../services/RokuKeySession";
import { warnOnce } from "../host/degrade";
import { NativeSystemState, type SystemSnapshot } from "../react-native/NativeSystemState";
import { installRokuDateFormatting } from "../services/dateLocaleRuntime";

export type {
  RokuHostOptions,
  RokuHostContext,
  MountedRokuApplication,
  RokuHostPhase,
  RokuMemorySnapshot,
} from "../host/host.types";
import type { RokuHostOptions, MountedRokuApplication, RokuHostPhase } from "../host/host.types";

let rasterNamespaceSequence = 0;

/** Our generated channels declare FHD scene coordinates. For a custom logical
 * viewport, only use the density when it spans the reported UI surface. */
function sceneDisplayScale(
  viewport: RokuHostOptions["viewport"],
  value: unknown,
): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { width, height } = value as { width?: unknown; height?: unknown };
  if (width === viewport.width && height === viewport.height) return 1;
  if (viewport.width === 1920 && viewport.height === 1080 && width === 1280 && height === 720)
    return 2 / 3;
  return undefined;
}

/** Call inside an SDK defineAnchorNode callback. The consumer keeps its literal
 * anchor/Scene names, application composition and packaged asset configuration. */
export function createRokuHost(options: RokuHostOptions): JSX.Element {
  startupMark("host-create");
  const closeLaunch = beginLaunch(options.launchCompleteBeacon !== false);
  const names = options.components;
  if (
    names.TextRasterTask !== "RNRTextRasterTask" ||
    names.DeviceFactsTask !== "RNRDeviceFactsTask" ||
    (names.SecureTextSocketTask !== undefined &&
      names.SecureTextSocketTask !== "RNRSecureTextSocketTask") ||
    (names.TestChannelStore !== undefined && names.TestChannelStore !== "RNRTestChannelStore") ||
    (names.FileTask !== undefined && names.FileTask !== "RNRFileTask") ||
    (names.Audio !== undefined && names.Audio !== "RNRAudio") ||
    (names.AnimatedImage !== undefined && names.AnimatedImage !== "RNRAnimatedImage") ||
    (names.FocusRouter !== undefined && names.FocusRouter !== "RNRFocusRouter")
  )
    throw Error("Native task registration differs from the react-native-roku contract");
  if (options.focusEngine === true && names.FocusRouter === undefined)
    throw Error("focusEngine needs the RNRFocusRouter native component in components.FocusRouter");
  if (!(
    options.viewport.width > 0 &&
    Number.isFinite(options.viewport.width) &&
    options.viewport.height > 0 &&
    Number.isFinite(options.viewport.height)
  ))
    throw Error("The Roku viewport must have finite positive dimensions");
  // With the focus engine the router is the root: it is the group that holds the
  // app's nodes and the component that receives the remote.
  const router = options.focusEngine === true ? createElement(names.FocusRouter!) : undefined;
  const container = createElement("group"),
    wrapper = router ?? createElement("group");
  // Roku completes AppLaunchComplete on the render pass after its signal. When
  // an app releases a held beacon over a screen that is already still, the host
  // tints this transparent pixel for a moment so a render pass follows.
  const launchFrame = createElement("rectangle");
  const control = createElement(names.AppControl),
    raster = createElement(names.TextRaster),
    facts = createElement(names.DeviceFacts);
  let bitmapLabels = false;
  RNR_DIRECT: bitmapLabels =
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" && __RNR_EXPERIMENT_DIRECT_COMMIT__;
  const scene = new SdkSceneGraph(container, control, names.Audio, router, bitmapLabels),
    keys = new RokuKeySession(),
    selectHold = new RouterSelectHold((serial) => {
      if (router) scene.batch(() => tmTransaction.setProperty(router, "selectHoldCheck", serial));
    });
  const resetKeys = () => {
    keys.reset();
    selectHold.reset();
  };
  const textEntry = new SdkTextEntry(control);
  // Socket tasks attach beside the app control nodes, outside the rendered container.
  const secureSockets = names.SecureTextSocketTask
    ? createSecureTextSockets(new SdkSceneGraph(wrapper), names.SecureTextSocketTask)
    : undefined;
  const system = new NativeSystemState({}, (message, options) => {
    try {
      getAudioGuide().say(message, options?.queue !== true, true);
    } catch {
      degraded(
        "C25_ANNOUNCE",
        "The Roku Audio Guide is unavailable; the announcement was skipped.",
      );
    }
  });
  const lifecycle = useLifecycle();
  let channelClientId: string | undefined;
  let application: MountedRokuApplication | undefined,
    disposed = false,
    disposal: Promise<void> | undefined;
  let releaseDateFormatting: (() => void) | undefined;
  let text: SdkTextMetrics | undefined, textRaster: TextRasterCache | undefined;
  const report = (error: unknown, phase: RokuHostPhase) => {
    const value = error instanceof Error ? error : Error(String(error));
    const log = () => console.error("ROKU_HOST_ERROR", phase, value.message);
    if (!options.onError) return log();
    try {
      void Promise.resolve(options.onError(value, phase)).catch(log);
    } catch {
      log();
    }
  };
  let renderPulse: ReturnType<typeof createRenderPulse> | undefined;
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
    __RNR_EXPERIMENT_DIRECT_COMMIT__
  ) {
    renderPulse = createRenderPulse(
      (colour) => scene.batch(() => tmTransaction.setProperty(launchFrame, "color", colour)),
      (error) => report(error, "startup"),
      (phase, count) => {
        RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
          console.log("RNR_MASK_REPAINT " + phase + " " + count + " " + Date.now());
      },
    );
    if (typeof __RNR_DISABLE_MASK_REPAINT__ === "undefined" || !__RNR_DISABLE_MASK_REPAINT__)
      scene.requestMaskRepaint = renderPulse.afterMaskReveal;
  }
  const publish = (snapshot: Partial<SystemSnapshot>) => {
    if (snapshot.appState && snapshot.appState !== "active") resetKeys();
    if (snapshot.appState && snapshot.appState !== "active") textEntry.dismiss();
    if (application) application.publishSystem(snapshot);
    else system.publish(snapshot);
  };
  const { launchParams } = useLaunchConfig();
  const { inputParams } = useInput();
  let receivedURL = false;
  createEffect(() => {
    const url = launchURL(launchParams());
    if (!url || receivedURL || disposed) return;
    receivedURL = true;
    publish({ initialURL: url, linkingURL: url });
  });
  createEffect(() => {
    const params = inputParams();
    const url = params && launchURL(params);
    if (!url || disposed) return;
    // A running channel receives roInput events independently of its initial
    // launch parameters. An input during startup becomes the app's entry URL.
    receivedURL = true;
    publish(application ? { linkingURL: url } : { initialURL: url, linkingURL: url });
  });
  const testChannelStore = names.TestChannelStore
    ? new SdkRequestNode(scene, names.TestChannelStore, true)
    : undefined;
  const files = names.FileTask ? new SdkFileTask(scene, names.FileTask) : undefined;
  let collectionTimer: ReturnType<typeof setTimeout> | undefined;
  let lastCollection = -Infinity;
  const deviceFacts = new SdkDeviceFacts(facts, publish, (level) => {
    if (!level || level.toLowerCase() === "normal" || disposed) return;
    system.publishMemoryWarning();
    if (disposed || collectionTimer !== undefined || Date.now() - lastCollection < 30_000) return;
    const expires = Date.now() + 5_000;
    // Give observers and the SDK's queued transaction a turn to release references.
    const collect = () => {
      collectionTimer = undefined;
      if (disposed) return;
      if (keys.isPressed || scene.videoStarting) {
        if (Date.now() < expires) collectionTimer = setTimeout(collect, 100);
        return;
      }
      const runtime = globalThis as typeof globalThis & { gc?: () => void };
      try {
        if (typeof runtime.gc !== "function") return;
        lastCollection = Date.now();
        runtime.gc();
      } catch {
        // The firmware's optional collection hook is best effort.
      }
    };
    collectionTimer = setTimeout(collect, 0);
  });
  for (const [params, state, complete] of [
    [() => lifecycle.suspendParams(), "background", () => lifecycle.completeSuspend()],
    [() => lifecycle.resumeParams(), "active", () => lifecycle.completeResume()],
  ] as const)
    createEffect(() => {
      if (!params() || disposed) return;
      try {
        resetKeys();
        // Roku can drop native font readiness while the app is suspended.
        if (state === "active") text?.invalidatePreparedFonts();
        publish({ appState: state });
      } catch (error) {
        report(error, "input");
      }
      // Complete after the SDK's queued Tree transaction has submitted.
      void Promise.resolve()
        .then(() => {
          if (!disposed) return complete();
        })
        .catch((error) => report(error, "input"));
    });
  scene.batch(() => {
    tmTransaction.setProperty(launchFrame, "width", 1);
    tmTransaction.setProperty(launchFrame, "height", 1);
    tmTransaction.setProperty(launchFrame, "color", "0x00000000");
    for (const node of [control, raster, facts, container, launchFrame])
      tmTransaction.insertNode(wrapper, node);
  });
  const requestExit = () => {
    if (!disposed) scene.batch(() => tmTransaction.setProperty(control, "exitRequested", true));
  };
  const dispose = () =>
    (disposal ??= (async () => {
      disposed = true;
      if (collectionTimer !== undefined) clearTimeout(collectionTimer);
      closeLaunch();
      RNR_DIRECT: renderPulse?.close();
      const failures: unknown[] = [];
      const attempt = (work: () => void) => {
        try {
          work();
        } catch (error) {
          failures.push(error);
        }
      };
      attempt(resetKeys);
      attempt(() => publish({ appState: "inactive" }));
      try {
        await application?.dispose();
      } catch (error) {
        failures.push(error);
      }
      attempt(() => releaseDateFormatting?.());
      // Closing sockets can wait up to 1.5 s for the native task to answer. Start
      // it, but retire the other native tasks before waiting: when the channel is
      // exiting, the scene may be gone before a later step gets to run.
      const socketsClosed = Promise.resolve(secureSockets?.dispose());
      attempt(() => scene.cancelFocusSample());
      attempt(() => text?.dispose());
      attempt(() => textRaster?.dispose());
      attempt(() => files?.dispose());
      attempt(() => testChannelStore?.dispose());
      attempt(() => deviceFacts.dispose());
      attempt(() => textEntry.dispose());
      try {
        await socketsClosed;
      } catch (error) {
        failures.push(error);
      }
      if (failures.length) throw failures[0];
    })());
  onMount(() => {
    startupMark("on-mount");
    const servicesReady = createSdkDeviceServices({ namespace: options.storageNamespace });
    let factsReady: Promise<unknown> | undefined;
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__
    ) {
      // The renderer needs both inputs to mount. Start the native resolution
      // probe while the registry service is still being acquired.
      factsReady = deviceFacts.probe({ video: [], audio: [], uiResolution: true });
      // A failed or retired probe can arrive while services are still pending.
      // The mount below reports the failure if the host is still active.
      void factsReady.catch(() => undefined);
    }
    void servicesReady
      .then(async (services) => {
        startupMark("services");
        if (disposed) return;
        let device: ReturnType<typeof getDeviceInfo> = null;
        try {
          device = getDeviceInfo();
        } catch {
          // The DeviceFacts task can still provide observations independently.
        }
        if (!device)
          degraded(
            "C31_DEVICE_FACTS",
            "The Roku DeviceInfo service is unavailable; its device properties remain unknown.",
          );
        const osVersion = device?.osVersion;
        let textureBounds: TextureBounds | undefined;
        let displayScale: number | undefined;
        let ui: ReturnType<typeof resolveUiResolution>;
        try {
          const facts = await (factsReady ??
            deviceFacts.probe({ video: [], audio: [], uiResolution: true }));
          startupMark("facts");
          if (disposed) return;
          const { timeZone, clientId, uiResolution, designResolution } =
            (facts as {
              timeZone?: unknown;
              clientId?: unknown;
              uiResolution?: unknown;
              designResolution?: unknown;
            } | null) ?? {};
          if (options.nativeUiResolution) ui = resolveUiResolution(designResolution, uiResolution);
          displayScale = ui?.resolution.scale ?? sceneDisplayScale(options.viewport, uiResolution);
          textureBounds = nativeTextureBounds(uiResolution);
          if (typeof clientId === "string" && clientId) channelClientId = clientId;
          if (typeof timeZone === "string" && timeZone.trim()) system.publish({ timeZone });
        } catch (error) {
          if (disposed) return;
          report(error, "device-facts");
        }
        const sdkTimeZone = device?.timezone;
        if (!system.getSnapshot().timeZone && typeof sdkTimeZone === "string" && sdkTimeZone.trim())
          system.publish({ timeZone: sdkTimeZone });
        if (system.getSnapshot().appState === null) system.publish({ appState: "active" });
        releaseDateFormatting = installRokuDateFormatting(() => system.getSnapshot().timeZone);
        if (displayScale === undefined)
          warnOnce(
            "text-display-resolution",
            "C04_DISPLAY_RESOLUTION",
            "The Roku UI pixel scale is unavailable. Text uses the ordinary Label rendering.",
          );
        if (ui && (ui.scale !== 1 || ui.offset.some((value) => value !== 0))) {
          const { scale, offset } = ui;
          scene.batch(() => {
            tmTransaction.setProperty(container, "scale", [scale, scale]);
            if (offset.some((value) => value !== 0))
              tmTransaction.setProperty(container, "translation", [...offset]);
          });
        }
        const scaledUI =
          textureBounds &&
          (textureBounds.width < options.viewport.width ||
            textureBounds.height < options.viewport.height);
        // A long native font wait can block focus while the previous screen is still visible.
        text = new SdkTextMetrics(
          scene,
          options.fonts,
          scaledUI ? 4_000 : undefined,
          displayScale,
          ui && ui.resolution.scale !== 1 ? names.SystemLabelMetrics : undefined,
        );
        // A channel-local temporary directory needs a distinct owner, without depending
        // on the application's secure randomness capability.
        const rasterNamespace = `${Date.now().toString(36)}-${++rasterNamespaceSequence}`;
        const rasterTransport = new SdkTextRasterTransport(
          raster,
          options.fonts.assets,
          rasterNamespace,
        );
        textRaster = new TextRasterCache(
          rasterTransport,
          undefined,
          textureBounds,
          typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
            __RNR_EXPERIMENT_DIRECT_COMMIT__,
        );
        const fontImages = createFontImages(text, (specs, name) =>
          rasterTransport.draw(specs, name),
        );
        startupMark("mount-start");
        application = options.mount({
          scene,
          system,
          text,
          textRaster,
          services: {
            ...services,
            files,
            testChannelStore,
            nativeCapabilities: deviceFacts,
            fontImages,
            textEntry,
          },
          webTransport: createSdkWebTransport(),
          connectSecureTextSocket: secureSockets?.connect,
          svgAtlas: options.svgAtlas,
          requestExit,
          platformVersion: osVersion ? `${osVersion.major}.${osVersion.minor}` : undefined,
          describeDevice: () => describeRokuDevice(device, channelClientId),
          graphics: {
            animatedImage: names.AnimatedImage !== undefined,
            effects: Number(osVersion?.major ?? 0) >= 16 && device?.graphicsPlatform === "opengl",
            composedMasks: device?.graphicsPlatform === "opengl",
            textureBounds,
            cornerMasks: device?.graphicsPlatform === "opengl" ? options.cornerMasks : undefined,
          },
          viewport: options.viewport,
          ...(ui && ui.resolution.scale !== 1 && { uiResolution: ui.resolution }),
        });
        startupMark("mount-returned");
        await application.whenCommitted();
        text.markInteractive();
        startupMark("committed");
        if (disposed) return;
        // The first screen ends launch unless the app shows a startup dialog or holds its splash.
        if (options.launchCompleteBeacon !== false) {
          let atCommit = true;
          launchCommitted(
            () => {
              try {
                getSignalBeacon().signal("AppLaunchComplete");
                if (atCommit || disposed) return;
                // Released later: make sure a render pass follows the signal.
                RNR_DIRECT: if (renderPulse) {
                  renderPulse.now();
                  return;
                }
                scene.batch(() => tmTransaction.setProperty(launchFrame, "color", "0x00000001"));
                setTimeout(() => {
                  if (disposed) return;
                  try {
                    scene.batch(() =>
                      tmTransaction.setProperty(launchFrame, "color", "0x00000000"),
                    );
                  } catch (error) {
                    report(error, "startup");
                  }
                }, 100);
              } catch (error) {
                report(error, "startup");
              }
            },
            {
              signal(name) {
                try {
                  getSignalBeacon().signal(name);
                } catch (error) {
                  report(error, "startup");
                }
              },
              whenCommitted: () => application!.whenCommitted(),
              onError: (error) => report(error, "startup"),
            },
          );
          atCommit = false;
        }
        await options.onReady?.({
          ...(ui && {
            uiResolution: { width: ui.resolution.width, height: ui.resolution.height },
            designResolution: ui.design,
          }),
          ...(textureBounds && { textureBounds }),
          device:
            device && osVersion
              ? {
                  model: device.model,
                  osVersion: { ...osVersion },
                  graphicsPlatform: device.graphicsPlatform,
                }
              : null,
        });
        if (options.onMemorySnapshot && !disposed)
          void getAppMemoryMonitor()
            .then((monitor) => {
              if (disposed) return;
              return options.onMemorySnapshot?.({
                availableKb: monitor.getChannelAvailableMemory(),
                usagePercent: monitor.getMemoryLimitPercent(),
                limits: monitor.getChannelMemoryLimit(),
                hermesHeap: monitor.getTSHeapInfo(),
              });
            })
            .catch((error) => {
              if (!disposed) report(error, "memory");
            });
      })
      .catch(async (error) => {
        if (!disposed) {
          try {
            await dispose();
          } catch (cleanupError) {
            report(cleanupError, "dispose");
          }
          report(error, "startup");
        }
      });
  });
  onCleanup(() => {
    void dispose().catch((error) => report(error, "dispose"));
  });
  const onKeyEvent = (event: Readonly<Record<string, unknown>>) => {
    if (disposed) return;
    try {
      if (selectHold.confirmation(event)) return;
    } catch (error) {
      report(error, "input");
      return;
    }
    let started!: number;
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      started = Date.now();
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      console.log(
        "RNR_K " +
          event.key +
          " " +
          event.press +
          " " +
          (typeof event.tracekeyat === "number" ? event.tracekeyat : started),
      );
    RNR_PERF: if (
      typeof __RNR_PERF_TRACE__ !== "undefined" &&
      __RNR_PERF_TRACE__ &&
      typeof event.focus === "string" &&
      typeof event.tracefocusissued === "number" &&
      typeof event.tracefocusacknowledged === "number"
    ) {
      traceFocus("issued", event.focus, "router", event.tracefocusissued);
      traceFocus("acknowledged", event.focus, "router", event.tracefocusacknowledged);
    }
    keys.handle(
      String(event.key),
      event.press === true,
      (intent) => {
        // A handler of the app that throws must not escape to the firmware, which prints
        // the message alone and gives the app no further keys; report it with its stack.
        let handled = false;
        try {
          const selectTiming =
            intent.key === "select" && router ? selectHold.timing(event, intent.phase) : undefined;
          handled =
            application?.remote(selectTiming ? { ...intent, selectTiming } : intent) ?? false;
        } catch (error) {
          report(error, "input");
        }
        if (!handled && intent.key === "back" && intent.phase === "down") requestExit();
        return handled;
      },
      routeOf(event),
    );
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      console.log("RNR_COST jsInput " + started + " " + Date.now());
    RNR_PERF: if (
      typeof __RNR_PERF_TRACE__ !== "undefined" &&
      __RNR_PERF_TRACE__ &&
      event.press === true
    )
      performanceTrace(scene).checkpoint("key");
  };
  if (router) {
    // The router sends every key through its keyEvent field, as KeyHandler does
    // with handleAllKeys, and the keys it moved focus for carry that move.
    scene.batch(() => {
      tmTransaction.setProperty(router, "onKeyEvent", onKeyEvent as never);
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        tmTransaction.setProperty(router, "performanceTrace", true);
    });
    return router as unknown as JSX.Element;
  }
  return KeyHandler({
    // The Scene initially focuses the anchor above this handler. Spatial navigators
    // can keep selection entirely in JS, so no descendant takes focus for them.
    ...classicKeyHandlerFields,
    children: wrapper as unknown as JSX.Element,
    onKeyEvent: (event) => onKeyEvent({ key: event.key, press: event.press }),
  });
}

/** The device and channel facts react-native-device-info reports, read on first use. */
function describeRokuDevice(
  device: ReturnType<typeof getDeviceInfo>,
  channelClientId: string | undefined,
) {
  const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
  const details = (device?.modelDetails ?? {}) as Record<string, unknown>;
  const os = device?.osVersion as
    { major?: unknown; minor?: unknown; revision?: unknown; build?: unknown } | undefined;
  let app: ReturnType<typeof getAppInfo> | null = null;
  try {
    app = getAppInfo();
  } catch {
    app = null;
  }
  const description: Record<string, string | undefined> = {
    model: text(device?.model),
    modelName: text(device?.modelDisplayName),
    vendor: text(details.VendorName),
    modelType: text(device?.modelType),
    osVersion: os
      ? [os.major, os.minor, os.revision].filter((part) => part !== undefined).join(".")
      : undefined,
    osBuild: os?.build === undefined ? undefined : String(os.build),
    // The SDK's device object can leave this empty; the device-facts task reads it.
    uniqueId: text(device?.channelClientId) ?? channelClientId,
    locale: text(device?.currentLocale),
    country: text(device?.userCountryCode),
    appId: text(app?.id),
    appTitle: text(app?.title),
    appVersion: text(app?.version),
  };
  return Object.fromEntries(Object.entries(description).filter(([, value]) => value !== undefined));
}
