import type { ReactNode } from "react";
import type { NativeRemotePressHandlers } from "./primitives";

export interface RefreshControlProps extends NativeRemotePressHandlers {
  readonly refreshing?: boolean;
  readonly onRefresh?: (() => void) | null;
  readonly [prop: string]: unknown;
}
/** Pull to refresh needs a touch drag, which a remote does not have. The
 * control draws nothing and never calls `onRefresh`; a `refreshControl` prop
 * of a ScrollView or FlatList that holds one is accepted and ignored. An app
 * that needs a refresh offers a button. */
export function RefreshControl(_props: RefreshControlProps): null {
  return null;
}
RefreshControl.displayName = "RefreshControl";

export interface LayoutConformanceProps {
  readonly mode?: "strict" | "compatibility";
  readonly children?: ReactNode;
}
/** Selects React Native's layout conformance for a subtree. Layout on Roku is
 * one implementation, so `mode` is accepted and ignored and the children
 * render unchanged. */
export function experimental_LayoutConformance(props: LayoutConformanceProps): ReactNode {
  return props.children;
}
