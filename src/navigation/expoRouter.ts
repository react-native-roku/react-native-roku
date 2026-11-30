// Expo Router's API on a Roku. File-based routes (`ExpoRoot` with the app's route
// context, which the build makes for an app with an `app` folder) render Stack,
// Tabs and Slot as navigators that keep the screens a push covered mounted and
// hidden. A hand-built `RouterStore` with `RokuRouterProvider` still works for apps that
// draw their own shell.
export type { Href, LinkProps, RokuNavigation, ScreenIdentity } from "./routerContext";
export {
  Link,
  Redirect,
  RokuRouterProvider,
  SplashScreen,
  router,
  useFocusEffect,
  useGlobalSearchParams,
  useIsFocused,
  useLocalSearchParams,
  useNavigation,
  usePathname,
  useRootNavigation,
  useRootNavigationState,
  useRouter,
  useSegments,
} from "./routerContext";
export type { ExpoRootProps, RouteContext, StackProps, TabBarProps, TabsProps } from "./navigators";
export { ErrorBoundary, ExpoRoot, Slot, Stack, Tabs } from "./navigators";
