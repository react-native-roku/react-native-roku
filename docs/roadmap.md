# Roadmap: compatibility first

Existing React Native apps just work.

An established React Native or Expo app that adds Roku should build, run and
pass its journeys with no renames, forks or Roku-only rewrites. Each item below
has a goal and a done-criterion that a test or a measurement can check. They are
in the order the owner set; items 7 and 8 were added later and are being built
on the `dev/platform-fallbacks` branch.

## 1. Rule 1: never crash on what React Native apps normally do

**Goal.** A cosmetic or approximate feature degrades to the closest reasonable
thing and says so once in development (one warning per kind, silent in
production). Only data loss, security, impossible or misleading semantics, and
programmer errors that React Native also throws for still throw. The audit of
every error code is in the [failure policy](failure-policy.md).

Android and iOS only APIs follow three tiers:

1. Map to a real Roku equivalent where there is one. Done:
   `TouchableNativeFeedback` behaves like `TouchableOpacity`. Follow-ups:
   `ActionSheetIOS` as an option dialog like `Alert`, `ToastAndroid` as a short
   toast overlay, and `DrawerLayoutAndroid` rendering its content with a left
   drawer.
2. Otherwise do what React Native does on a platform without the API (for
   example `PermissionsAndroid.check` is `false` and `request` is `"denied"`)
   and warn once.
3. Throw only where a made-up answer would make the app act wrongly.

**Done when.** Every `RokuHostError` code has a row in the failure policy; every
`DEGRADE` row has a test that shows no throw, the fallback and exactly one
development warning; a new thrown error without a row fails review. Candidates
the audit left for the owner (negative `gap`, `Layout` values in the files other
work is changing, duplicate `nativeID`, oversized text rasters, the
`viewabilityConfigCallbackPairs` list, pending accessibility preferences) are
each decided and either degraded or documented as kept.

## 2. Routers work unchanged

**Goal.** `expo-router` `Stack`, `Tabs` and `Slot` and React Navigation stacks
work as they do on Android and iOS, including the covered screens retained
automatically. A screen under another one keeps its state, and its focus
returns when the top one closes. Expo's file-based entry supplies the route
tree for `Stack`, `Tabs` and `Slot`. The `C09_ROUTER_SURFACE` guard applies
to a manually constructed history store that has no route tree.

**Done when.** An unmodified expo-router app with a `Stack`, a `Tabs` layout and
a `Slot`, and a React Navigation native-stack app, build and pass the same
device journeys (open, push, back, tab switch, deep link) as their phone
builds, with no Roku-specific file for navigation; and a covered screen's scroll
position and focused control survive a push and pop.

## 3. Speed without app changes

**Goal.** An app that has not been tuned for Roku is fast anyway. A re-render
with equal props costs no native work. A structural change (insert, remove,
reorder) stays local to the affected subtree. A screen that is revealed again
keeps its layout instead of being measured again.

**Done when.** Counters in the host tests show zero native writes for an
equal-prop render of a 24-card shelf, writes proportional to the changed
subtree for a structural change, and no layout pass for a revealed screen; and
focus-move latency on the reference app's home screen (device record) does not
need a `tvFocusPresentation` or other Roku-only prop to meet its budget.

## 4. The focus engine infers native scrolling

**Goal.** Standard `ScrollView` and `FlatList` props (`horizontal`,
`snapToInterval`, `contentInset`, `getItemLayout`, `numColumns`, item sizes)
are enough for focus to scroll the way the platform's focus does.
`tvFocusScrollPlan` stays as an optional override, not a requirement.

**Done when.** The shelf, grid and long-list fixtures keep the focused card in
view and aligned the same way with no `tvFocusScrollPlan`, and a large
production app removes every `tvFocusScrollPlan` it carries without a regression in
its journeys.

## 5. Libraries resolve with no app-side renames or forks

**Goal.** A library imports as it does on Android or iOS: `react-native-video`
directly (not through a renamed alias), the Expo packages, navigation, gesture
handler, safe area, SVG, image and list libraries. A library that imports a
private React Native path, or asks for a native module or view Roku lacks, loads
and degrades by Rule 1 instead of failing the build or crashing at import.

**Done when.** The library scan (the packages in the compatibility registry plus
the top 50 React Native packages by downloads) reports each one as resolved,
aliased by the package, or failing with a named reason; the reference app has no
`roku.config.json` `modules` entry and no `.roku.tsx` file whose only purpose is
to rename an import; `react-native-video` imports as `react-native-video`.

## 6. A north-star metric each release

**Goal.** Each release states how many unmodified open-source React Native and
Expo TV apps build, run and pass their journeys on Roku, and how many
Roku-specific lines a large production app still carries. The first should
rise and the second trend to zero.

**Done when.** The release notes carry both numbers, produced by one script
(apps in a pinned list, each built from its own repository at a pinned commit;
the app's `.roku.*` files, `roku.config.json` overrides and `Platform.OS ===
"roku"` branches counted by a grep), and the numbers do not regress from one
release to the next without an explanation.

Run `pnpm north-star:metric` for a release; its arguments are in the
[north-star README](https://github.com/react-native-roku/react-native-roku/blob/HEAD/compatibility/north-star/README.md). The command reads the pinned app list, the host qualification
rollup and the archived device journals. Repeat `--host=FILE` and
`--device=FILE_OR_DIR` to supply additional receipts, and add `--json` to retain
the evidence behind each count. Leave out `--runtime` to include historical
runs across runtime revisions.

The score shows host and TV builds, startups and passing journeys separately.
The app's line count reads the committed tree, including every tracked
Roku-suffixed file and Roku config outside vendor and dependency directories.
Literal platform checks inside a Roku-suffixed file count once.

## 7. `Platform.select` falls back on Roku

**Goal.** `Platform.select({ ios, android })` on Roku no longer returns
`undefined` when it names neither `roku` nor `native` nor `default`: it tries
`roku`, then `native`, then `default`, and only then `android`, with one
development warning. `Platform.OS` stays `"roku"` and `Platform.isTV` stays
`true`.

**Done when.** A host test selects with each combination of keys and gets the
documented value with exactly one warning for the `android` fallback, and none
when `roku`, `native` or `default` is present.

## 8. Android-flavoured file and module resolution

**Goal.** Platform-specific files resolve `.roku`, then `.native`, then the plain
file, and only then `.android` when nothing more specific exists, in both the
Metro and esbuild builds. Native modules Roku lacks (`TurboModuleRegistry
.getEnforcing`, `NativeModules`) give a warning stub instead of crashing at
import, unless an adapter exists.

**Done when.** Build tests for both paths resolve a package that has only
`.android` and `.ios` files to its `.android` file with one build warning, an
adapter still wins over a stub, and a library that asks for its native module at
import time loads.
