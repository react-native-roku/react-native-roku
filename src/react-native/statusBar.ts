import { degraded } from "../host/degrade";

export type StatusBarStyle = "auto" | "default" | "light-content" | "dark-content";
export type StatusBarAnimation = "none" | "fade" | "slide";
export interface StatusBarProps {
  readonly animated?: boolean;
  readonly barStyle?: null | StatusBarStyle;
  readonly hidden?: boolean;
  readonly networkActivityIndicatorVisible?: boolean;
  readonly showHideTransition?: null | StatusBarAnimation;
  readonly backgroundColor?: string | number;
  readonly translucent?: boolean;
}

function noStatusBar(): void {
  degraded(
    "C32_PLATFORM_API",
    "Roku channels have no status bar; StatusBar has no effect.",
    "StatusBar",
  );
}

/** Roku draws the application over the whole screen, so there is no status bar
 * to configure. Rendering is accepted and ignored so shared code can mount it. */
function StatusBarComponent(_props: StatusBarProps): null {
  noStatusBar();
  return null;
}
StatusBarComponent.displayName = "RokuStatusBar";

export const StatusBar = Object.assign(StatusBarComponent, {
  /** Android reports a height; Roku has no status bar. */
  currentHeight: undefined as number | undefined,
  setHidden: noStatusBar as (hidden: boolean, animation?: StatusBarAnimation) => void,
  setBarStyle: noStatusBar as (style: StatusBarStyle, animated?: boolean) => void,
  setNetworkActivityIndicatorVisible: noStatusBar as (visible: boolean) => void,
  setBackgroundColor: noStatusBar as (color: string | number, animated?: boolean) => void,
  setTranslucent: noStatusBar as (translucent: boolean) => void,
  /** Stack calls only hand back an entry so that callers can pass it on later. */
  pushStackEntry(props: StatusBarProps): StatusBarProps {
    noStatusBar();
    return { ...props };
  },
  popStackEntry: noStatusBar as (entry: StatusBarProps) => void,
  replaceStackEntry(_entry: StatusBarProps, props: StatusBarProps): StatusBarProps {
    noStatusBar();
    return { ...props };
  },
});
