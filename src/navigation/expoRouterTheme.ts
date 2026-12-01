// The theme API Expo Router re-exports from React Navigation: `DefaultTheme`,
// `DarkTheme`, `ThemeProvider` and `useTheme`. Nothing here draws; the router's
// navigators ignore themes, and an app's own components read them.
import { createContext, createElement, useContext, type ReactNode } from "react";

type FontStyle = { readonly fontFamily: string; readonly fontWeight: string };
export interface Theme {
  readonly dark: boolean;
  readonly colors: {
    readonly primary: string;
    readonly background: string;
    readonly card: string;
    readonly text: string;
    readonly border: string;
    readonly notification: string;
  };
  readonly fonts: {
    readonly regular: FontStyle;
    readonly medium: FontStyle;
    readonly bold: FontStyle;
    readonly heavy: FontStyle;
  };
}

const fonts: Theme["fonts"] = Object.freeze({
  regular: Object.freeze({ fontFamily: "System", fontWeight: "400" }),
  medium: Object.freeze({ fontFamily: "System", fontWeight: "500" }),
  bold: Object.freeze({ fontFamily: "System", fontWeight: "600" }),
  heavy: Object.freeze({ fontFamily: "System", fontWeight: "700" }),
});
/** The values of React Navigation 7's themes. */
export const DefaultTheme: Theme = Object.freeze({
  dark: false,
  colors: Object.freeze({
    primary: "rgb(0, 122, 255)",
    background: "rgb(242, 242, 242)",
    card: "rgb(255, 255, 255)",
    text: "rgb(28, 28, 30)",
    border: "rgb(216, 216, 216)",
    notification: "rgb(255, 59, 48)",
  }),
  fonts,
});
export const DarkTheme: Theme = Object.freeze({
  dark: true,
  colors: Object.freeze({
    primary: "rgb(10, 132, 255)",
    background: "rgb(1, 1, 1)",
    card: "rgb(18, 18, 18)",
    text: "rgb(229, 229, 231)",
    border: "rgb(39, 39, 41)",
    notification: "rgb(255, 69, 58)",
  }),
  fonts,
});

const ThemeContext = createContext<Theme | null>(null);
export function ThemeProvider({
  value,
  children,
}: {
  readonly value: Theme;
  readonly children?: ReactNode;
}) {
  return createElement(ThemeContext.Provider, { value }, children);
}
/** The nearest theme. Expo Router's own root supplies `DefaultTheme`, so a component
 * outside any `ThemeProvider` gets that one, as it does there. */
export function useTheme(): Theme {
  return useContext(ThemeContext) ?? DefaultTheme;
}
