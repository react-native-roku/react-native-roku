import type { NativeRootOptions } from "../react-native/nativeRoot.types";
import type { SceneGraphPort } from "../scene/sceneGraph.types";
import type { TextMetricProvider } from "../layout/textLayout";
import type { TextRasterProvider } from "../graphics/textRaster.types";
import type { NativeSystemState, SystemSnapshot } from "../react-native/NativeSystemState";
import type { NativeRemoteEvent } from "../react-native/NativeInput";
import type { FontResourcesOptions } from "../layout/FontResources";
import type { WebTransport } from "../services/webRuntime";
import type { ConnectSecureTextSocket } from "../scene/SdkSecureTextSocket";
export interface RokuDeviceSnapshot {
  readonly model: string;
  readonly osVersion: {
    readonly major: string;
    readonly minor: string;
    readonly revision: string;
    readonly build: string;
  };
  readonly graphicsPlatform: string;
}
export type RokuHostPhase = "startup" | "device-facts" | "memory" | "dispose" | "input";
export interface MountedRokuApplication {
  remote(event: NativeRemoteEvent): boolean;
  publishSystem(snapshot: Partial<SystemSnapshot>): void;
  whenCommitted(): Promise<void>;
  dispose(): void | Promise<void>;
}
export interface RokuHostContext extends NativeRootOptions {
  readonly scene: SceneGraphPort;
  readonly system: NativeSystemState;
  readonly text: TextMetricProvider;
  readonly textRaster: TextRasterProvider;
  readonly webTransport: WebTransport;
  /** Opens a verified WSS text socket through the native task, when registered. */
  readonly connectSecureTextSocket?: ConnectSecureTextSocket;
  readonly requestExit: () => void;
}
export interface RokuMemorySnapshot {
  readonly availableKb: unknown;
  readonly usagePercent: unknown;
  readonly limits: unknown;
  readonly hermesHeap: unknown;
}
export interface RokuHostOptions {
  readonly components: {
    readonly AppControl: string;
    readonly TextRaster: string;
    readonly TextRasterTask: string;
    readonly SystemLabelMetrics?: string;
    readonly DeviceFacts: string;
    readonly DeviceFactsTask: string;
    readonly FileTask?: string;
    readonly TestChannelStore?: string;
    /** Native task for verified WSS text sockets. */
    readonly SecureTextSocketTask?: string;
    /** Native Audio component that holds seeks until playback can take them. */
    readonly Audio?: string;
    readonly AnimatedImage?: string;
    readonly BitmapLabel?: string;
    /** Native key router for the render-thread focus engine (`focusEngine`). */
    readonly FocusRouter?: string;
  };
  /**
   * Run the render-thread focus engine (experimental): the host receives the
   * remote through the `FocusRouter` native component in place of the SDK
   * KeyHandler, and the renderer prepares directional targets that the
   * component follows on the render thread while JavaScript is busy. Keys the
   * table does not cover go to JavaScript as before. Needs `components.FocusRouter`.
   */
  readonly focusEngine?: boolean;
  /** The channel manifest lists both HD and FHD SceneGraph design resolutions. */
  readonly nativeUiResolution?: boolean;
  readonly fonts: FontResourcesOptions;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly storageNamespace?: string;
  readonly svgAtlas?: NativeRootOptions["svgAtlas"];
  readonly cornerMasks?: NonNullable<NativeRootOptions["graphics"]>["cornerMasks"];
  /** Signal Roku's `AppLaunchComplete` beacon once the first React commit is on screen
   * (default). Set false when the first screen is a placeholder and the app signals the
   * beacon itself once its home screen is ready. */
  readonly launchCompleteBeacon?: boolean;
  mount(context: RokuHostContext): MountedRokuApplication;
  onReady?(info: {
    readonly device: RokuDeviceSnapshot | null;
    readonly textureBounds?: { readonly width: number; readonly height: number };
    readonly uiResolution?: { readonly width: number; readonly height: number };
    readonly designResolution?: { readonly width: number; readonly height: number };
  }): void | Promise<void>;
  onMemorySnapshot?(snapshot: RokuMemorySnapshot): void;
  onError?(error: Error, phase: RokuHostPhase): void;
}
