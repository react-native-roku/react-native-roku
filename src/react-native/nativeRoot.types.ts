import type { UiResolution } from "../scene/uiResolution";
import type { TextRasterProvider } from "../graphics/textRaster.types";
import type { DeviceServices, TextEntryPort } from "../services/DeviceServices";
import type { SvgAtlas } from "../vector/svg.types";
import type { NativeGraphics } from "../graphics/surfaces";
import type { NativeSystemState } from "./NativeSystemState";
import type { NativeInput } from "./NativeInput";
import type { NativeViewInput } from "./viewInputEvents";
import type { TextMetricProvider } from "../layout/textLayout";
/** What the device and the installed channel say about themselves. */
export interface NativeDeviceDescription {
  /** The model number, such as `4850X`. */
  readonly model?: string;
  /** The model's display name, such as `Ultra`. */
  readonly modelName?: string;
  readonly vendor?: string;
  /** `STB` for a player, `TV` for a Roku TV. */
  readonly modelType?: string;
  /** Roku OS `major.minor.revision`. */
  readonly osVersion?: string;
  readonly osBuild?: string;
  /** Roku's ID for this device and channel (`channelClientId`). */
  readonly uniqueId?: string;
  readonly locale?: string;
  readonly country?: string;
  /** The channel's ID (`dev` when sideloaded), title and manifest version. */
  readonly appId?: string;
  readonly appTitle?: string;
  readonly appVersion?: string;
}
export interface NativeRootOptions {
  readonly strictMode?: boolean;
  /** Report semantic focus observations in a lab build. */
  readonly labFocus?: import("./root/labFocus").LabFocusMode;
  readonly textRaster?: TextRasterProvider;
  readonly services?: DeviceServices;
  readonly textEntry?: TextEntryPort;
  readonly svgAtlas?: SvgAtlas;
  readonly graphics?: NativeGraphics;
  readonly system?: NativeSystemState;
  readonly platformVersion?: string | number;
  /** Read on first use, so apps that never ask pay nothing at launch. */
  readonly describeDevice?: () => NativeDeviceDescription;
  readonly requestExit?: () => void;
  readonly input?: NativeInput;
  readonly viewInput?: NativeViewInput;
  readonly viewport: { width: number; height: number };
  /** Pixel density and texture bounds of the rendered UI. */
  readonly uiResolution?: UiResolution;
  readonly text: TextMetricProvider;
  /** Design advances from the final packaged font files, indexed by physical family. */
  readonly packagedFontMetrics?: Readonly<
    Record<string, import("../layout/packagedFontMetrics").PackagedFontFace>
  >;
  /** Return true for an uncaught error the caller has handled (for example by
   * rendering an error screen), so the root does not rethrow it. */
  onError?(error: Error, kind: "uncaught" | "caught" | "recoverable"): unknown;
}
