# Failure policy

An established React Native app that adds Roku must just work. This is the
rule react-native-roku follows when a React Native feature cannot be drawn or
done exactly on a Roku, and the audit that applies it to every error code in
`src`.

An app can opt into a stricter answer with `strictFallbackCodes` in
`roku.config.json`. An omitted or empty list uses the decisions below.
For example, `{"strictFallbackCodes":["C05_LIST_VIEWABILITY_PAIRS"]}` rejects
multiple FlatList viewability pairs. The same option accepts `C03_VIEW_ID`,
`C03_GAP`, `C04_RASTER_SIZE`, `C03_NATIVE_COMPONENT` and `C21_MMKV_ENCRYPTION` independently.
A selected condition throws a `RokuHostError` in development and production.

## Rule 1

Never crash on something React Native apps normally do.

- A cosmetic or approximate feature degrades. It does the closest reasonable
  thing, and says so once in development: one `console.warn` for each kind,
  with the error code and what react-native-roku did instead. Production builds
  (`__DEV__` false) are silent, and the reporting code is left out of the
  bundle.
- It throws only where continuing would be wrong: data loss, security,
  impossible or misleading semantics (a request whose result the app would act
  on wrongly), or a programmer error that React Native itself throws for.

The helper is `degraded(code, did, kind?)` in `src/host/degrade.ts`. The code is
the one the same case used to throw, so a warning and an old error read alike,
and `compatibility/react-native/*/status.json` still names it.

### Tests for a decision

1. Does React Native do something sensible here (ignore the prop, use its
   default, resolve `false`, draw nothing)? Do that.
2. Would the app act on a made-up answer (a date, a file, a credential, a
   position)? Throw.
3. Does the failure lose data or weaken security (a dropped cookie is not; an
   ignored `requireAuthentication` is)? Throw.
4. Is it an invalid argument that React Native also rejects? Throw.

### Android and iOS only APIs

Cross-platform code imports these and calls them behind `Platform.OS` checks, so
every one imports on Roku. Using one has three tiers:

1. Where Roku has a real equivalent, map to it: `TouchableNativeFeedback` acts
   as `TouchableOpacity`. The rest are follow-ups (see the
   [roadmap](roadmap.md)): `ActionSheetIOS` as an option dialog,
   `ToastAndroid` as a toast overlay, `DrawerLayoutAndroid` with a left drawer.
2. Otherwise do what React Native does on a platform without the API, and warn
   once with `C32_PLATFORM_API`.
3. Throw only when a made-up answer would make the app act wrongly.

| API                                                                                                        | On Roku                                                                                                                | React Native on a platform without it                                                            |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `PermissionsAndroid`                                                                                       | `check` resolves `false`, `request` resolves `"denied"`, `requestMultiple` resolves `{}`                               | Same, with a warning that the module works only on Android (`PermissionsAndroid.js`).            |
| `ToastAndroid`                                                                                             | `show*` do nothing                                                                                                     | iOS warns that it is not supported and shows nothing (`ToastAndroid.ios.js`).                    |
| `ActionSheetIOS`                                                                                           | Methods do nothing; no option is chosen                                                                                | Android has no native module, so a call can only do nothing.                                     |
| `Settings`                                                                                                 | `get` gives `null`, `set` and `clearWatch` do nothing, `watchKeys` gives `-1`                                          | Android warns "Settings is not yet supported on Android" and does the same.                      |
| `Clipboard`                                                                                                | `getString` resolves `""`, `setString` does nothing                                                                    | An empty clipboard.                                                                              |
| `Networking`                                                                                               | `abortRequest`, `addListener`, `clearCookies` are inert; `sendRequest` throws                                          | Internal to React Native; a request that never answers would be wrong.                           |
| `PushNotificationIOS`                                                                                      | No permissions, no notifications, no initial notification; every setter does nothing                                   | A platform without APN delivers none.                                                            |
| `TouchableNativeFeedback`                                                                                  | Acts as `TouchableOpacity`; the statics give Android's shapes, `canUseNativeForeground` false                          | Off Android (RN 0.86) it still handles presses on its child, without the ripple or a warning.    |
| `DrawerLayoutAndroid`                                                                                      | Draws its children in a View, no drawer                                                                                | iOS draws `UnimplementedView`: the children in a plain View.                                     |
| `ProgressBarAndroid`                                                                                       | A spinner when indeterminate, nothing when determinate                                                                 | iOS draws `UnimplementedView`.                                                                   |
| `InputAccessoryView`                                                                                       | Draws nothing                                                                                                          | Android warns it is iOS only and draws nothing.                                                  |
| `Touchable.Mixin`, `renderDebugView`                                                                       | An empty mixin; no debug view                                                                                          | Removed from React Native.                                                                       |
| `DynamicColorIOS`, `PlatformColor`                                                                         | The light color; transparent                                                                                           | Android's `DynamicColorIOS` throws; a platform color it cannot resolve is unset.                 |
| `unstable_NativeView`, `unstable_NativeText`, `unstable_TextAncestorContext`                               | The View, Text and Text-ancestor context Roku uses                                                                     | Their own host components.                                                                       |
| `unstable_VirtualView`, `unstable_VirtualColumn`, `unstable_VirtualRow`                                    | Children drawn in a View                                                                                               | Experimental.                                                                                    |
| `unstable_VirtualArray`                                                                                    | A read-only view of the array-like with `at` and `size`                                                                | Experimental.                                                                                    |
| `unstable_getScrollParent`                                                                                 | `null`                                                                                                                 | No scroll parent is `null`.                                                                      |
| `usePressability`                                                                                          | Gives handlers that call the config's `onFocus`, `onBlur` and press callbacks, with one warning; a View is not pressed | Internal to React Native; tamagui calls it. Pressable is the way to press on Roku.               |
| `unstable_createVirtualCollectionView`, `unstable_VirtualColumnGenerator`                                  | Still throw `C32_PLATFORM_API`                                                                                         | No honest fake exists.                                                                           |
| `ViewPropTypes`, `TextPropTypes`, `ImagePropTypes`, `ColorPropType`, `EdgeInsetsPropType`, `PointPropType` | Validators that accept every value, with one warning                                                                   | Removed in React Native 0.68; `deprecated-react-native-prop-types` keeps them for old libraries. |

Libraries with no Roku equivalent (`react-native-webview`, `react-native-maps`,
`react-native-google-cast`, `react-native-youtube-iframe`, `@shopify/react-native-skia`,
`react-native-share`) follow the same tiers under `C32_PLATFORM_API`: an empty
view with the given style, no success callback for something that did not
happen, the not-available answer from hooks, and a rejection where a made-up
answer would send the app the wrong way (a map snapshot, a Cast action). So does
`LayoutAnimation.configureNext`, which applies the next layout at once. So do the
Expo Router and gesture-handler subpaths: `NativeTabs` ignores options that only
change the platform's own tab bar and draws no icon for `sf`, `xcasset`, `drawable`
or `md` icons, `NavigationContainer` from `expo-router/react-navigation` draws its
children, `Swipeable` and `ReanimatedSwipeable` draw their children without swipe
actions, and a `react-native-keyevent` listener set before any app is mounted
receives no keys, each with one warning. See
[compatibility](compatibility.md#libraries-with-no-roku-equivalent).

Where this table cites a React Native file, it describes what that file does
for the platform named; the React Native sources are not vendored here, so the
test for each row (`src/react-native/platformOnly.test.ts`) checks the Roku
behavior, and a change in React Native shows up in the next surface report.

## Audit

Every code that `src` raises, grouped by area. `KEEP` throws, `DEGRADE` does the
closest reasonable thing with one development warning, and `MIXED` has both:
the reason says which case is which. Some codes are raised in several places;
the decision covers each place named in its reason.

The table classifies 220 codes with 111 KEEP, 82 DEGRADE and 27 MIXED. Counts include a few codes that are not thrown with `RokuHostError`: the font face codes in `fontFaces.mjs`, `C05_LIST_KEY` (already a warning) and `C32_PLATFORM_API`.

### Host and environment

| Code                   | Decision | Reason or fallback                                                                                                                                                                                                                                                  |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C01_ENVIRONMENT`      | MIXED    | `Dimensions.get` (and `PixelRatio`) before any root mounts gives the last mounted size, or 1920x1080, with one warning, so libraries that read it at import load (DEGRADE). Roots that disagree about the viewport or system state are a host setup mistake (KEEP). |
| `C01_HOST`             | KEEP     | A primitive outside a native root is a programmer error; React Native also fails there.                                                                                                                                                                             |
| `C03_VIEWPORT`         | KEEP     | Unknown `Dimensions` source or event and a non-positive viewport: React Native's `Dimensions` throws for the same calls, and no layout exists without a viewport.                                                                                                   |
| `C03_VIEW_HANDLE`      | KEEP     | A handle that names no mounted view is a programmer error.                                                                                                                                                                                                          |
| `RETIRED_VIEW`         | DEGRADE  | After unmount, setNativeProps, scrolling and flashing scroll indicators do nothing. A replacement with the same ID keeps its own props and offsets.                                                                                                                 |
| `C03_VIEW_ID`          | DEGRADE  | Two views with one `nativeID`, as in React Native: the first one placed keeps it, so relations and `findNodeHandle` resolve to it; later ones are placed as `id~2`, `id~3`. Pressable focus and activation follow the placed ID.                                    |
| `C03_ACCESSIBILITY`    | KEEP     | An invalid argument to the imperative accessibility API.                                                                                                                                                                                                            |
| `C03_POINTER_EVENTS`   | KEEP     | An invalid argument to the imperative pointer-events API.                                                                                                                                                                                                           |
| `C03_IMPERATIVE_PROPS` | MIXED    | `setNativeProps` with a style or prop Roku does not bind is ignored with a warning (DEGRADE); a value Roku cannot apply to `opacity`, `width`, `height` or `pointerEvents` still throws (invalid argument).                                                         |
| `C03_IGNORED_PROP`     | DEGRADE  | Ignored visual props, styles and text measurement callbacks on View, Pressable, Text, TextInput, ScrollView and Image warn once per name in development and suggest an alternative. Disabled settings are silent.                                                   |
| `C07_FOCUS_TAG`        | KEEP     | An invalid view tag for `nextFocus*`; React Native rejects it too.                                                                                                                                                                                                  |

### Layout and transforms

| Code                   | Decision | Reason or fallback                                                                                                                                                                    |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C03_LAYOUT_TREE`      | KEEP     | A disposed or duplicated layout node is a programmer error.                                                                                                                           |
| `C03_LAYOUT_VALUE`     | DEGRADE  | Numeric strings give points. Invalid lengths and ratios are unset, negative sizes use 0 and unknown words use defaults. `alignContent: space-evenly` uses `space-around`.             |
| `C03_GAP`              | DEGRADE  | Negative and percentage gaps use 0. Unreadable rowGap and columnGap values fall back to gap. The bundled Yoga supports point gutters.                                                 |
| `C03_TEXT_CHILDREN`    | KEEP     | Measured text that also owns layout children has two owners for its size; a programmer error in the renderer's own tree.                                                              |
| `C03_SAFE_AREA`        | MIXED    | Negative or non-numeric insets are invalid (KEEP). Relative padding on an inset edge uses available point padding with the actual inset (DEGRADE).                                    |
| `C03_TRANSFORM`        | DEGRADE  | An operation Roku cannot draw (`rotateX`, `skew`, `matrix`, `perspective`, non-finite numbers), a malformed entry or a string transform is skipped; the other operations still apply. |
| `C03_TRANSFORM_ORIGIN` | DEGRADE  | A depth is ignored; an unreadable coordinate or wrong coordinate count uses the center.                                                                                               |
| `C03_TRANSFORM_SHEAR`  | DEGRADE  | A skewing result is drawn with its rotation and scale and without the skew.                                                                                                           |

### Appearance: borders, surfaces, colors, gradients

| Code                  | Decision | Reason or fallback                                                                                                                                                                                                                                                                        |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C03_BORDER`          | DEGRADE  | Invalid widths use 0 for layout and paint. Other sides still draw. Dashed and dotted strokes draw solid with a warning when the border has visible paint.                                                                                                                                 |
| `C03_ROUNDED_SURFACE` | DEGRADE  | An invalid or percentage radius makes that corner square. Use a radius in points for circular corners. Devices without the OS 16 OpenGL Effect draw square corners.                                                                                                                       |
| `C03_ROUNDED_BORDER`  | DEGRADE  | Sides that differ in color or width: the inset uses `borderWidth` and a rounded border draws in the color of its first side.                                                                                                                                                              |
| `C03_ROUNDED_CLIP`    | DEGRADE  | Without the corner-mask assets or a bitmap provider, children are not clipped to the rounded corners.                                                                                                                                                                                     |
| `C03_GRADIENT`        | MIXED    | No Effect capability: the view is filled with the average of the colors; more than 8 colors keep 8; stops that do not match are spread evenly; out-of-range or unordered stops and equal endpoints are clamped, ordered or drawn top to bottom (DEGRADE). Fewer than two colors draw one. |
| `C03_GRADIENT_DITHER` | DEGRADE  | `dither={false}` is ignored; the Effect has no switch.                                                                                                                                                                                                                                    |
| `C05_COLOR`           | DEGRADE  | A color Roku cannot parse draws as transparent, as React Native leaves the property unset.                                                                                                                                                                                                |
| `C05_PLATFORM_COLOR`  | DEGRADE  | `PlatformColor` draws as transparent; `DynamicColorIOS` gives its light color; `processColor` gives `undefined`.                                                                                                                                                                          |
| `C05_NATIVEWIND`      | DEGRADE  | `className` that reached a primitive without style interop is ignored, as React Native ignores it.                                                                                                                                                                                        |
| `C05_STYLE`           | KEEP     | A numeric style id needs a registry that does not exist on Roku; the style cannot be recovered.                                                                                                                                                                                           |
| `C03_SPINNER_SIZE`    | DEGRADE  | `ActivityIndicator` sizes outside (0, 512] are clamped into it.                                                                                                                                                                                                                           |
| `C03_MODAL_ANIMATION` | DEGRADE  | An unknown `animationType` shows the modal without animation, as React Native does.                                                                                                                                                                                                       |
| `C03_FLASH_LIST`      | DEGRADE  | `masonry` is ignored; the items lay out in `numColumns` equal-height rows.                                                                                                                                                                                                                |
| `C03_ALERT`           | MIXED    | More than three buttons: the first three show, as Android's dialog does (DEGRADE); a non-string title is an invalid argument (KEEP).                                                                                                                                                      |
| `C03_BUTTON_TITLE`    | KEEP     | React Native's `Button` also requires a string title.                                                                                                                                                                                                                                     |

### Expo, device and native modules

| Code                    | Decision | Reason or fallback                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C03_EXPO_APPLICATION`  | MIXED    | `getAndroidId` and `getInstallReferrerAsync` answer an empty string (DEGRADE); install and update times are unknown and still reject, because a made-up date would be acted on.                                                                                                                                                                                                                                |
| `C03_EXPO_DEVICE`       | KEEP     | Uptime and memory limits are unknown on Roku; a made-up number would be acted on.                                                                                                                                                                                                                                                                                                                              |
| `C03_DEVICE_INTEGRITY`  | KEEP     | An unavailable integrity fact fails as unknown. Roku supplies a device model and channel identity for the supported checks.                                                                                                                                                                                                                                                                                    |
| `C03_LOCALIZE_SETTINGS` | DEGRADE  | `openAppLanguageSettings` opens nothing and resolves.                                                                                                                                                                                                                                                                                                                                                          |
| `C03_NATIVE_COMPONENT`  | DEGRADE  | A native component without a Roku view manager (`requireNativeComponent`, `codegenNativeComponent`, `NativeComponentRegistry`, and the private `react-native/Libraries/...` paths that alias them) draws its children in a View; commands are dropped.                                                                                                                                                         |
| `C03_NATIVE_MANAGER`    | DEGRADE  | `UIManager.dispatchViewManagerCommand` has no view to send to and is dropped.                                                                                                                                                                                                                                                                                                                                  |
| `C03_NATIVE_MODULE`     | DEGRADE  | `registerCallableModule` warns and leaves the registration inactive. Required unknown React Native modules throw. Reviewed shims warn in development. Unsupported operations on these shims and missing Expo modules throw or reject. Explicitly missing native event modules use JavaScript subscriptions. A library `setup` file that throws warns once, naming the package and library, and the app starts. |
| `C03_NATIVE_REGISTRY`   | KEEP     | `registerNativeModule` or `registerNativeComponent` was called twice for one name. Two owners for one native module or view is a programmer error, and the build reports the same clash between two installed libraries.                                                                                                                                                                                       |
| `C03_NATIVE_PROTECTION` | KEEP     | A missing native module refuses encryption, authentication and other protection methods.                                                                                                                                                                                                                                                                                                                       |

### Text and fonts

| Code                     | Decision | Reason or fallback                                                                                                                                                                                                             |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `C04_FONT_ASSET`         | MIXED    | A `fontFamily` the build did not package draws in the default family; `expo-font` `loadAsync` and `useFonts` succeed (DEGRADE). A missing default family, or a raster request for an unpackaged font, is a build error (KEEP). |
| `C04_FONT_VARIANT_ASSET` | DEGRADE  | A `fontVariant` without its packaged file draws the plain face.                                                                                                                                                                |
| `C04_FONT_VARIANT`       | DEGRADE  | The renderer accepts an array or a space-separated string. A variant other than tabular-nums draws the plain face.                                                                                                             |
| `C04_FONT_WEIGHT`        | DEGRADE  | A weight that is not a multiple of 100 draws the nearest step; an unknown word draws regular.                                                                                                                                  |
| `C04_FONT_STYLE`         | DEGRADE  | A `fontStyle` other than `normal` or `italic` draws upright.                                                                                                                                                                   |
| `C04_FONT_FACE`          | KEEP     | A configured face group with no faces, or an ambiguous italic mapping, is a `roku.config.json` mistake.                                                                                                                        |
| `C04_FONT_FACE_CONFIG`   | KEEP     | Invalid font face configuration is caught at build and start-up.                                                                                                                                                               |
| `C04_FONT_DISPOSED`      | KEEP     | Using disposed font resources is a lifecycle error.                                                                                                                                                                            |
| `C04_FONT_LIMIT`         | KEEP     | The font resource budget protects device memory.                                                                                                                                                                               |
| `C04_FONT_METRICS`       | KEEP     | The font engine returned invalid metrics; laying out on them would be wrong.                                                                                                                                                   |
| `C04_FONT_PENDING`       | KEEP     | Metrics requested before readiness is an internal ordering error.                                                                                                                                                              |
| `C04_FONT_SIZE`          | MIXED    | Numeric strings use points. Non-positive sizes use a one-point font with zero default line height. Invalid sizes use 14. Raw system font requests still require a positive size.                                               |
| `C04_FONT_TIMEOUT`       | MIXED    | The SDK uses its native system font if a packaged face misses the readiness deadline. Host providers without native fallback report the timeout.                                                                               |
| `C04_INLINE_ATTACHMENT`  | DEGRADE  | A native view embedded in Text keeps its text descendants and omits its non-text drawing.                                                                                                                                      |
| `C04_INLINE_CONTENT`     | KEEP     | Internal: inline text on a node that is not text.                                                                                                                                                                              |
| `C04_INLINE_FONT`        | KEEP     | Mixed text needs the exact packaged font file; resolved by the font fallback above.                                                                                                                                            |
| `C04_INLINE_LAYOUT`      | KEEP     | Internal: inline paragraphs need measured native lines.                                                                                                                                                                        |
| `C04_INLINE_LINES`       | DEGRADE  | A mixed paragraph keeps its first 512 native lines. A smaller requested line limit still wins.                                                                                                                                 |
| `C04_INLINE_RASTER`      | MIXED    | Tracked or shadowed mixed text without the multi-run raster adapter draws without spacing or shadow (DEGRADE); a raster provider without the inline port is a host mismatch (KEEP).                                            |
| `C04_INLINE_RUNS`        | MIXED    | Mixed paragraphs use the 64th style for later runs. The native raster port still requires 1 to 64 runs per draw.                                                                                                               |
| `C04_INLINE_SIZE`        | DEGRADE  | A mixed paragraph keeps up to 32,768 code points, ending at a grapheme boundary.                                                                                                                                               |
| `C04_INLINE_WRAP`        | MIXED    | Mixed text on one line that has a newline or is wider than its box draws on one line, clipped (DEGRADE); a raster line that cannot fit one line is internal (KEEP).                                                            |
| `C04_INPUT_TEXT`         | DEGRADE  | TextInput ignores non-string values, defaults and native text updates. A string default or the current uncontrolled draft remains usable.                                                                                      |
| `C04_LETTER_SPACING`     | DEGRADE  | Numeric strings use points. Spacing outside the native range, that would reverse a glyph, or that has no glyph-run renderer draws the line whole, without spacing.                                                             |
| `C04_TEXT_ALIGN`         | DEGRADE  | Justify and unknown alignments draw left. Start and end use the explicit writingDirection or direction on Text. Auto draws left.                                                                                               |
| `C04_TEXT_ELLIPSIS`      | DEGRADE  | An unknown `ellipsizeMode` uses `tail`. Native styled runs also use `tail`. Plain text supports `clip` and, for a single line, `head` and `middle`.                                                                            |
| `C04_TEXT_LINES`         | DEGRADE  | Numeric strings count as numbers. Fractional line counts round down. A negative, zero or unreadable count leaves the text unlimited.                                                                                           |
| `C04_TEXT_METRICS`       | MIXED    | Negative line heights use 0. Non-finite heights use the font height. Missing or invalid host metrics and constraints still fail.                                                                                               |
| `C04_TEXT_RASTER`        | DEGRADE  | Letter spacing or a text shadow on a root without a raster provider draws plain text.                                                                                                                                          |
| `C04_TEXT_RUNS`          | KEEP     | Internal: styled runs on a plain label.                                                                                                                                                                                        |
| `C04_TEXT_SHADOW`        | DEGRADE  | Invalid shadow offsets and negative or nonfinite radii become zero. Bitmap blur is limited to 32. Native labels keep the offset and omit blur.                                                                                 |
| `C04_TEXT_TRANSFORM`     | DEGRADE  | An unknown `textTransform` draws the text as written.                                                                                                                                                                          |

### Text rasters and bitmaps

The raster provider rejects a draw that it cannot produce within its native limits.
The renderer retries that draw once. If both attempts fail, text uses a plain native
label, a decorative graphic leaves its box empty, and a rounded mask shows its
children unclipped. Each fallback reports one development warning per kind.
If the native Poster refuses the generated image or fails to report readiness within
the image decoder deadline, the renderer retries its display once and uses the same
fallback. MaskGroup reports positive bitmap dimensions instead of a load status.
A mask retries its address in a separate commit, so its children keep their mounted
state and focus. The provider still checks invalid and oversized bitmaps.

| Code                       | Decision | Reason or fallback                                                                           |
| -------------------------- | -------- | -------------------------------------------------------------------------------------------- |
| `C04_NATIVE_RASTER`        | KEEP     | The native raster reported an error.                                                         |
| `C04_PNG`                  | KEEP     | Internal: invalid bitmap geometry.                                                           |
| `C04_RASTER_BUDGET`        | KEEP     | The provider refuses allocations beyond the raster budget.                                   |
| `C04_RASTER_DISPOSED`      | KEEP     | Using retired raster resources is a lifecycle error.                                         |
| `C04_RASTER_ENCODING`      | KEEP     | Corrupt native bitmap data.                                                                  |
| `C04_RASTER_FONT_SIZE`     | KEEP     | The native font cannot fit the bitmap budget.                                                |
| `C04_RASTER_GEOMETRY`      | KEEP     | Non-finite raster geometry is invalid.                                                       |
| `C04_RASTER_NAMESPACE`     | KEEP     | Internal: invalid temporary raster namespace.                                                |
| `C04_RASTER_PATH`          | KEEP     | Internal: invalid temporary raster path.                                                     |
| `C04_RASTER_PIXELS`        | KEEP     | Corrupt or mismatched native bitmap data.                                                    |
| `C04_RASTER_PROTOCOL`      | KEEP     | Native components built for another package version; rebuild.                                |
| `C04_RASTER_SIZE`          | DEGRADE  | A text raster over 2048 px is drawn from a smaller bitmap (softer text) instead of throwing. |
| `C04_RASTER_TIMEOUT`       | KEEP     | The native raster operation timed out: a device failure.                                     |
| `C04_RASTER_TIMER_CLEANUP` | DEGRADE  | A retired deadline could not be cleared. The actual raster operation result is preserved.    |

### Lists and scrolling

| Code                          | Decision | Reason or fallback                                                                                                                                            |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C05_LIST_ANCHOR`             | KEEP     | An invalid `minIndexForVisible` is an invalid argument.                                                                                                       |
| `C05_LIST_AXIS`               | KEEP     | React Native's FlatList throws for `numColumns` with `horizontal`.                                                                                            |
| `C05_LIST_AXIS_CHANGE`        | KEEP     | Changing the axis of a mounted list needs a new `key`; there is no way to continue.                                                                           |
| `C05_LIST_BATCH`              | KEEP     | Invalid batching numbers are invalid arguments.                                                                                                               |
| `C05_LIST_COLUMNS`            | KEEP     | React Native's FlatList rejects an invalid `numColumns`.                                                                                                      |
| `C05_LIST_COLUMNS_CHANGE`     | KEEP     | React Native's FlatList throws when `numColumns` changes on the fly.                                                                                          |
| `C05_LIST_COLUMNS_STYLE`      | KEEP     | React Native's FlatList throws for `columnWrapperStyle` on a single column.                                                                                   |
| `C05_LIST_COUNT`              | KEEP     | `getItemCount` must return a non-negative integer, as React Native requires.                                                                                  |
| `C05_LIST_GEOMETRY`           | KEEP     | Inconsistent `getItemLayout` geometry; positions would be wrong.                                                                                              |
| `C05_LIST_INDEX`              | KEEP     | React Native's `scrollToIndex` and `initialScrollIndex` reject an index outside the data.                                                                     |
| `C05_LIST_INITIAL_LAYOUT`     | DEGRADE  | `initialScrollIndex` without `getItemLayout`, or past the data: the list starts at the top.                                                                   |
| `C05_LIST_INSET`              | KEEP     | Invalid leading padding is an invalid value.                                                                                                                  |
| `C05_LIST_INVERTED`           | DEGRADE  | `inverted` on FlatList, SectionList or VirtualizedList draws the rows in their normal order.                                                                  |
| `C05_LIST_KEY`                | DEGRADE  | Already a warning: repeated keys get generated keys.                                                                                                          |
| `C05_LIST_RENDER_ITEM`        | KEEP     | React Native's SectionList also fails without a `renderItem`.                                                                                                 |
| `C05_LIST_VIEWABILITY_CHANGE` | KEEP     | React Native's FlatList throws when viewability changes on the fly.                                                                                           |
| `C05_LIST_VIEWABILITY_CONFIG` | KEEP     | An invalid viewability threshold is an invalid argument.                                                                                                      |
| `C05_LIST_VIEWABILITY_PAIRS`  | DEGRADE  | A list tracks one viewability configuration: the first pair of `viewabilityConfigCallbackPairs` is honored and the others are never called, with one warning. |
| `C05_SCROLL_ATTACHMENT`       | KEEP     | Scrolling before the scroll owner attached is an internal ordering error.                                                                                     |
| `C05_SCROLL_OFFSET`           | DEGRADE  | Bad offsets go to the start. One number scrolls on the active axis. Two numbers use Roku's x, y order with a warning to use named offsets.                    |

### Animation

| Code                   | Decision | Reason or fallback                                                                                                                                                                      |
| ---------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C06_ANIMATED_EVENT`   | KEEP     | `Animated.event` values must be numeric, as in React Native.                                                                                                                            |
| `C06_ANIMATION_CONFIG` | KEEP     | Invalid animation configuration is an invalid argument.                                                                                                                                 |
| `C06_ANIMATION_CYCLE`  | KEEP     | A derived value that depends on itself never settles.                                                                                                                                   |
| `C06_ANIMATION_LOOP`   | DEGRADE  | An animation that repeatedly finishes immediately advances one cycle per frame, with one warning.                                                                                       |
| `C06_ANIMATION_REPEAT` | KEEP     | Invalid counts or top-level reverse repeats of composed animations and decay fail. Nested unsupported reverse repeats warn and run one forward pass. Timing and spring can reverse.     |
| `C06_ANIMATION_VALUE`  | MIXED    | `Animated.divide` by zero gives 0 with a warning (DEGRADE); values that cannot be animated or interpolated stay invalid arguments (KEEP).                                               |
| `C06_COMMAND`          | DEGRADE  | A native command a view lacks is not sent, as Reanimated's `dispatchCommand` does.                                                                                                      |
| `C06_DURATION`         | KEEP     | Invalid durations are invalid arguments.                                                                                                                                                |
| `C06_EASING`           | KEEP     | React Native's `Easing.bezier` throws for the same values.                                                                                                                              |
| `C06_LAYOUT_ANIMATION` | DEGRADE  | Reanimated's `entering`, `exiting` and `layout` props and the builders (`FadeIn`, `LinearTransition`, `Keyframe`) are accepted and not drawn; views appear, disappear and move at once. |
| `C06_INTERPOLATE`      | KEEP     | React Native's `interpolate` throws for non-matching or non-increasing ranges.                                                                                                          |

### Input and keyboard

| Code                        | Decision | Reason or fallback                                                                                                                                                                       |
| --------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C07_BACK_EVENT`            | DEGRADE  | An unknown `BackHandler` event gives a subscription that never fires.                                                                                                                    |
| `C07_EXIT`                  | DEGRADE  | `BackHandler.exitApp` does nothing without an exit capability, as on iOS.                                                                                                                |
| `C07_INPUT_DELAY`           | MIXED    | Pressable and Text use 10 ms for negative delays and the 500 ms default for nonfinite delays. A raw input target still requires a valid delay.                                           |
| `C07_INPUT_DISPOSED`        | KEEP     | Using a disposed input port is a lifecycle error.                                                                                                                                        |
| `C07_INPUT_HOST`            | KEEP     | Pressable, TV events and pressable Text need an input port; a root without one is a host setup mistake.                                                                                  |
| `C07_INPUT_ID`              | MIXED    | Mounted Pressables use their distinct native tags and the placement IDs assigned under C03_VIEW_ID. Direct input-port registrations with no distinct placement still require unique IDs. |
| `C07_INPUT_ROOT`            | KEEP     | One input port cannot serve two roots.                                                                                                                                                   |
| `C07_KEYBOARD_EVENT`        | DEGRADE  | An unknown `Keyboard` event gives a subscription that never fires.                                                                                                                       |
| `C07_TEXT_ENTRY`            | MIXED    | Shorten long titles. Keep the field when a port is missing or a controlled update fails. Invalid host requests and failed imperative updates still throw.                                |
| `C07_TEXT_ENTRY_MAX_LENGTH` | DEGRADE  | TextInput clamps the keyboard limit and omits a split surrogate at the cutoff. Drafts longer than the native limit warn once.                                                            |
| `C07_TEXT_PRESS`            | DEGRADE  | `onPress` on nested `Text` is ignored; the outer `Text` keeps its handler.                                                                                                               |

### Images

A fitted Image with RN `resizeMethod="resize"` or Expo `enforceEarlyResizing`
asks the native Poster to decode to its layout box, bounded by the viewport.
Prefetch limits its hidden decode to the viewport. Intrinsic size queries
continue to return the original dimensions.

`Image` ignores children and warns once in development. To place content over
an image, wrap an absolutely positioned `Image` and its siblings in a `View`.

| Code                   | Decision | Reason or fallback                                                                                                                                                                                                  |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C08_IMAGE_ASSET`      | MIXED    | Blank sources are skipped. resolveAssetSource returns an empty URI for unusable lists or objects and null for numeric IDs. Blank getSize rejects, prefetch returns false. Invalid registrations and modules throw.  |
| `C08_IMAGE_CACHE`      | DEGRADE  | Cache queries return no entries and clears return false. Cache-only HTTP images are skipped to avoid a network load. Other policies use the device default.                                                         |
| `C08_IMAGE_FIT`        | DEGRADE  | Unknown resizeMode or contentFit draws cover. Unknown objectFit leaves resizeMode in charge. Repeat shows one image because the Poster cannot tile.                                                                 |
| `C08_IMAGE_HEADERS`    | DEGRADE  | Source `headers` are dropped because the Poster cannot send them; the image may fail to load and `onError` says so. The request is sent without the credential, never with a wrong one.                             |
| `C08_IMAGE_LOAD`       | MIXED    | HTTP images needing a body or non-GET method are skipped with an error callback. Image waits for valid bitmap sizes. Native load errors still reach onError or a rejected promise.                                  |
| `C08_IMAGE_NO_ROOT`    | KEEP     | A rejected promise: `getSize` cannot run without a mounted root.                                                                                                                                                    |
| `C08_IMAGE_POSITION`   | DEGRADE  | A non-center `contentPosition` draws centered.                                                                                                                                                                      |
| `C08_IMAGE_RETIRED`    | KEEP     | A rejected promise when the screen closed during loading.                                                                                                                                                           |
| `C08_IMAGE_TIMEOUT`    | KEEP     | A rejected promise: the image did not load.                                                                                                                                                                         |
| `C08_IMAGE_TRANSITION` | DEGRADE  | `transition` draws the image without the fade.                                                                                                                                                                      |

### Navigation and linking

| Code                     | Decision | Reason or fallback                                                                                                                    |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `C09_DISMISS`            | KEEP     | An invalid dismiss count is an invalid argument.                                                                                      |
| `C09_EXTERNAL_URL`       | MIXED    | `Linking.openSettings` opens nothing (DEGRADE); `Linking.openURL` rejects, as React Native does when nothing can open the URL (KEEP). |
| `C09_HREF`               | KEEP     | An href the router cannot resolve would navigate to the wrong place.                                                                  |
| `C09_LINKING_EVENT`      | DEGRADE  | An unknown `Linking` event gives a subscription that never fires.                                                                     |
| `C09_NAVIGATION_ACTION`  | DEGRADE  | An unhandled navigation action leaves the current navigator in place and warns once per action type in development.                   |
| `C09_PATH_PARAMETER`     | KEEP     | Changing a canonical path parameter must be an explicit navigation.                                                                   |
| `C09_ROUTER_DISPOSED`    | KEEP     | Using a disposed router is a lifecycle error.                                                                                         |
| `C09_ROUTER_HOST`        | KEEP     | Router hooks outside the router provider are a programmer error; expo-router throws too.                                              |
| `C09_ROUTER_SURFACE`     | KEEP     | A manually constructed history store has no screen tree for a navigator. Expo's file-based entry supplies one.                        |
| `C09_SCREENS_SEARCH_BAR` | DEGRADE  | The native `SearchBar` draws nothing.                                                                                                 |

### Vector graphics (SVG)

| Code                | Decision | Reason or fallback                                                                                                                                  |
| ------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C09_RASTER_BUDGET` | KEEP     | An SVG over the raster budget; memory safety.                                                                                                       |
| `C09_RASTER_PORT`   | DEGRADE  | Without a bitmap port, complex borders draw straight sides. Other bitmap decorations leave their space empty.                                       |
| `C09_RASTER_SIZE`   | KEEP     | Invalid vector bitmap sizes.                                                                                                                        |
| `C09_SVG_CHILD`     | DEGRADE  | Svg children that are not vector shapes are left out.                                                                                               |
| `C09_SVG_CONTEXT`   | KEEP     | A shape outside `Svg` is a programmer error.                                                                                                        |
| `C09_SVG_NUMBER`    | DEGRADE  | An SVG coordinate that is not a finite number uses its default.                                                                                     |
| `C09_SVG_PAINT`     | DEGRADE  | A multi-color icon draws in its stroke color.                                                                                                       |
| `C09_SVG_PATH`      | MIXED    | Path data Roku cannot read leaves that path out of the drawing (DEGRADE); the parser's own failures are internal signals the caller catches (KEEP). |
| `C09_SVG_RECT`      | DEGRADE  | A rounded SVG rectangle draws with square corners.                                                                                                  |
| `C09_SVG_SHAPE`     | DEGRADE  | An SVG element Roku does not draw is left out.                                                                                                      |
| `C09_SVG_STROKE`    | DEGRADE  | Packaged icon rasters use round caps and joins. Dynamic SVG also supports explicit butt caps for open paths.                                        |
| `C09_SVG_TEXT`      | DEGRADE  | SVG text that is not a plain string is left out.                                                                                                    |
| `C09_SVG_TRANSFORM` | DEGRADE  | Dynamic transforms, clip paths and masks are ignored; the shape draws without them.                                                                 |
| `C09_SVG_UNKNOWN`   | DEGRADE  | A shape missing from the raster atlas, or needing an adapter, is left out or drawn without its stroke.                                              |
| `C09_SVG_VARIANT`   | DEGRADE  | A stroke width the build did not rasterize draws the nearest one.                                                                                   |
| `C09_SVG_VIEWBOX`   | DEGRADE  | An unreadable `viewBox` uses the width and height.                                                                                                  |

### Storage, security, share and browser

| Code                   | Decision | Reason or fallback                                                                                                                                                                    |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C21_DEVICE_SERVICES`  | KEEP     | Persistent services missing from the host or shared wrongly between roots.                                                                                                            |
| `C21_FONT_IMAGE`       | KEEP     | `renderToImageAsync` returns a file the app would use; there is none to give.                                                                                                         |
| `C21_MMKV_ENCRYPTION`  | DEGRADE  | An encrypted store with an unavailable key reads as empty and warns once. Changes fail until the original key is available. Invalid key arguments and unavailable nonces still throw. |
| `C21_MMKV_PERSIST`     | KEEP     | Data loss: an MMKV write could not be made persistent; the next write throws.                                                                                                         |
| `C21_MMKV_STORAGE`     | KEEP     | Data loss: the host has no synchronous registry, so MMKV would forget everything on restart.                                                                                          |
| `C21_RANDOM_VALUES`    | KEEP     | Security: `crypto.getRandomValues` cannot be installed; no weaker source is used.                                                                                                     |
| `C21_RANDOM_HOST`      | KEEP     | Security: the random source returned the wrong amount.                                                                                                                                |
| `C21_DIGEST`           | KEEP     | Security: `expo-crypto` and QuickCrypto compute SHA-1 and SHA-256. An unsupported algorithm or digest length fails before returning bytes.                                            |
| `C21_CIPHER`           | KEEP     | The unavailable Expo AES interface refuses operations before returning keys or bytes.                                                                                                 |
| `C21_RANDOM_LENGTH`    | KEEP     | Security: an invalid request for secure random bytes.                                                                                                                                 |
| `C21_SECRET_POLICY`    | KEEP     | Security: a secure-store policy (such as authentication) that Roku cannot enforce must not be silently dropped.                                                                       |
| `C21_SECRET_STORAGE`   | KEEP     | Security and data: corrupt or unavailable credential storage.                                                                                                                         |
| `C21_SHARE`            | DEGRADE  | `Share.share` resolves `dismissedAction`, as when the person closes the sheet.                                                                                                        |
| `C21_STORAGE_FLUSH`    | KEEP     | Data loss: persistence was not confirmed.                                                                                                                                             |
| `C21_STORAGE_HOST`     | KEEP     | The device registry is unavailable.                                                                                                                                                   |
| `C21_STORAGE_RECOVERY` | KEEP     | Data loss: a failed write could not be rolled back.                                                                                                                                   |
| `C21_STORAGE_WRITE`    | KEEP     | Data loss: the registry refused a synchronous write.                                                                                                                                  |
| `C21_STORAGE_SECTION`  | KEEP     | An invalid storage namespace is an invalid argument.                                                                                                                                  |
| `C21_WEB_BROWSER`      | MIXED    | `openBrowserAsync` resolves `{ type: 'cancel' }` (DEGRADE); `openAuthSessionAsync` still rejects: signing in needs a real browser and answering for the person is wrong (KEEP, auth). |

### Network and time

| Code                 | Decision | Reason or fallback                                                                                                               |
| -------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `C22_FETCH_ABORT`    | DEGRADE  | Without native cancellation an aborted `fetch` still rejects with `AbortError` and its response is dropped; the request runs on. |
| `C22_FETCH_BINARY`   | KEEP     | Data loss: a text-only transport cannot return a binary body.                                                                    |
| `C22_FETCH_BODY`     | MIXED    | A supplied Content-Type without a boundary warns. Files, binary bodies and invalid multipart boundaries are rejected.            |
| `C22_FETCH_COOKIES`  | DEGRADE  | `credentials: 'include'` sends and stores no cookies; the request goes out as `omit`.                                            |
| `C22_FETCH_HOST`     | KEEP     | The firmware fetch is unavailable.                                                                                               |
| `C22_FETCH_METHOD`   | KEEP     | An HTTP method outside the firmware contract.                                                                                    |
| `C22_FETCH_REDIRECT` | KEEP     | Security: the transport cannot enforce the requested redirect policy.                                                            |
| `C22_SECURE_SOCKET`  | KEEP     | Security: a secure socket failure.                                                                                               |
| `C22_WEBSOCKET`      | DEGRADE  | With no WebSocket transport, an attempted connection reports an asynchronous error and abnormal close.                           |
| `C23_TIME_ZONE`      | KEEP     | `Intl` needs the observed device time zone; a guess would format wrong times.                                                    |

### Accessibility

| Code                      | Decision | Reason or fallback                                                                                                                                                                                          |
| ------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C25_ACCESSIBILITY_EVENT` | DEGRADE  | Accessibility events other than focus do nothing.                                                                                                                                                           |
| `C25_ACCESSIBILITY_FOCUS` | DEGRADE  | `setAccessibilityFocus` with a tag that is not a view does nothing, as in React Native.                                                                                                                     |
| `C25_ANNOUNCE`            | DEGRADE  | `announceForAccessibility` without a capability speaks nothing.                                                                                                                                             |
| `C25_PREFERENCE_PENDING`  | MIXED    | React Native's AccessibilityInfo uses reduced motion and no screen reader as defaults until Roku reports those settings (DEGRADE). The raw NativeSystemState still rejects when the fact is missing (KEEP). |

### Media

| Code                             | Decision | Reason or fallback                                                                                                                                        |
| -------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C30_VIDEO_DRM`                  | KEEP     | DRM content that cannot be decrypted must not be reported as playing.                                                                                     |
| `C30_VIDEO_FORMAT`               | KEEP     | Without a format Roku cannot choose a player, and guessing misleads.                                                                                      |
| `C30_VIDEO_HEADER`               | KEEP     | An invalid media request header.                                                                                                                          |
| `C30_VIDEO_POSITION`             | KEEP     | No position has been observed; none is invented.                                                                                                          |
| `C30_VIDEO_RETIRED`              | KEEP     | Using a retired media session is a lifecycle error.                                                                                                       |
| `C30_VIDEO_SEEK`                 | KEEP     | A seek target that is not finite and nonnegative is an invalid argument.                                                                                  |
| `C30_VIDEO_START`                | KEEP     | An invalid start position.                                                                                                                                |
| `C30_VIDEO_UNSUPPORTED`          | MIXED    | expo-video `startPictureInPicture` resolves and does nothing (DEGRADE); react-native-video `save` still rejects, because there is no file to give (KEEP). |
| `C30_VIDEO_URI`                  | KEEP     | A video file that is not packaged or not HTTP cannot play.                                                                                                |
| `C31_AUDIO_FORMAT`               | KEEP     | Without a format Roku cannot choose a player.                                                                                                             |
| `C31_AUDIO_HEADER`               | KEEP     | An invalid media request header.                                                                                                                          |
| `C31_AUDIO_INTERVAL`             | KEEP     | An invalid notification interval is an invalid argument.                                                                                                  |
| `C31_AUDIO_POSITION`             | KEEP     | No position has been observed; none is invented.                                                                                                          |
| `C31_AUDIO_RETIRED`              | KEEP     | Using a retired audio session is a lifecycle error.                                                                                                       |
| `C31_AUDIO_SEEK`                 | KEEP     | A seek target that is not finite and nonnegative is an invalid argument.                                                                                  |
| `C31_AUDIO_URI`                  | KEEP     | Audio that is not HTTP or packaged cannot play.                                                                                                           |
| `C31_DEVICE_FACTS`               | KEEP     | Device facts the bridge could not read; none are invented.                                                                                                |
| `C31_DEVICE_FACTS_TIMER_CLEANUP` | DEGRADE  | A retired deadline could not be cleared. The probe still settles with the actual device result.                                                           |

### Android and iOS only APIs

| Code                    | Decision | Reason or fallback                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C32_PLATFORM_API`      | MIXED    | Android- and iOS-only APIs return what React Native returns on a platform without them, or draw their children, with one warning each (DEGRADE; see the table below). `usePressability` gives handlers and warns (DEGRADE). `Networking.sendRequest`, `unstable_createVirtualCollectionView` and `unstable_VirtualColumnGenerator.next` still throw, because a made-up answer would make the app wrong (KEEP). |
| `C32_NITRO_UNAVAILABLE` | MIXED    | A missing Nitro object warns at import time. Unsupported operations throw when called. Only lifecycle and identity helpers remain available.                                                                                                                                                                                                                                                                   |

## Adding an error

A new `RokuHostError` needs a row here. Ask the four questions under Rule 1
first; if the answer is to degrade, call `degraded` instead of throwing, keep the
code, and test the fallback and that exactly one warning is given in
development (`developmentWarnings()` in `src/host/degrade.fixture.ts`).
