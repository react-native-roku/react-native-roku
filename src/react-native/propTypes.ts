import { degraded } from "../host/degrade";

/**
 * React Native removed `ViewPropTypes`, `TextPropTypes`, `ImagePropTypes`, `ColorPropType`,
 * `EdgeInsetsPropType` and `PointPropType` in 0.68; the package
 * `deprecated-react-native-prop-types` keeps them for libraries that were never
 * updated (react-native-snap-carousel reads `ViewPropTypes.style`). They are exported here
 * so such a library imports, with validators that accept every value: Roku does not
 * check props, and a check that rejected a prop would only print a warning.
 * The first check says so once in development.
 */
export type PropTypeValidator = {
  (props: Record<string, unknown>, propName: string, componentName?: string): null;
  isRequired: PropTypeValidator;
};

function accept(): null {
  degraded(
    "C32_PLATFORM_API",
    "ViewPropTypes and the other React Native prop type objects were removed in React Native 0.68 and check nothing on Roku; they accept every value.",
    "C32_PLATFORM_API:PropTypes",
  );
  return null;
}
function validator(): PropTypeValidator {
  const check = ((): null => accept()) as unknown as PropTypeValidator;
  check.isRequired = check;
  return check;
}
const shapes = (names: readonly string[]): Readonly<Record<string, PropTypeValidator>> =>
  Object.freeze(Object.fromEntries(names.map((name) => [name, validator()])));

const accessibility = [
  "accessible",
  "accessibilityLabel",
  "accessibilityHint",
  "accessibilityRole",
  "accessibilityState",
  "accessibilityValue",
  "accessibilityActions",
  "onAccessibilityAction",
  "accessibilityLiveRegion",
  "accessibilityElementsHidden",
  "accessibilityIgnoresInvertColors",
  "accessibilityViewIsModal",
  "importantForAccessibility",
  "onAccessibilityEscape",
  "onAccessibilityTap",
  "onMagicTap",
  "aria-label",
  "aria-hidden",
  "aria-live",
  "aria-modal",
  "role",
] as const;
const touch = [
  "onStartShouldSetResponder",
  "onMoveShouldSetResponder",
  "onResponderGrant",
  "onResponderMove",
  "onResponderRelease",
  "onResponderTerminate",
  "onResponderTerminationRequest",
  "onStartShouldSetResponderCapture",
  "onMoveShouldSetResponderCapture",
  "onTouchStart",
  "onTouchMove",
  "onTouchEnd",
  "onTouchCancel",
  "onTouchEndCapture",
  "pointerEvents",
  "hitSlop",
] as const;
const base = [
  "style",
  "testID",
  "nativeID",
  "onLayout",
  "collapsable",
  "needsOffscreenAlphaCompositing",
  "removeClippedSubviews",
  "renderToHardwareTextureAndroid",
  "shouldRasterizeIOS",
  "focusable",
  "tabIndex",
  "id",
] as const;

export const ViewPropTypes = shapes([...base, ...accessibility, ...touch]);
export const TextPropTypes = shapes([
  ...[
    "style",
    "testID",
    "nativeID",
    "onLayout",
    "onPress",
    "onLongPress",
    "numberOfLines",
    "ellipsizeMode",
    "selectable",
    "allowFontScaling",
    "adjustsFontSizeToFit",
    "minimumFontScale",
    "maxFontSizeMultiplier",
    "suppressHighlighting",
    "textBreakStrategy",
    "selectionColor",
    "dataDetectorType",
    "lineBreakMode",
    "disabled",
    "android_hyphenationFrequency",
  ],
  ...accessibility,
]);
export const ImagePropTypes = shapes([
  ...[
    "style",
    "source",
    "defaultSource",
    "resizeMode",
    "resizeMethod",
    "blurRadius",
    "fadeDuration",
    "capInsets",
    "onLoad",
    "onLoadStart",
    "onLoadEnd",
    "onError",
    "onProgress",
    "onPartialLoad",
    "testID",
    "borderRadius",
    "tintColor",
    "loadingIndicatorSource",
    "progressiveRenderingEnabled",
    "height",
    "width",
    "alt",
    "crossOrigin",
    "referrerPolicy",
    "src",
    "srcSet",
  ],
  ...accessibility,
]);
export const ColorPropType: PropTypeValidator = validator();
export const EdgeInsetsPropType: PropTypeValidator = validator();
export const PointPropType: PropTypeValidator = validator();
