import type { ReactNode } from "react";
import { blankView, type BlankViewProps } from "./noRokuEquivalent";

/**
 * `react-native-webview` on Roku. A Roku channel has no web view, so `WebView`
 * draws an empty view with its style, and nothing loads: `onLoad`,
 * `onLoadEnd`, `onMessage` and the navigation callbacks never fire, and the
 * methods do nothing. Show the content with React Native views, or play a
 * stream with `react-native-video`; open links on a phone with a QR code.
 */
export interface WebViewProps extends BlankViewProps {
  readonly source?: { readonly uri?: string; readonly html?: string } | number;
  readonly containerStyle?: unknown;
  readonly startInLoadingState?: boolean;
  readonly renderLoading?: () => ReactNode;
  readonly onLoad?: (event: unknown) => void;
  readonly onLoadEnd?: (event: unknown) => void;
  readonly onError?: (event: unknown) => void;
  readonly onMessage?: (event: unknown) => void;
  readonly [prop: string]: unknown;
}
/** What a WebView ref exposes; every method does nothing on Roku. */
export interface WebViewHandle {
  goBack(): void;
  goForward(): void;
  reload(): void;
  stopLoading(): void;
  injectJavaScript(script: string): void;
  requestFocus(): void;
  postMessage(message: string): void;
  clearCache(includeDiskFiles?: boolean): void;
  clearFormData(): void;
  clearHistory(): void;
}
const nothing = (): void => undefined;
export const WebView = blankView<WebViewProps>(
  "react-native-webview",
  "Roku has no web view: render the content with React Native views, play a stream with react-native-video, or show a QR code that opens the page on a phone.",
  {
    style: (props) => [props.containerStyle, props.style],
    methods: (): WebViewHandle => ({
      goBack: nothing,
      goForward: nothing,
      reload: nothing,
      stopLoading: nothing,
      injectJavaScript: nothing,
      requestFocus: nothing,
      postMessage: nothing,
      clearCache: nothing,
      clearFormData: nothing,
      clearHistory: nothing,
    }),
  },
);
export type WebViewMessageEvent = { nativeEvent: { data: string } };
export default WebView;
