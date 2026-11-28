export type StatusBarStyle = "default" | "light-content" | "dark-content";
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

const noop = (): void => undefined;

/** Roku draws the application over the whole screen, so there is no status bar
 * to configure. Rendering is accepted and ignored so shared code can mount it. */
function StatusBarComponent(_props: StatusBarProps): null {
  return null;
}
StatusBarComponent.displayName = "RokuStatusBar";

export const StatusBar = Object.assign(StatusBarComponent, {
  /** Android reports a height; Roku has no status bar. */
  currentHeight: undefined as number | undefined,
  setHidden: noop as (hidden: boolean, animation?: StatusBarAnimation) => void,
  setBarStyle: noop as (style: StatusBarStyle, animated?: boolean) => void,
  setNetworkActivityIndicatorVisible: noop as (visible: boolean) => void,
  setBackgroundColor: noop as (color: string | number, animated?: boolean) => void,
  setTranslucent: noop as (translucent: boolean) => void,
  /** Stack calls only hand back an entry so that callers can pass it on later. */
  pushStackEntry: (props: StatusBarProps): StatusBarProps => ({ ...props }),
  popStackEntry: noop as (entry: StatusBarProps) => void,
  replaceStackEntry: (_entry: StatusBarProps, props: StatusBarProps): StatusBarProps => ({
    ...props,
  }),
});
