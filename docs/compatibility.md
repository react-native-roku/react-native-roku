# React Native compatibility on Roku

[Find an API or library](https://react-native-roku.dev/docs/compatibility/) · [Read the full matrix](compatibility-matrix.md) · [Port an existing TV app](https://react-native-roku.dev/docs/react-native-tvos/)

This package implements a documented subset of React Native for Roku. It is not
a general claim of React Native or third-party library compatibility, and what
counts as stable is set in [API stability](api-stability.md). Supported versions are pinned in the
manifest and lockfile. The registry covers React Native.
Third-party adapter descriptions and device records below refer to earlier
releases. For this candidate, start with the original libraries and add
[a companion](library-support.md) when a library needs a binding.
See [library registration](#library-registration) before porting an app.

**Upgrading from 0.88.3?** Check the [13 missing adapters](library-support.md#does-not-load-yet)
before using an example from an older release. The preview pair failed
to load five of those libraries on the recording host. The other eight
still need a run. For controls that ship with the renderer, see the
[component reference](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/README.md).

The implemented surface includes View/Text/Pressable, the Touchable
components, images and gradients,
scroll and input mechanics, nested text, Yoga layout, native measurements,
focus/input transport, accessibility observations, bounded animation, SVG
geometry/raster adapters, navigation, device services, network/web primitives,
and SceneGraph video execution. External packages own third-party APIs including Expo,
Reanimated and Worklets. Historical third-party results in this document
refer to earlier releases. Verify your installed packages independently.
Only selected private React Native imports resolve for compatibility.
Use the [stable binding imports](library-support.md#binding-imports) for new code.
An established React Native app that adds Roku should just work, so react-native-roku
follows Rule 1 of the [failure policy](failure-policy.md): it never crashes on
something React Native apps normally do. A cosmetic or approximate feature does
the closest reasonable thing and says so once in development (one `console.warn`
per kind, with the error code; production builds are silent). It throws only
where continuing would be wrong: data loss, security, impossible or misleading
semantics, or a programmer error that React Native itself throws for. The
policy lists every error code and the decision for it.

Host tests prove JavaScript contracts and cleanup through a recording or Canvas
SceneGraph. They cannot prove firmware rendering, measured native font parity,
remote timing, native networking/storage protection, codecs, DRM, audio routing,
subtitle execution, or sustained device memory/performance. The upstream Hermes
CLI in the test cohort lacks native Intl; the opt-in English profile now
passes its expanded formatting, collation and date-method host contracts.
Only the surfaces listed under [device evidence](#device-evidence) have run on
a Roku; everything else is verified on the host only. RSG 2.0 beta availability
and channel distribution are separate gates.

`aria-describedby` resolves an ordered HTML-whitespace ID list from the same
direct committed source snapshot as label relationships. It supplies the
control's spoken hint without changing its name. Missing references fall back
to `accessibilityHint`; an existing empty description suppresses that fallback.
Committed source changes, replacement, retirement, modal exposure and live
updates use the same bounded publication owner. Description relationships do
not recursively follow each other's hints, so cycles remain finite.

This exposed-host profile excludes hidden/modal-background description sources.
HTML can use explicitly referenced hidden sources, as observed independently in
Chromium for the input fixture. This is a bounded
[ARIA description relationship](https://www.w3.org/TR/wai-aria-1.2/#aria-describedby)
contract, not the complete HTML name/description algorithm or native assistive
traversal/speech qualification.

The preview requires a physical Roku to pass the paired rounded-poster check
using the device's built-in developer installer screenshots. It compares every
corner with the same poster rendered square, verifies the visible state and
records the model and firmware. The older JPEG probe measured 14 against a
tolerance of 12. A known-good frame can exceed that tolerance during JPEG
encoding. See [qualification](qualification.md#physical-roku-clipping).
First visible highlight remains unmeasured.

The 360 × 660 parity scene used the same Inter Regular file on the Ultra
and stock React Native 0.86.2 on iOS. Six authored Yoga frames matched.
Roku wrapped one more word onto the second line of the long title and kept
two more characters before the single-line ellipsis. That measurement was made
on 0.2.x. Since 0.3.0 the last visible line is cut to fit before the ellipsis,
as React Native does, so a truncated title can end in the middle of a word
("three fo…"); see [text wrapping and truncation](#text-wrapping-and-truncation).
The 72-card catalog route on the Ultra checks such a title
("passes, alpine lakes, and win…"). The extra wrapped word has not been
measured again since 0.2.x, so check the visible text on the target when the
last word matters.

## React Native surface inventory

The registry reviews what this package exports. A generated inventory of what
React Native exports, with a status for every export, prop and member, is kept
per React Native minor in `compatibility/react-native/` of the
[repository](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/rn-surface.md);
the generated [compatibility matrix](compatibility-matrix.md) lists each export and library with its limits; the package ships the status ledger of its own line,
`compatibility/react-native/0.88/status.json`. Every reviewed export of React
Native 0.88 has a status (`supported`, `partial`, `no-op`, `unsupported`). `pnpm check`
fails if one does not. Props and members are still being classified: an item
with no status is not reviewed, which is different from unsupported.

## Device evidence

The 0.88 app and starter journeys ran on a Roku Ultra and a Roku Streaming
Stick. All 14 open-source test apps and the three starters passed, including
Expo Router journeys in the Expo SDK 58 starter with React Native 0.88.1 and in
TomoTV. The app journeys cover
the screens and inputs exercised by their tests. The separate library records
below cover individual APIs on a Roku Ultra 4850X with Roku OS 16.0.4 and SDK
2.19.1. Journeys are listed here and per API in
[`compatibility/registry.json`](../compatibility/registry.json) under
`deviceJourneys`.

Twenty-six modules have a module device record from 1.0.0-rc.5, an earlier
version of this package
([`compatibility/device-records/1.0.0-rc.5.json`](../compatibility/device-records/1.0.0-rc.5.json)):
the adapter tour, built from the released rc.5 archive, passed all 26 of its
checks on the Ultra. They are AsyncStorage, NetInfo, react-native-device-info,
react-native-localize, expo-crypto, expo-secure-store, expo-device,
expo-application, expo-localization, expo-constants,
react-native-safe-area-context, react-native-fast-image,
@d11/react-native-fast-image, expo-image, react-native-reanimated,
react-native-worklets, expo, react-native-svg, react-native-linear-gradient,
expo-linear-gradient, expo-font, expo-splash-screen, expo-keep-awake,
expo-web-browser, @shopify/flash-list and expo-asset. The SVG and gradient
checks read pixels from a screenshot. The earlier
[rc.4 record](../compatibility/device-records/1.0.0-rc.4.json) covers 19 of
them; NetInfo failed on rc.4 (`fetch` resolved before the device reported its
network). The other modules (React Native's core, expo-router, expo-linking,
expo-status-bar, react-native-video, expo-video, react-native-screens and
react-native-gesture-handler) are `"pending"`. A record covers what the tour
checks, not each module's whole API: see the
[adapter tour](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-29-adapter-tour/README.md).

The journeys below ran on builds of
commits from the 0.3.0 development branches, so their reports are not a receipt
for the release commit. A stable release is published only with a separate
device evidence record, written by `pnpm release:device-evidence`, that names
the release commit and archive and ties it to the starter smoke test, the
navigation journeys and the physical clipping check; see
[maintenance](maintenance.md#versions-and-releases). The reports are in the
repository, linked below.

| Area                        | What ran on the device                                                                                                                             | Report                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starter app                 | The generated hello-roku channel: sideload, launch, `Down`, `Select`, `Select` shows "Pressed 2 times" (device smoke).                             | [Climb plan, accuracy gates](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-27-solid-parity-climb/PLAN.md#accuracy-gates-passfail-every-candidate) and [ledger](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-27-solid-parity-climb/LEDGER.md) |
| Images                      | A packaged image loads, a missing resource reports failure, the image unmounts and loads again.                                                    | [Standalone verification](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-25-standalone/README.md); the `images` gate in the ledger                                                                                                                                                                      |
| Modal, Back and `TextInput` | A settings modal opens twice and closes with Back and with Select; focus returns to the edit control. Physical text entry was not part of the run. | The same standalone report; the `settings` gate in the ledger                                                                                                                                                                                                                                                                                                   |
| Storage                     | `AsyncStorage` `getItem`, `setItem` and `removeItem` keep a setting across a cold launch.                                                          | The `settings-storage` gate in the ledger                                                                                                                                                                                                                                                                                                                       |
| Lists and Back restoration  | The 72-card catalog: nine rapid directions reach Card 64, `Select` opens its detail, `Back` restores focus and scroll offset, no input is lost.    | [Standalone verification](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-25-standalone/README.md); the `deep-long` gate in the ledger                                                                                                                                                                   |
| Focus latency               | Shelf and image-catalog benchmarks against a Solid control, including `tvFocusPresentation` and scrolling moves.                                   | [Solid parity climb](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-27-solid-parity-climb/README.md) and [commit path](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-27-commit-path/README.md)                                                 |

These journeys exercise `View`, `Text`, `Pressable`, `Image`, `Modal`,
`TextInput`, `FlatList`, `ScrollView` and `BackHandler` from
`react-native-roku/react-native`, and the `AsyncStorage` default export. They
cover the props and methods their fixtures use. The [existing-apps campaign](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-28-dx/README.md)
also ran an unmodified react-native-tvos screen on the Ultra, with
`react-native-video` (HLS and MP4), a React Navigation native stack, NetInfo,
`react-native-fast-image`, `react-native-linear-gradient`, `Alert`,
`TVFocusGuideView` and typing through the keyboard dialog; the compare tool's
video journey plays the HLS and MP4 fixtures on every qualification pass. The
adapter tour checks 26 library adapters on one screen, among them safe-area
insets, `expo-secure-store` and `expo-crypto`, and the typing journey types into
a `TextInput` through the keyboard dialog; both run on every qualification pass.
The tour also checks an SVG circle's and two gradients' pixels in a screenshot.
A Reanimated timing animation in the tour reports its finish through
react-native-worklets. The following have never run on a device: audio
playback, Reanimated's other animations and gestures, React Navigation's
JavaScript stack and tabs, and spoken accessibility output. Roku Express models
remain untested. An hour-long navigation soak (600 rounds,
14,400 inputs) held React's mounted tree constant, SceneGraph nodes were
reclaimed throughout, and the channel's resident memory stayed near 252 MiB
([commit path](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-27-commit-path/README.md#hour-long-soak-of-the-final-build));
longer sessions have not been measured. The earlier
[standalone reports](https://github.com/react-native-roku/react-native-roku/tree/HEAD/benchmarks/navigation/results)
carry the older Ultra runs.

## Known platform behaviour

These are observations from one Roku Ultra (firmware 16.0.4) in the lab. They
describe what the device did with this package and with other channels; they
are not statements about how Roku works inside.
The measurements are in the [exit behaviour report](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-27-exit-behaviour/README.md).

- Closing a channel with the ECP `exit-app` command took about 5.1 seconds and
  ended in `EXIT_SYSTEM_KILL`. A channel built with this package, a Solid
  channel and another installed app all behaved the same way. Do not rely on
  JavaScript cleanup (unmount effects, timers) running when a channel closes.
- Back on an app's root screen, when no `BackHandler` listener or `Modal`
  claims it, closes the app (the channel was gone about 0.3 s after the key),
  and so does `BackHandler.exitApp()`. Before November 28, 2026 the generated
  `Main.brs` registered its exit observer before `screen.show()`; Roku OS 16
  never delivers such an observer's events, so neither closed the channel. A
  custom SDK entry that observes Scene fields from `Main` must register them
  after `screen.show()`.
- Generated channels do not set `sdk_instant_resume=1` unless
  `"instantResume": true` is in `roku.config.json`, so Home closes the app and
  the next launch starts it again. With instant resume, Home pressed while the
  app was still loading (the first 4 s or so on the Ultra, while Roku OS
  compiles the JavaScript) left the resumed app hung in 3 of 3 tries, and Home
  pressed a moment later, while the host was preparing its fonts, ended in
  `C04_FONT_TIMEOUT` in 4 of 4; without it, the same sequence started normally
  in 4 of 4.
- A Roku can stop starting developer channels until it reboots: the channel
  comes to the foreground, compiles and never runs `Main`. On the Ultra this
  follows Perfetto tracing. Tracing enabled for the developer channel (ECP
  `POST /perfetto/enable/dev`, which `rk perfetto enable` sends) lasts until a
  reboot, and with nothing reading the trace the seventh launch freezes:
  launches 7 and 14 of 20 froze, while 36 launches with a recording session
  reading the trace, 36 with tracing off and 128 launch, Back, relaunch cycles
  at gaps down to 0.5 s did not. A sideload over a suspended instant-resume
  channel froze it as well. The lab freezes earlier attributed to overlapping
  launches came from automation that enabled tracing for journeys that never
  read it. After tracing, reboot before launching untraced channels. If a Roku
  stops starting apps, restart it (`react-native-roku run --reboot`, or
  Settings > System > Power > System restart). Measurements:
  [Yoga 2 report](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-28-yoga2/README.md).
- Roku reported the starter launched in about 2.9 s on the Ultra
  (`AppLaunchComplete`), 2.7 s of it from `Main` to the first commit. Roku OS
  compiles a sideloaded app's JavaScript (about 0.7 MB, minified) at every
  launch, and much of the start is that compilation; startup grows with the
  bundle. The Ultra refuses Hermes bytecode from a developer channel, and the
  SDK's bytecode compiler rejects regular expression property escapes, which
  the runtime avoids. The engine gives `let` and `const` function scope, so
  device builds lower them to `var` before packaging (custom pipelines call
  `lowerBlockScoping`).

## Motion

The JS animation runner fences reentrant request replacement, cancellation,
user-easing samples and subscriber publications. A cancellation callback can
admit a newer animation without leaving an orphaned clock; an obsolete sample
or publication cannot overwrite the replacement. Host and independent-consumer
contracts cover those lifetimes. Native timing/smoothness remain unqualified.

Derived values reconcile captured React props and conditional shared reads after
commits. Equivalent timing/composition requests retain their clock while easing
and completion callbacks use the latest committed closure. Changed targets,
durations or composition admit a replacement. Retirement removes subscriptions
before canceling work. These are JS host semantics, including effect replay;
they do not establish upstream UI-thread scheduling or native presentation parity.

`Animated` runs on this same JS runner. `timing` lasts 500 ms by default with `Easing.inOut(Easing.ease)`
and honors `delay`. `spring` is the closed-form damped oscillator (`tension` and
`friction`, `bounciness` and `speed`, or `stiffness`, `damping` and `mass`;
`velocity`, `overshootClamping` and the two rest thresholds), and a spring that
replaces a running spring keeps its speed. `decay`, `loop` (`iterations`,
`resetBeforeIteration`), `delay`, `stagger`, `ValueXY` (timing, spring and decay
move both axes), `Value.resetAnimation` and the `Easing` curves `back`,
`bounce`, `elastic`, `sin`, `circle`, `exp`, `poly`, `step0` and `step1` exist.
`interpolate` takes `easing`, `extrapolateLeft` and `extrapolateRight`, and
string output ranges: units such as `'0deg'` to `'360deg'`, and colors, which
come out as `rgba(r, g, b, a)`. Requesting `useNativeDriver` on an animation
warns once in development. Springs can use elapsed time with this flag,
but the animation still runs in JavaScript. Use numeric delays and
concrete targets. Following another animated value as `toValue` is unsupported.

When a viewer moves to the next card during a fade, update the selection
immediately. Stopping a running `timing` animation, even during its
`delay`, can call its completion handler with `finished: false`. For a
[group of animations](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/animation/legacyAnimated.composition.test.ts),
check how the group handles interruption.

- `sequence` stops at the interrupted step. Call `reset()` before
  restarting a stopped sequence from the beginning.
- `parallel` normally stops the remaining animations when one is
  interrupted. With `stopTogether: false`, the others can finish. The
  group reports the last completion result, so `finished: true` can
  still follow an interrupted child.
- `loop` repeats indefinitely by default and resets its child before
  each iteration. Stop it when the screen no longer needs it.

The renderer exposes `Animated.Color`, `modulo`, `diffClamp`, `forkEvent`,
`useAnimatedValueXY` and `useAnimatedColor`. Use `Animated.event` with
`onScroll` for numeric mappings. `attachNativeEvent` does nothing.
See the [animated components](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/README.md#animated-components)
for examples. Device frame timing needs a separate measurement.

The previous Reanimated adapter used the same runner. `withTiming`, `withSpring`,
`withDecay`, `withDelay`, `withSequence`, `withRepeat`, `useAnimatedReaction`,
`useAnimatedProps`, `useAnimatedScrollHandler`, `useFrameCallback`,
`interpolateColor`, `Extrapolation` (and the older `Extrapolate`), `clamp` and
`scrollTo` exist, which is what moti, `react-native-reanimated-carousel`,
`@gorhom/bottom-sheet` and `react-native-keyboard-controller` import. `withSpring`
sizes the spring from `duration` and `dampingRatio` (Reanimated 4's default, about
550 ms) or uses `mass`, `stiffness` and `damping` directly. `withDecay` takes the
velocity in units per second, as a pan gesture reports it, and stops at `clamp`;
the rubber band is not drawn. `useAnimatedReaction` runs once on mount with
`null` as the previous value, then each time what `prepare` returns changes.
`useScrollOffset` and its older spelling `useScrollViewOffset` read the
mounted `ScrollView`'s observed offset through an animated ref. The offset
follows a replaced view and can update a supplied shared value.
Views with `entering`, `exiting` and `layout` appear, disappear and move
immediately. Apps can pass the layout animation builders such as `FadeIn`.
An entering `Keyframe` invokes its completion callback when the view mounts.
Work meant for the UI thread (`runOnUI`, `scheduleOnUI`,
`createWorkletRuntime`, `runOnRuntime`) runs on the one JavaScript runtime, a
turn later and in order. In legacy mode, `react-native-reanimated/package.json` and
`react-native-worklets/package.json` resolve to the adapter's name and reviewed
version, which is what Skia reads to detect Reanimated.

## Static raster assets

Project builds prepare static PNG/JPEG and convert WebP to PNG. Metro preserves
logical dimensions while selecting a build-time density, and restores images
after transform-cache hits. Embedded data URI values remain authored strings;
the image adapter resolves their registered packaged URI. Animated images,
adaptive density changes and other embedded formats remain unsupported. SDK
packaging and host observations do not certify firmware pixels or decoded media.

## Date locale methods

On Roku firmware with stubbed Date locale methods, the host uses an available
`Intl.DateTimeFormat` or formats English Gregorian dates and times using the
device's local time or explicit `UTC` (including `GMT`, `Etc/UTC` and
`Etc/GMT`). The small formatter supports the weekday,
year, month, day, hour, minute and second fields, hour cycles, and date and time
styles. It shows the local GMT offset for zone labels and warns once in
development when a requested locale falls back to US English formats or a
requested time zone falls back to local time. Use the opt-in profile below for
named time-zone data, or install Intl with the locales your app needs.

## Optional Intl bootstrap

Portable applications can use compact US English `Intl.DateTimeFormat`,
`NumberFormat`, `PluralRules`, `Collator`, `RelativeTimeFormat`, and `ListFormat`
before their first render. The compact formatters cover common English formats.
The date formatter supports parts and reports its effective time zone. It uses
the observed device zone by default and UTC for unsupported alternate zones.
Development builds report the compact fallback once when an app uses it.

Native and app-supplied formatters take precedence. Formatters supplied by an
app polyfill through normal properties take effect immediately. A polyfill that
checks for missing constructors with `in` or own property checks can still
install its own implementation.

For a program guide that needs named time zones, `react-native-roku/intl/en`
uses FormatJS to install missing Intl implementations. It includes English
number and calendar data, collation data and the golden time-zone set.
Import it before formatting any times.

For a custom mount, subscribe in `setup` and return the function that stops
the subscription. `mountApplication` runs setup before `createContent` and
releases the subscription before calling the content’s disposer.

```ts
import {
  mountApplication,
  type RokuApplicationContent,
  type RokuApplicationContext,
} from "react-native-roku/application";
import { bindIntlTimeZone } from "react-native-roku/intl/en";

export function mountGuide(
  context: RokuApplicationContext,
  createContent: () => RokuApplicationContent,
) {
  return mountApplication(context, {
    setup: () => bindIntlTimeZone(context.system),
    createContent,
  });
}
```

`bindIntlTimeZone` applies the initial observation and reads a fresh snapshot
on each `timeZone` event. For a single observation, call
`configureIntlTimeZone(observedTimeZone)`. Check the returned `source` and
`timeZone` when a guide shows the wrong local hour.

- `"native"` keeps the formatter’s own default zone. Passing another
  zone to this helper leaves that default in place.
- `"polyfill"` means the helper set the default. A missing or blank
  observation throws `C23_TIME_ZONE`. An invalid zone can throw
  `RangeError`. The SDK host checks the device task result and falls back
  to the SDK zone if available. A custom host needs to supply the observation
  before setup.
- The [English profile](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/services/intlEnglish.ts)
  maps `US/Guam` to `Pacific/Guam`, `US/Samoa` to `Pacific/Pago_Pago`
  and `US/Puerto Rico-Virgin Islands` to `America/Puerto_Rico`.
  The formatter validates the resulting name.

This profile has a material bundle cost, especially collation data. It is opt-in
and does not claim all locales, calendars, or native timezone behavior. Host
contracts include currency/compact numbers, numeric sorting, accent-insensitive
comparison, Date locale methods and a daylight-saving transition. Device locale
and timezone observations still need firmware review. Native-independent tests
use explicit fixture zones. Other locale profiles can be added with their own
data and qualification rather than substituting English for a requested locale.

Every newly used API needs a contract or an explicit unsupported decision.

Application registration, generated SDK mechanics and the Canvas watch/reload
workflow are qualified through independent packed installs. AppRegistry exposes
registration/query helpers, not the complete upstream API. The Metro adapter is
a target-scoped resolver and dependency transformer. The optional Metro project
builder retains the same component/registry and native generation boundary,
extracts complete Intl tables and bounds modules for SDK transformation. Its
packed consumer qualification covers the generated Metro graph. Device live reload requires physical testing. Metro browser development adds stateful React Refresh through
one retained module cache, with full reload for unsafe lifetime/configuration
changes. Its installed-consumer qualification is distinct from native stateful
hot reload. Existing React Native and TVOS
targets retain their own resolution and runtime.

## Modal presentation

`Modal` preserves React context through a viewport portal and escapes ancestor
clipping. `animationType` accepts `none`, `fade` and `slide`. Fade changes opacity;
slide translates the viewport vertically. Animated transitions use the existing
JavaScript executor over 300 ms, retain the portal and Back ownership until close
finishes, and cancel retired completions on reversal or unmount. `onShow` follows
opening completion; `onDismiss` follows portal retirement. No-animation closure
remains immediate. Native animation smoothness, physical focus and presentation
timing require device review; this is not a native-thread performance claim.

Back ownership follows the top committed modal's exposure, independently of
parent/child effect registration order. Lower or retired portals cannot consume
Back ahead of that modal. Closing transitions retain ownership, including when
an opening reversal is interrupted again. Mounted route replacement/return tests
retain held-input and queued-completion cleanup; the independent packed consumer
checks nested Back and complete retirement. A fully hidden modal receives a new
presentation order when reopened, placing it above siblings that remained open.
Component mount order does not decide that later presentation. Reversing an
unfinished close preserves its existing order, keeping a retained nested modal
above its parent. Two fixed-seed schedules exercise 96 sibling transitions each;
actual Chromium checks the pinned web manager's Escape routing separately.
The packed SDK/Canvas fixture verifies visible sibling layering and Back cleanup.
These are host lifetimes; native modal ordering remains device-pending.

## TVFocusGuideView

`TVFocusGuideView` follows react-native-tvos on Roku's JavaScript directional
navigation. A spatial move into the guide's region goes to the first mounted,
focusable entry of `destinations` (handles or refs; `setDestinations` on its
ref replaces them), or with `autoFocus` back to the descendant that last had
focus, otherwise to the nearest focusable descendant. An empty guide with
destinations catches moves into its area, which is how tvOS layouts bridge
gaps between rows. `trapFocusUp`, `trapFocusDown`, `trapFocusLeft` and
`trapFocusRight` keep focus from leaving in that direction. Explicit
`nextFocus*` links are not changed, and `safePadding` is accepted and ignored.

## Sliders

The previous renderer supplied `@react-native-community/slider`. Select
starts adjustment. Left and Right change a horizontal slider, and Up and Down
change a vertical slider. Select, Back or loss of focus completes adjustment.
A press moves by `step` or one twentieth of the range when `step` is zero, and
stops at `lowerLimit` or `upperLimit`. Values set through props or `ref.updateValue`
move the thumb without calling the user input callbacks. The slider draws its
track, fill and thumb and exposes the current value to accessibility. Tap-to-seek,
separate track images and custom step marks are ignored with one development
warning. Remote adjustment is host-tested.

## Remote keys

`useTVEventHandler` and `TVEventHandler` receive `up`, `down`, `left`,
`right`, `select`, `playPause`, `rewind`, `fastForward`, `instantReplay`, `back`
and `options` (Roku's ✱ key), with `eventKeyAction` 0 on press and 1 on release and
`repeat` while a key is held. `tag` and `target` identify the observed focus
target when it has a native tag. A `body` is populated only when the host
supplies one. A held key also reports its long press once,
when it starts repeating, as `longSelect`, `longUp` and so on, as
react-native-tvos does on Android TV. Back is not tvOS's `menu`. Returning
true synchronously from an observer marks the key handled. This can
prevent JavaScript directional navigation and the default Back action.
It does not stop other observers or suppress a focused control’s Select
sequence. A focus request, text entry or lost foreground can send
`cancel`. See [remote and dialog examples](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/README.md#remote-and-dialog-apis).

Focusable host views report Select down and release through `onPressIn` and
`onPressOut`. Each callback receives the native numeric `target`.
Cancellation ends a held press with one `onPressOut`. These callbacks do not
make a View focusable on their own. A placeholder that draws no host, such
as `RefreshControl`, has no remote press surface.

Focus guides send layout events for their own rectangle and capture and
bubble focus and blur through the committed ancestry. A host can also supply
`NativeRootOptions.viewInput` to deliver observed pointer, touch, and
accessibility actions to focus guides. The port addresses a mounted view
by its numeric tag and supplies the observed event payload. Touch responders
use those same observations to grant, transfer, and release a gesture.
A Roku remote uses the focus and Select events described above.

`react-native-keyevent` (read by react-tv-space-navigation and the Amazon multi-TV
sample) gets Android-style events made from the same keys: `onKeyDownListener` and
`onKeyUpListener` receive `{ keyCode, action, pressedKey }` (action 0 down, 1 up),
and each repeat of a held key goes to `onKeyMultipleListener` with `repeatcount`. The
codes are DPAD up 19, down 20, left 21, right 22, center 23 (Select), BACK 4,
MEDIA_PLAY_PAUSE 85, MEDIA_REWIND 89, MEDIA_FAST_FORWARD 90 and MENU 82 (Options).
As in the library there is one listener per kind and the `remove*` functions drop
it. A listener only observes: the key still moves focus and still triggers Back.

## Everyday React Native APIs

These small `react-native` APIs exist so ordinary app code runs unmodified. They
are host contracts for the JavaScript surface, not claims about a phone or Apple
TV behavior that Roku does not have.

- [StyleSheet](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/StyleSheet.md)
  merges style arrays from left to right. A nonzero numeric style ID
  throws `C05_STYLE`. A custom preprocessor uses the same code for a
  development warning and leaves the built-in converters in place by default.
- `StatusBar` renders nothing. `setHidden`, `setBarStyle`, `setBackgroundColor`,
  `setTranslucent`, `setNetworkActivityIndicatorVisible` and the stack-entry
  calls are accepted and do nothing; `currentHeight` is `undefined`.
- `KeyboardAvoidingView` is a plain `View`. Its keyboard props are accepted and
  ignored because the Roku keyboard is a separate dialog.
- `LogBox` (`ignoreLogs`, `ignoreAllLogs`, `install`, `uninstall`),
  `TVEventControl` and `TVMenuControl` are no-ops. `Vibration.vibrate`
  reports `C32_PLATFORM_API` in development. Pair actions with visible feedback.
- `I18nManager.getConstants()` returns `isRTL: false` and
  `doLeftAndRightSwapInRTL: true` without a `localeIdentifier`.
  `allowRTL`, `forceRTL` and `swapLeftAndRightInRTL` do nothing.
  Both layout engines pass left-to-right direction to Yoga. Test translated
  labels, truncation and the path through remote controls separately.
- `useColorScheme()` follows [Appearance](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Appearance.md).
  An app override takes priority over the host scheme. With neither,
  the hook returns the configured `colorDefaults` value or `null`.
  `Appearance.setColorScheme("auto")` clears the override.
- [Platform](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Platform.md)
  adds `isTVOS: false`, `isVision: false` and `isTesting: false`.
  `Platform.Version` never throws: it is the device-reported OS version, or `0`
  before one is known or outside a mounted root. `Platform.constants` carries
  `isTesting`, `reactNativeVersion` (0.88.1) and `osVersion` when known.
  `Platform.OS` stays `"roku"` even when `select` falls back to an Android
  or iOS value. See [platform selection](#how-roku-resolves-platform-code).
- `processColor` returns the same signed `0xAARRGGBB` number as React Native on
  Android, and `undefined` for an unparseable string. Roku has no platform colors.
  `PlatformColor` uses a valid trailing `{ fallback: "color" }` option and
  otherwise draws as transparent with a `C05_PLATFORM_COLOR` warning in
  development. `DynamicColorIOS` gives its light color and warns in development.
- `Button` supports `title`, `onPress`, `color` (the button background, as on
  Android), `disabled`, `accessibilityLabel`, `testID`, `hasTVPreferredFocus`,
  `nextFocusUp/Down/Left/Right` and `touchSoundDisabled` (ignored). The title is
  shown as given, and a white ring marks the focused button.
- `useAnimatedValue(initial, config?)` returns one `Animated.Value` per component.
- `Linking.getInitialURL()` resolves to the URL supplied at channel launch, or
  `null` after an ordinary launch. A URL sent to the running channel emits a
  `url` event. `openURL` rejects, `openSettings` resolves without opening a
  settings screen, and `canOpenURL` resolves `false`.
- `Alert.alert(title, message?, buttons?, options?)` shows a focusable dialog
  through `Modal`. `mountApplication` renders its host beside the app, so roots
  created some other way show no alerts. Alerts show one at a time in order. With no buttons it shows OK. The first non-cancel
  button (or the one marked `isPreferred`) takes focus. Back presses the
  `style: "cancel"` button; without one it dismisses only when
  `options.cancelable` is true (then `options.onDismiss` runs), and otherwise it
  is consumed and the alert stays. Only the first
  three buttons show, as on Android, with one `C03_ALERT` warning. `Alert.prompt` and
  `userInterfaceStyle` are not implemented. Pending alerts are dropped when the
  application is disposed.

## The rest of React Native's exports

Every reviewed export of React Native 0.88 resolves in `react-native-roku/react-native`,
so code that imports an Android or iOS API behind a `Platform.OS` check loads
on a Roku. Three kinds:

- **Implemented.** `unstable_batchedUpdates(fn, bookkeeping)` calls
  `fn(bookkeeping)`, because React batches already. `UTFSequence`,
  `unstable_DEFAULT_INITIAL_NUM_TO_RENDER` (7) and `VirtualViewMode` are React
  Native's values. `EventEmitter` and `NativeAppEventEmitter` (the same object
  as `DeviceEventEmitter`) deliver within JavaScript. `ReactNativeVersion`
  reports 0.88.1, `RootTagContext` is a context whose value is 0, `DeviceInfo.getConstants()`
  reports the window and the screen, and `VirtualizedSectionList` is `SectionList`.
  `useAnimatedValueXY` and `useAnimatedColor` return one `Animated.ValueXY` or
  `Animated.Color` per component. `Animated.Color` has `setValue`, listeners,
  `stopAnimation`, `resetAnimation`, `Animated.timing` and `Animated.spring`; it has no
  offsets and no `Animated.decay`.
- **`TVTextScrollView`** (react-native-tvos) is one focus target around a
  `ScrollView`. While it has focus, Up and Down (Left and Right when
  `horizontal`) scroll it `pageSize` points, half the visible length by default,
  and consume the key; at the end the key moves focus on. `scrollDuration`,
  `snapToStart` and `snapToEnd` are accepted and not used. Its focus and blur
  callbacks report the scroller's numeric `tag` and `target` with `eventKeyAction: -1`.
  It has run in host
  tests only.
- **Accepted and ignored (`no-op`).**
  [LayoutAnimation](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/LayoutAnimation.md)
  applies the next layout on commit. The end callback runs asynchronously
  without waiting for the requested duration. `RefreshControl` draws
  nothing and never refreshes, and the `refreshControl`, `refreshing` and `onRefresh`
  props of `ScrollView`, `FlatList` and `SectionList` are accepted and ignored.
  `experimental_LayoutConformance` renders its children. `DevMenu`, `DevSettings` and
  `Systrace` do nothing (`Systrace.isEnabled()` is `false`).
  `NativeDialogManagerAndroid` is `null`, as on iOS.
- **Not on Roku (Android, iOS and internal APIs).** Importing works, and using
  one does not crash the app. Where Roku has an equivalent it is used:
  `TouchableNativeFeedback` acts as `TouchableOpacity`. Otherwise the API gives
  what React Native gives a platform without it, and warns once with
  `C32_PLATFORM_API`: `PermissionsAndroid.check` resolves `false` and `request`
  resolves `"denied"`, `ToastAndroid`, `ActionSheetIOS` and `PushNotificationIOS`
  do nothing, `Settings.get` gives `null`, `Clipboard` is empty,
  `DrawerLayoutAndroid` and the `unstable_Virtual*` containers draw their
  children, `ProgressBarAndroid` draws a spinner only when indeterminate,
  `InputAccessoryView` draws
  nothing, `unstable_NativeView` and `unstable_NativeText` are `View` and `Text`.
  `DynamicColorIOS` and `PlatformColor` are described above. `codegenNativeComponent`,
  `requireNativeComponent` and `NativeComponentRegistry.get` look for a
  registered view. A missing view draws only its children and warns with
  `C03_NATIVE_COMPONENT`. `codegenNativeCommands` drops each command and
  warns with its name. `registerCallableModule` does nothing. Only an API whose made-up
  answer would make the app act wrongly still throws `C32_PLATFORM_API`:
  `Networking.sendRequest`, `unstable_VirtualColumnGenerator` and
  `unstable_createVirtualCollectionView`. `usePressability` gives handlers that
  call the press callbacks it was given, with one warning; a View is not pressed
  on Roku, so use `Pressable`. The table in the
  [failure policy](failure-policy.md#android-and-ios-only-apis) lists each API's
  answer.

## Library registration

Metro and esbuild discover [Roku declarations](library-support.md) across
the application’s installed dependency graph. Library authors own their native
names, views, entry files and behavior. A stock package without a declaration
uses its ordinary JavaScript. For rollback, restore the older renderer and
matching lockfile. The following adapter descriptions and device records
document earlier releases. They do not qualify external implementations.

## Video through react-native-video

Install `react-native-video` and the companion. Keep the ordinary import for
standard v6 calls. Wrap the view with a [scoped observer](#observing-a-video-view)
for native timing, buffering and download information.

The preview companion’s `RCTVideo` binding reports `C30_VIDEO_FORMAT`
in `onVideoError` when it cannot resolve a format for a nonempty URI.
For an HLS URL without a file extension, set `source.type` to `"m3u8"`.
An explicit type other than `"auto"` takes precedence over the extension,
so also check for a stale type after changing the URL. The renderer’s
[SceneGraphVideo](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/SceneGraphVideo.md)
takes a source with a `format` field instead.

The following table records the historical v6 adapter behavior.

| What                                                                                                                                                                                    | On Roku                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source.uri`, `source.type`, `source.headers`, `source.startPosition` (milliseconds)                                                                                                    | Played. The format comes from `type` (`m3u8`, `mpd`, `mp4`, `mkv`, `ism` or the MIME type) or the address's extension.                                                                            |
| `paused`, `muted`, `repeat`, `progressUpdateInterval`                                                                                                                                   | As on other platforms.                                                                                                                                                                            |
| `rate`, `volume`                                                                                                                                                                        | `rate={0}` pauses and `volume={0}` mutes; other values play at normal speed and full volume, with a development warning.                                                                          |
| `poster` (a string or `{ source, resizeMode, style }`), `posterResizeMode`, `renderLoader`                                                                                              | Drawn over the video until its first frame.                                                                                                                                                       |
| `selectedAudioTrack`, `selectedTextTrack`                                                                                                                                               | By `index`, `title` or `language`. The Video node reports embedded captions. An explicit system selection follows the Roku caption settings.                                                      |
| `onLoadStart`, `onLoad`, `onBuffer`, `onProgress`, `onReadyForDisplay`, `onSeek`, `onEnd`, `onError`, `onPlaybackStateChanged`, `onPlaybackRateChange`, `onAudioTracks`, `onTextTracks` | Reported in react-native-video's shapes. `onLoad` reports decoder readiness. Unknown live duration and natural size are reported as zero. `onError` carries Roku's bounded codes in `error.roku`. |
| Ref `seek`, `pause`, `resume`, `getCurrentPosition`, `setVolume`                                                                                                                        | Work; `getCurrentPosition` resolves 0 before playback.                                                                                                                                            |
| `resizeMode="cover"` or `"stretch"`, `controls`, `fullscreen`, side-loaded `textTracks`, the fullscreen and picture-in-picture ref methods                                              | Roku letterboxes video (`contain`) and this adapter draws no controls or side-loaded subtitles. These warn once in development. Build controls with `Pressable` and the ref.                      |
| DRM, an unresolved numeric asset ID, `file://` addresses, an unknown stream format                                                                                                      | `onError` with `C30_VIDEO_DRM`, `C30_VIDEO_URI` or `C30_VIDEO_FORMAT`; the screen keeps running. A source without an address shows nothing and reports nothing.                                   |

A failed load reports `onError` even if the device sends a final `finished`
state during cleanup. The adapter suppresses `onEnd` for that failure.
Replacing the video from an event handler stops the remaining callbacks
for the old source.

For full-screen playback with the built-in adapter, set `rokuNativeControls`.
When no loader or poster covers playback, the native Video takes focus so Roku
handles the Options overlay, trick-play controls and instant replay. Supply `source.rokuBif` with
the available `sd`, `hd` and `fhd` BIF URIs, or use a stream with its own
thumbnail tracks. The native player uses the system caption setting by default
with these controls. Disable the prop while showing a React overlay, and use
the screen's Back handler for navigation.
[Roku Video node](https://developer.roku.com/dev/docs/video) ·
[Roku captions and replay](https://developer.roku.com/dev/docs/closed-caption)

Both Roku bundlers package a static `require("./video.mp4")` or MP4 import and
return a source descriptor with its `pkg:/` URI. Pass the descriptor to
`react-native-video` or `expo-video` as the source.

Both bundlers also package ordinary MP3 imports and return a source
descriptor with a `pkg:/` audio URI. The existing Expo audio and
TrackPlayer adapters can use that URI for playback. WAV sound effects
continue to use Roku's separate sound-effect path.

A new `source` object with the same fields keeps the stream playing; a different
address starts a new one. On a Roku Ultra, HLS and MP4 fixtures loaded and
reported `onLoadStart`, `onBuffer`, `onLoad` (duration 60), `onReadyForDisplay`
and `onProgress`; Pause, a 10-second seek while paused (`onSeek`, still paused
afterwards), switching the source to MP4 and playing to `onEnd` behaved as
above.

## Masked view

`@react-native-masked-view/masked-view` accepts an opaque, childless
`View` with `StyleSheet.absoluteFill`. Hosts with bitmap masking also render
its corner radii. OpenGL Roku players accept a React Native `Image` with a
packaged PNG source, `style={StyleSheet.absoluteFill}` and
`resizeMode="stretch"` as the alpha mask. Unsupported mask elements
draw the children and emit one development warning.

## Gradient and image libraries

`react-native-qrcode-svg` supports plain QR matrices. Its dynamic SVG paths
use flat stroke ends to preserve the light modules between dark runs. SVG
logos, gradients and clip paths still follow the dynamic SVG limits.

The previous `react-native-linear-gradient` adapter used the same native gradient as the
`expo-linear-gradient` adapter (2 to 8 colors, the OS 16 Effect), as its default
export. `useAngle` with `angle` (degrees, 0 runs bottom to top, 90 left to
right) and `angleCenter` become start and end points.

`react-native-fast-image` and `@d11/react-native-fast-image` resolve to a
`FastImage` that draws through `Image`'s Poster. `onLoad` reports
`nativeEvent.width` and `height` of the decoded bitmap, `onError` takes no
argument, `FastImage.preload` loads each image on the device, and
`clearMemoryCache` and `clearDiskCache` resolve without doing anything because
Roku owns its cache. `priority` and `cache` are ignored; `headers` are dropped as
they are for `Image`.

On a Roku Ultra, a `FastImage` with `resizeMode={FastImage.resizeMode.cover}`
drew a 756 by 413 PNG and reported that size, and a `LinearGradient` with
`useAngle angle={90}` drew a left-to-right fade beside it.

## Device facts through react-native-device-info

The previous renderer supplied `react-native-device-info`, with the
library's named exports and default object. The SDK host describes the device
and channel the first time an app asks, so apps that never ask pay nothing at
launch:

| Function                                                       | On Roku                                                                            |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `getModel`, `getDeviceName`                                    | The model's display name, such as `Ultra`                                          |
| `getDeviceId`                                                  | The model number, such as `4850X`                                                  |
| `getBrand`, `getManufacturer`                                  | `Roku`, or the TV maker for a Roku TV                                              |
| `getSystemName`, `getSystemVersion`, `getBuildId`              | `Roku OS`, its `major.minor.revision`, its build                                   |
| `getVersion`, `getBuildNumber`, `getReadableVersion`           | The channel's `major.minor.build` (from `roku.config.json`), its build             |
| `getApplicationName`, `getBundleId`                            | The channel's title, and its ID (`dev` when sideloaded)                            |
| `getUniqueId`, `getInstanceId`                                 | Roku's `channelClientId`: stable for this device and channel                       |
| `getDeviceType`, `isTablet`, `hasNotch`                        | `Tv`, `false`, `false`                                                             |
| `isEmulator`, `isEmulatorSync`                                 | Return true only when the reported model identifies Roku Cloud Emulator.           |
| Battery, memory, disk, carrier, addresses, install times, ABIs | `-1`, `false`, `"unknown"` or `[]`, as the library answers where a fact is missing |

The hooks (`useIsEmulator`, `useDeviceName`, `useManufacturer` and the battery
hooks) answer at once. Without a mounted root, identity fields such as the
model default to `"unknown"` and emulator status defaults to false. The SDK's device object leaves `channelClientId` empty on Roku OS
16.0.4, so the device-facts task reads it with `GetChannelClientId()` in its
startup reply. On a Roku Ultra a sideloaded app read `Ultra`, `4850X`,
`Roku OS 16.0.4`, its title, version `0.0.1`, ID `dev` and a client ID, with
`react-native-localize` giving `en-US` and `US/Eastern` and
`react-native-config` the public values listed in `dotenvImports`.

## Fonts through expo-font

Install `expo-font` and the companion. The companion's build plugin checks
literal font requests. Its `ExpoFontLoader` binding registers packaged
faces. It does not implement `renderToImageAsync`. The `C21_FONT_IMAGE`
error below came from the [0.88.3 font adapter](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/expoFont.ts).
The following table describes that adapter.

| expo-font                                    | On Roku                                                                                                                                                        |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useFonts`, `loadAsync`                      | `[true, null]` and a resolved promise when every name is a packaged face (`fonts.assets`) or family (`fonts.families`). The font files they name are not read. |
| A name the build did not package             | One `C04_FONT_ASSET` warning in development naming the fonts and the `fonts.assets` change. Loading still succeeds and text draws in the default font.         |
| `isLoaded`                                   | Whether the name is packaged; `false` before the app's root mounts.                                                                                            |
| `isLoading`, `unloadAsync`, `unloadAllAsync` | `false`, and resolved promises: packaged fonts stay with the channel.                                                                                          |
| `getLoadedFonts`                             | The packaged names the app asked for.                                                                                                                          |
| `renderToImageAsync`                         | The SDK host returns a temporary PNG with its measured width, height and scale. Custom hosts without the bitmap service reject with `C21_FONT_IMAGE`.          |

On a Roku Ultra the adapter tour's `useFonts` check passed for the starter's
packaged Inter family and a face (on the unreleased branch; rc.4 has no
adapter).

## Assets through expo-asset

The previous renderer supplied `expo-asset`. A channel's images and
fonts are packaged with it, so every asset is already on the device:
`Asset.fromModule(require("./image.png"))`, `Asset.loadAsync` and `useAssets`
resolve imported files to their packaged addresses (`pkg:/images/…`) with
`downloaded: true`, and `downloadAsync` resolves without fetching. Apps that
preload assets behind their splash screen run unchanged. On a Roku Ultra the
adapter tour's `Asset.loadAsync` of a packaged image passed (unreleased branch).

## Lists through FlashList

The preview failed the new architecture check on the host. See the
[tested version](library-support.md#does-not-load-yet) and the
[FlatList grid example](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/FlatList.md).

The [0.88.3 FlashList adapter](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/react-native/shopifyFlashList.ts)
issued `C03_FLASH_LIST` for masonry. Neither the preview renderer nor
its companion supplies that adapter. An import failure can happen before
the library sees any list props.

The old adapter drew the list with the windowed [FlatList](#windowed-collections).
`data`, `renderItem` (with `target: "Cell"`), `keyExtractor`, `numColumns`,
`horizontal`, headers, footers, separators, `extraData`, viewability,
`onEndReached`, `onStartReached`, `initialScrollIndex` and `onLoad` worked as
FlatList's. The ref's `scrollToIndex` reached unmeasured rows
by jumping to their estimated offset and retrying.
`scrollToOffset`, `scrollToItem`, `scrollToEnd`, `scrollToTop` and
`recordInteraction` worked. The adapter ignored `estimatedItemSize`, `drawDistance`,
`getItemType`, `overrideItemLayout` and the recycle pool settings. It drew
`masonry` as a grid. It provided `AnimatedFlashList`, `useRecyclingState`,
`useLayoutState` and `useMappingHelper` and omitted the benchmark helpers.
On a Roku Ultra the adapter tour's horizontal FlashList drew its tiles
and called `onLoad` (unreleased branch).

## Keep awake and web browser

The previous renderer supplied `expo-keep-awake`. A Roku
channel cannot keep the screen saver away; Roku suspends it only while video
plays. `useKeepAwake`, `activateKeepAwakeAsync` and `deactivateKeepAwake`
succeed and do nothing, and `isAvailableAsync` resolves `false`.

The preview companion’s `ExpoWebBrowser` module resolves `openBrowserAsync`
with `{ type: "cancel" }`. Its `openAuthSessionAsync` rejects with
`ERR_WEB_BROWSER_UNAVAILABLE`. For TV sign-in, show an address or QR code
for a phone and use a device code flow.

The [0.88.3 browser adapter](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/expoWebBrowser.ts)
used `C21_WEB_BROWSER`. The current renderer still uses that code in
[React Native’s private link helper](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/react-native/privateImports/openURLInBrowser.ts)
for a warning when a welcome screen link cannot open.

## Expo modules and native module shims

`expo-modules-core` and the same names from `expo` (Expo SDK 57 and later
re-export them) previously used a renderer adapter. That adapter was
the JavaScript half of Expo's native module system: `CodedError`,
`UnavailabilityError`, `Platform` (`OS` is `"roku"`), `EventEmitter`, `NativeModule`,
`SharedObject`, `SharedRef`, `useReleasingSharedObject`, `createPermissionHook`,
`PermissionStatus`, `uuid` (v4 from the device's secure random bytes, and v5),
`registerWebModule` and the rest of the package's exports.

Expo's packages are JavaScript around one native module, so each package's own code
runs against a stand-in for that module. `requireNativeModule(name)` gives the
module's answer for a platform without the feature, with one `C03_NATIVE_MODULE`
warning in development:

- availability questions (`isAvailableAsync`, `hasHardwareAsync`, `isEnrolledAsync`)
  resolve `false`, and permissions resolve `denied` with `canAskAgain: false`;
- an action whose result the app would act on rejects with `ERR_UNAVAILABLE`: a
  position (`expo-location`), a push token or a scheduled notification
  (`expo-notifications`), a recording or a sound (`expo-av`, `expo-audio`), an
  opened database (`expo-sqlite`) and any write or read of file content
  (`expo-file-system`). `expo-local-authentication`'s `authenticateAsync` resolves
  `{ success: false, error: "not_available" }`, never success;
- nothing can be picked (`expo-image-picker` resolves `canceled`), the orientation
  is landscape and cannot be locked (`expo-screen-orientation`), and `expo-updates`
  answers as its web version does: disabled, with no update to fetch;
- `requireNativeView` draws its children (`expo-blur`'s `BlurView`, the camera
  view, the Apple button) with one `C03_NATIVE_COMPONENT` warning, like
  `requireNativeComponent`;
- `requireOptionalNativeModule` is `null`, so a package's own fallback runs
  (`expo-apple-authentication`, `expo-file-system/legacy`), except for
  `expo-haptics`, whose calls resolve and do nothing.

`expo-audio` has real classes (the package patches `AudioPlayer.prototype` as it
loads) but its player never loads or plays: `isLoaded` and `playing` stay `false`.
An imperative player cannot own the mounted `SceneGraphAudio` element Roku needs,
and a made-up playback state would be wrong. `expo-file-system` maps its
directories to Roku's file systems (`pkg:/` for the bundle, `cachefs:/` for the
cache). Asynchronous reads and writes use the Roku file task.
`expo/devtools` gives an unconnected client, `expo/internal/install-global`
defines a lazy global, and two `expo-router/build/global-state` files exist so
`@sentry/react-native` loads and skips route naming.

The modern `File.downloadFileAsync` uses the native file task to stream HTTP or
HTTPS directly into a cache or temporary file. A destination directory uses the
filename from the URL. A successful response replaces an existing file only when
`idempotent` is true. The transfer uses the file task's 30-second deadline.
Progress callbacks and resumable download tasks are unavailable.

`react-native-fs` uses the same Roku file task for reads and directory listings
under `pkg:/`, `cachefs:/` and `tmp:/`. It writes, appends, copies, moves and
deletes within cache and temporary storage. Expo legacy base64 reads and RNFS
range reads use Roku's byte-window API. The SDK host uses the native file task
for MD5 and SHA-1/224/256/384/512 checksums within Roku's signed byte range.
Custom hosts without the digest port retain SHA-1 and SHA-256. Foreground HTTP
and HTTPS downloads return the job ID, response status and written bytes.
Progress callbacks report changes in the staged size up to every 250 ms.
The total is unknown during the transfer. The completion event reports the
actual final size. An unsuccessful HTTP response reports zero written bytes
and leaves any existing destination in place. The transfer expires after 25
seconds. Background and resumable downloads, begin callbacks, custom timeouts,
uploads and cancellation are unavailable. File metadata includes the observed
type and size. Persistent documents, timestamps, Unix mode, positional writes
and iOS file protection are unavailable.

`mixpanel-react-native` selects its JavaScript SDK for event tracking and
storage. Mixpanel's native autocapture features are unavailable.

`@datadog/mobile-react-native` keeps application content mounted through
`DatadogProvider` when its mobile telemetry services are absent. The provider
emits one development warning and leaves initialization callbacks uncalled.

For the earlier `react-native-encrypted-storage` binding and migration
limits, see [keychain and encrypted storage](#keychain-and-encrypted-storage).

`lottie-react-native` uses Roku's AnimatedImage decoder for small animations.
Pass animation JSON, a packaged URI, or an HTTP URL through the normal Lottie
source prop. The host stages in-memory JSON in temporary storage and removes it
when the view releases it. Play, pause, resume and reset control the native
node. Loaded and finish callbacks come from its playback observations. If the
decoder or file port is unavailable, the view keeps its space and warns once
in development. Controlled progress, frame ranges, recoloring, and custom
speed or duration are unavailable.

## React Native's private imports

Libraries import a few files under `react-native/Libraries/` that React Native does
not export. The build maps each to a file of this package and fails on any other.
The mapped paths are `Utilities/codegenNativeComponent`, `Utilities/codegenNativeCommands`,
`Utilities/binaryToBase64`, `Utilities/PolyfillFunctions`, `Utilities/Platform`,
`ReactNative/requireNativeComponent`, `NativeComponent/NativeComponentRegistry`,
`NativeComponent/ViewConfigIgnore`, `vendor/emitter/EventEmitter`, `Core/ExceptionsManager`,
`Core/Devtools/parseErrorStack`, `Core/Devtools/symbolicateStackTrace`,
`Core/Devtools/getDevServer`, `BatchedBridge/BatchedBridge`, `Promise`,
`Image/resolveAssetSource`, `StyleSheet/processColor`, `StyleSheet/flattenStyle`,
`Components/View/ViewNativeComponent`, `Text/TextNativeComponent` and
`Components/TextInput/TextInputState` (the focused input is the TextInput whose keyboard
dialog is open), and `react-native/package.json`, which reports the React Native release whose API this
package follows (the version in `Platform.constants.reactNativeVersion`).
A native component lookup draws children, an exception
reaching `ExceptionsManager.handleException` goes to `console.error`, and there is
no symbolication server or dev server.

## Random values and uuid

The previous renderer supplied `react-native-get-random-values`.
Importing it installs `crypto.getRandomValues` and `crypto.randomUUID`, which `uuid`
and `nanoid` call. The bytes are the same ones `expo-crypto` returns: the Roku
runtime's `crypto.getRandomBytes`, OpenSSL's `RAND_bytes` on the device. No call ever
uses `Math.random`, and a host that cannot supply the bytes throws, because a repeated
UUID or a guessable token would make an app act wrongly. A `crypto.getRandomValues`
the host already has is kept. Like the package, it accepts integer typed arrays of up
to 65536 bytes.

`react-native-quick-crypto` uses Roku's Nitro adapter for incremental SHA-1 and SHA-256
through `createHash` and `createHmac`. Hashes can be copied before finalization. Both methods
support digest byte encodings and run in JavaScript. Unsupported digest algorithms,
native ciphers, timing-safe comparison and OpenSSL version queries throw.

## WatermelonDB SQLite storage

Roku has no SQLite storage. The WatermelonDB 0.28 SQLite adapter reports that error to
`onSetUpError` and through `initializingPromise`. Database operations such as `fetchCount()`
reject with the same error. Applications that want an in-memory database can select
WatermelonDB’s LokiJS adapter explicitly.

## Storage through react-native-mmkv

The preview host failed at import in NitroModules. Keep the working
renderer and lockfile for an existing store until you have verified
a [replacement](library-support.md#does-not-load-yet).

The [0.88.3 MMKV adapter](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/mmkv.ts)
issued the `C21_MMKV_` codes below. Neither preview package supplies
that adapter. If the app fails in NitroModules, address the import first.
That failure says nothing about the saved data or the key.

The old adapter supplied version 3's `new MMKV()`
and version 4's `createMMKV()`, with `getString`, `getNumber`, `getBoolean`,
`getBuffer`, `set`, `remove` (and version 3's `delete`), `contains`, `getAllKeys`,
`clearAll`, listeners and the hooks (`useMMKV`, `useMMKVString`, `useMMKVNumber`,
`useMMKVBoolean`, `useMMKVBuffer`, `useMMKVObject`, `useMMKVListener`, `useMMKVKeys`).
The adapter read and wrote the channel registry synchronously.

- A host without synchronous registry access raised `C21_MMKV_STORAGE`.
  A refused write threw from `set`. A later flush failure was reported
  and the next write threw `C21_MMKV_PERSIST`.
- With a wrong or missing key for an encrypted store, the adapter warned
  and showed an empty store. Writes, deletes through the instance and key
  changes failed with `C21_MMKV_ENCRYPTION`. Both recovery strategies
  preserved records. Only use `deleteMMKV(id)` for an intentional reset.
- The old adapter supported `encryptionKey` and could read legacy plaintext
  values, encrypting them on the next write to each value. `encrypt(key)`
  and `recrypt(key)` rotated stored values. `decrypt()` and
  `recrypt(undefined)` removed encryption.

## Keychain and encrypted storage

These are earlier bindings. The preview pair has no replacement for
`react-native-encrypted-storage`. Its native module dependency was
[identified in source](library-support.md#does-not-load-yet) and still
needs a host test.

`react-native-keychain` and `react-native-encrypted-storage` use Roku's device
encryption and channel registry. Generic credentials, internet credentials and
encrypted string entries have separate stores. Each update is serialized and
settles when the registry confirms persistence. Keychain reports
`RokuDeviceCrypto` as its storage type and rejects requests for mobile
authentication, lock-screen protection, specific Android key types, shared
web credentials or cloud synchronization. A host without device-encrypted
storage rejects library credential operations. The registry capacity applies.

## Expo device, application and localization

The 0.88.3 renderer supplied all three adapters. Neither the 0.88.4-rc.2
renderer nor `@react-native-roku/adapters@0.88.0-rc.1` registers them.
Test each upstream import and the operation you use before relying on
these earlier return values or catching these codes.

- [`expo-device` in 0.88.3](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/expoDevice.ts)
  reported `DeviceType.TV`, Roku OS and available model information.
  Memory, year class and CPU facts were `null`. `getUptimeAsync` rejected
  with `C03_EXPO_DEVICE`. The emulator check ran at import time.
  `isSideLoadingEnabledAsync` returned true for channel ID `dev` and
  rejected otherwise. `isRootedExperimentalAsync` also rejected.
- [`expo-application` in 0.88.3](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/expoApplication.ts)
  exposed the channel title, ID and version. Installation time requests
  rejected with `C03_EXPO_APPLICATION`. `getAndroidId` and
  `getInstallReferrerAsync` returned or resolved to empty strings.
- [`expo-localization` in 0.88.3](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/expoLocalization.ts)
  returned one locale with currency, separators, text direction,
  measurement system and temperature unit, and one Gregorian calendar
  in the device’s time zone.

## Locale through react-native-localize

The preview no longer includes this adapter. Check the
[native and shared paths](library-support.md#does-not-load-yet)
before relying on a device locale.

The [0.88.3 locale adapter](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/localize.ts)
used the device’s `currentLocale`. For example, `getLocales()` returned
one entry with `languageTag: "en-US"` for `en_US`. The adapter marked
Arabic, Hebrew, Persian and Urdu as right to left. That flag described
the language. It did not switch the layout direction.
`getCountry()` returned the country and `getTimeZone()` the device’s
time zone, falling back to `Etc/UTC`. `findBestLanguageTag` matched a full tag first, then the
language alone. `getCurrencies`, `getNumberFormatSettings`, `uses24HourClock`,
`usesMetricSystem` and `getTemperatureUnit` used a small country and
language table. An unlisted country had no currency entry. `getCalendar`
returned `gregorian` and `openAppLanguageSettings` resolved without
opening a settings screen.

## Public build settings

The renderer has retired its `react-native-config` adapter. For named imports
such as `import { API_BASE } from "@env"`, set
`"dotenvImports": ["API_BASE"]` in `roku.config.json`. Both bundlers use
`.env` or the file selected by `ENVFILE`. Missing values are `undefined`.
Every selected value ships in the channel. Never include secrets.

## How Roku resolves platform code

Platform file selection can reuse portable code. A fallback to an Android
or iOS file cannot provide that platform's native runtime.

- `Platform.OS` stays `"roku"`, with `Platform.isTV` true. Code that checks
  `Platform.OS === "android"` does not take the Android branch. Use
  `Platform.select` or `Platform.isTV` instead.
- `Platform.select` takes the first of `roku`, `native`, `default`, `android`,
  `ios` that is present. A value given only for `android` or `ios` is used last
  (`android` first), and a development build warns once, naming the keys, so you
  can add a `roku`, `native` or `default` key. Values are returned as given: a
  function is not called and a nested object is not merged.
- For a relative import such as `./Card`, the [shared resolver](https://github.com/react-native-roku/react-native-roku/blob/HEAD/build/resolution.mjs)
  normally tries `Card.roku`, `Card.tv` and `Card`, then the same variants
  of `Card/index`. In app code a plain file that renders a recognized HTML
  element can give way to a `.native` sibling. This also applies to
  resolved app aliases.
- For packages supplying Roku bindings and libraries served by a
  companion, the default order is `.roku`, `.tv`, `.native`, then plain.
  A [binding declaration](library-support.md) can set `nativeFiles: false`
  to keep the usual order.
- A dependency's plain file with a runtime import of `unstable_createElement`
  from `react-native` or `react-native-web`, or a `react-native-web/` subpath,
  can also select a native or mobile sibling. An explicit dependency order
  disables this check. See [fallback selection](https://github.com/react-native-roku/react-native-roku/blob/HEAD/build/platformFallback.mjs).
- When ordinary resolution fails, esbuild checks for a `.native` sibling
  before mobile fallbacks. By default the mobile fallback order is
  Android then iOS. For example, with just `Card.android.js` and
  `Card.ios.js`, Android wins. The fallback warning identifies the first
  such choice per package.
- To prefer native siblings for relative imports in app and workspace source, set
  `"platformFileOrder": {"app": ["roku", "tv", "native", "android", "default"]}` in
  `roku.config.json`. A separate `dependencies` list applies to files under
  `node_modules`. Each list starts with `roku` and `tv` and includes `default` for
  the unsuffixed file. Omitted scopes retain the usual resolver. Bundler package
  entries, explicit module adapters, and the fallback for missing files keep their
  existing rules.
- To opt out or override: add the Roku file yourself (`Foo.roku.js` next to it);
  map the import in `roku.config.json` `"modules"`; or set `"platformFallback"`
  in `roku.config.json` to `false` (no Android or iOS fallback) or to a list such
  as `["ios"]` or `["ios", "android"]` for the order to try.
- The [starter TypeScript configuration](https://github.com/react-native-roku/react-native-roku/blob/HEAD/tsconfig.consumer.json)
  uses `moduleSuffixes: [".roku", ""]` and the `roku` custom condition.
  It does not mirror every bundler fallback. Use a `.roku.tsx` file
  beside the shared screen when the editor and build disagree.
- For an unregistered module, `TurboModuleRegistry.get` returns `null`,
  `NativeModules` returns `undefined` for that property and
  `getEnforcing` throws. This includes `RNSound`, `RNCClipboard` and
  `RNBootSplash` in the [unbound renderer](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/react-native/nativeModules.test.ts).
  Check [library bindings](library-support.md) before importing a package
  that requires one of these modules at startup.

## Packages, Node modules and fonts

Both esbuild and Metro recognize React Native package entries. Check
which entry your package supplies and whether it calls a native module.

- **Entries.** A package's `react-native` entry is used first, then `browser`,
  then the ordinary ones. For `exports` the conditions are `roku`, `react-native`,
  `browser`, `import` or `require`, and `default`; for the fields they are
  `react-native`, `browser`, `module`, `main`. Conditions match in the order a
  package lists them, so when a package lists both `react-native` and `browser`
  the build tries `react-native` on its own first, then `browser`: a browser
  build can assume a DOM, and a React Native one never does. Adapters and aliases
  in `compatibility/registry.json` and the `modules` in `roku.config.json` still
  win over all of this.
- **SDK packages.** `@roku-sdk/tooling`, `@roku-sdk/dev-tools`, `@roku-sdk/rsg-ts`
  and the default Inter font (`@expo-google-fonts/inter`) are dependencies of
  `react-native-roku`. An app that lists none of them still builds: the build uses
  the app's own copy when there is one, otherwise the copy `react-native-roku`
  installed, and links the ones the app lacks into the generated host under `.roku`
  for the SDK stage. `@types/react` and `@types/node` still come from the app.
- **Path maps.** An object-form `react-native` or `browser` field swaps one file
  for another inside the package (`"./lib/node.js": "./lib/browser.js"`), and
  `false` makes an empty module. They apply to a package's entry and its internal
  imports. For example, `qrcode` uses the browser entry for QR matrix generation.
- **Node modules.** A library that still reaches `events`, `util`, `fs`, `http`,
  `stream`, `zlib`, `crypto`, `buffer` and the rest never stops the build.
  An installed package of that name wins (an app's `events` or `buffer`, a
  `stream-browserify` named in a `browser` map). Otherwise `events`, `util`,
  `assert`, `path` and `url` are small bundled versions, and every other module
  is an empty one: any property is a function that does nothing and returns
  `undefined`, and a class can be extended. The first use in a development build
  warns once per module with `C40_NODE_BUILTIN`; production builds are silent. If
  the library needs the module, install a package that works without Node, or
  map it in `roku.config.json` `"modules"`.
- **react-dom.** Libraries such as tamagui, gluestack and react-aria import
  `flushSync` from `react-dom`. A Roku has no DOM, so `react-dom` always resolves
  to a stand-in: `flushSync` and `unstable_batchedUpdates` run their callback,
  `createPortal` returns its children, and the DOM calls (`render`, `hydrate`,
  `findDOMNode`) do nothing, with one `C40_NODE_BUILTIN` warning each.
- **Default imports of CommonJS libraries.** Metro gives `import X from "lib"` the
  library's `exports.default` when the library sets `__esModule` (Babel and TypeScript
  output). esbuild alone gives the whole `module.exports` to a file under a package of
  type `module`, which the starter app is. The Roku build matches Metro: such an import
  goes through a small module that re-exports the library with Babel's default rule.
  `require()` still returns `module.exports`, and a library that is itself an ES module
  is untouched.
- **React Native's `promise` polyfills.** `promise/setimmediate/done`, `finally`,
  `es6-extensions` and `rejection-tracking` (used by Sentry and Crashlytics) resolve to
  stand-ins over the native Promise unless the app installs `promise`. `done` is added to
  `Promise.prototype`; rejection tracking's `enable` and `disable` do nothing, with one
  `C40_NODE_BUILTIN` warning in development.
- **JSX and Flow in `.js` files.** `.js` files may contain JSX. A file whose
  leading comment has `@flow` has its types stripped (esbuild build; Metro's
  Babel preset does this itself). Only those files go through Babel, and the
  result is kept in the build cache. Flow enums have runtime values and stop the
  build with a message.
- **Font files.** `.ttf` and `.otf` imports work in both builds and give a small
  description of the file. A font reaches the channel only when it is packaged
  (see [fonts through expo-font](#fonts-through-expo-font)). The icon sets of
  `@expo/vector-icons` and `react-native-vector-icons` are packaged for you: the
  build finds each bundled set's `createIconSet(glyphMap, "family", font)` call and
  packages that font under that family name, so `<Ionicons name="home" />` draws
  its glyph. Only sets in the bundle are packaged, because a channel is limited to
  4 MB (the Metro build packages the sets the app's own files import, since Metro
  includes every module a package requires). A font named in `roku.config.json`
  `fonts` wins by name. The `react-native-vector-icons` FontAwesome 5 and 6 sets
  also package the regular, solid and brand fonts they ship. Pro styles require the
  corresponding licensed font files. On the SDK host,
  `react-native-vector-icons` can generate a square PNG from a packaged glyph
  with `getImageSource`. The image URI remains valid until the host retires.
  The cache admits up to 2 MiB of uncompressed bitmap area. Synchronous
  extraction and runtime loading of external font files are unavailable.

## Libraries with Android or iOS code

The build checks bundled packages for `codegenConfig`, a top-level
`.podspec` or an Android build file (`android/build.gradle` or
`android/build.gradle.kts`). For example, the
[warning fixture](https://github.com/react-native-roku/react-native-roku/blob/HEAD/build/nativeLibraries.test.mjs)
has an app that imports `native-axis`. With the CLI prefix, the
warning reads

```text
Warning: native-axis (imported by src/App.tsx) contains Android or iOS code, which Roku cannot load. Check for a Roku binding or a .roku file. See docs/library-support.md.
```

The importer appears when the build finds a direct import outside
`node_modules`. The check skips packages supplied by a Roku declaration,
the core runtime packages and files that contribute zero bytes. It
uses bundle metadata, so a clean report cannot establish that every
native method works.

For a warning, identify which native feature the app needs. Check
[installed bindings](library-support.md) and try the feature through
its public API. If the library cannot run on Roku, move the import
to the other platform's implementation and provide a `.roku.tsx`
alternative. When bundling itself fails inside a native dependency,
look for `The Roku build stopped inside a native library.` and the
underlying error.

## Libraries with no Roku equivalent

**The table describes older bundled adapters.** In particular, the
preview host failed to load Skia. WebView, the YouTube wrapper and
Share need separate checks. See [versions and alternatives](library-support.md#does-not-load-yet).
Keep unsupported imports in platform-specific files. A `Platform.OS`
check around a component cannot prevent a top-level import from running.

| Library                       | On Roku                                                                                                                                                                         | Use instead                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `react-native-webview`        | `WebView` is an empty view; nothing loads and its methods do nothing.                                                                                                           | Render the content with React Native views, play a stream with `react-native-video`, or show a QR code.           |
| `react-native-youtube-iframe` | An empty view of `height` by `width`; never ready; getters answer 0, `false` and empty. `getYoutubeMeta` works.                                                                 | `react-native-video` with a stream address, or a QR code for the video.                                           |
| `react-native-maps`           | `MapView` draws an empty view and its children; markers and overlays draw nothing; camera commands do nothing; `takeSnapshot` and point lookups reject. `AnimatedRegion` works. | A static map image or SVG, and the address as text.                                                               |
| `react-native-google-cast`    | Cast state is `noDevicesAvailable`, no devices, session or media status; dialogs report that they were not shown; `CastButton` is an empty view.                                | A Roku is a cast receiver, not a sender. Start playback on it from a phone with DIAL or the External Control API. |
| `@shopify/react-native-skia`  | `Canvas` clips basic filled circles and rectangles with group transforms. Advanced drawing effects and snapshots are unavailable.                                               | `react-native-svg` for paths, `expo-linear-gradient` for gradients, `Image` for pictures.                         |
| `react-native-share`          | `open` rejects with `User did not share` (or resolves dismissed with `failOnCancel: false`); `shareSingle` and `isPackageInstalled` answer not shared and not installed.        | Show the link or code on screen, or as a QR code.                                                                 |

Skia `Canvas` measures and clips to its React Native view. It can report
measured dimensions through `onSize`. `Fill`, `Circle`, `Rect` and `Group`
accept plain and Reanimated shared values for the supported geometry, color
and opacity, with 2D transforms available on circles, rectangles and groups.
Circles use Roku's rounded-surface effect where supported. Stroke and shader
effects, custom clipping, blend modes and Skia image operations are unavailable.
Loading hooks return `null`, and the Skia factory still returns inert objects.
The `Matrix4`, `translate`, `scale` and `multiply4` helpers return row-major
matrices for JavaScript calculations.

The earlier `react-native-pager-view` adapter drew the current page only
(`initialPage` first), and `setPage` and `setPageWithoutAnimation` move to
another page at once and report it through `onPageSelected`. There is no touch
swiping, scroll offset or overdrag, and pages that are not current are not
mounted. Move between pages from a key press handler or a tab bar.

The earlier `react-native-keyboard-controller` adapter provided
`KeyboardProvider`, `KeyboardAvoidingView` and `KeyboardAwareScrollView`.
The aware scroll view uses regular scrolling and preserves its children and
ref. The system text-entry dialog leaves the application's viewport unchanged.
Phone keyboard animations, hooks and native controller commands are unavailable.

### React Native APIs in the current renderer

`LayoutAnimation.configureNext` leaves layout changes immediate and
schedules its completion callback asynchronously. `PermissionsAndroid.check`
resolves `false` and `request` resolves `"denied"`. Both APIs warn in
development. `codegenNativeComponent` looks up a registered component
before falling back to a view that draws its children.
`codegenNativeCommands` drops calls to the listed commands.

## Mobile permissions

For the preview, check the [shared package behavior](library-support.md#does-not-load-yet).
The package is separate from React Native’s `PermissionsAndroid`.

The previous renderer supplied `react-native-permissions`. Phone
permission and notification checks and requests resolve as unavailable. A request
for settings or a mobile picker resolves without opening anything and warns
once in development. The TV has no location accuracy to report, so location
accuracy checks and requests reject.

## Amplitude analytics

The [0.88.3 bridge](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/amplitudeNative.ts)
supplied device facts and network changes to `@amplitude/analytics-react-native`.
The current renderer does not include that bridge.

## Segment analytics

The [0.88.3 bridge](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/services/segmentNative.ts)
reported channel, device, network and viewport facts to
`@segment/analytics-react-native`. It gated the channel-scoped device
ID on `collectDeviceId`. The current renderer does not include that bridge.

## React Native Firebase

The preview no longer applies the [0.88.3 correction](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/build/firebase.mjs)
to `@react-native-firebase/app` 27.2.0. That build patched the web
fallback for a phone app that called `getApp()` before initializing
a default app. It provided an empty default configuration and a
Crashlytics module that recorded nothing. It did not supply a backend
for services such as authentication.

If startup fails with `No Firebase App '[DEFAULT]' has been created`,
check which SDK the Roku bundle selected and where initialization
runs. Keep mobile-only imports out of the Roku entry. Verify that
the installed implementation actually delivers events before relying
on its reports.

## Library files that mix `export` and `module.exports`

A library file with ES module `export` statements and `module.exports = ...`
(`react-native-quick-crypto`'s `src/index.ts`) works under Metro, where Babel
makes it CommonJS, and threw `module is not defined` under esbuild. The esbuild
frontend gives such a file under `node_modules` its own `module` and `exports`
(`build/mixedModules.mjs`); its `export` statements stay what importers read.

## Network state through NetInfo

The preview host reported a missing `RNCNetInfo` module. See the
[version and fallback](library-support.md#does-not-load-yet) before
using the earlier adapter behavior below.

The previous renderer supplied `@react-native-community/netinfo`. The
device-facts task enables Roku's link-status and internet-status events and
publishes three facts after it answers the startup request, so the check never
delays the first screen: whether there is a link, `GetConnectionType()`
(`WiFiConnection` or `WiredConnection`) and `GetInternetStatus()`. No address,
network name or signal strength leaves the device task.

| NetInfo                                                                    | On Roku                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fetch`, `refresh`, `addEventListener`, `useNetInfo`, `useNetInfoInstance` | Work. The device reports just after startup: `fetch`, `refresh` and a listener's first call wait for that report (at most 5 seconds, then `unknown` with `isConnected: null`), as on Android and iOS. The hooks start at `unknown` and re-render when the report arrives. A listener added at module scope receives the device's state when the app mounts, then each change. |
| `type`                                                                     | `wifi`, `ethernet`, `other` (a link of another kind) or `none`.                                                                                                                                                                                                                                                                                                               |
| `isInternetReachable`                                                      | Roku's internet check; `false` without a link; `null` on firmware that does not report one.                                                                                                                                                                                                                                                                                   |
| `details`                                                                  | `isConnectionExpensive: false`; `ssid`, `bssid`, `strength`, `ipAddress`, `subnet` and the link speeds are `null`.                                                                                                                                                                                                                                                            |
| `configure`, `fetch(interface)`                                            | Accepted. Roku's own check replaces the reachability URL and timeouts.                                                                                                                                                                                                                                                                                                        |

On a Roku Ultra on Ethernet, `useNetInfo` and a module-scope listener both
reported `ethernet`, connected, internet reachable; the network check took
under 1 ms. Changes (unplugging the cable) were checked with host tests only.

## Video through expo-video

The preview host failed during startup. See the [package list](library-support.md#does-not-load-yet)
and [video migration steps](upgrading.md#moving-video-integrations-from-the-preview).

The retired adapter mapped `expo-video` to a video component and `expo` to a small
module with `useEvent`, `useEventListener`, `registerRootComponent` (key
`main`), `isRunningInExpoGo` and a JavaScript `EventEmitter`;
`requireNativeModule` throws `C03_NATIVE_MODULE`, because Expo's native modules
do not exist on Roku.

`useVideoPlayer(source, setup)` and `createVideoPlayer` make a `VideoPlayer`
that holds the source and what the app asked for; a `VideoView` showing it plays
the source on the Video node and reports the device's observations back:

- `play`, `pause`, `replay`, `seekBy`, `currentTime` (read and set), `muted`,
  `loop`, `volume` (0 mutes), `replace` and `replaceAsync`, `release`.
  Replacing a source starts a new session even for the same address.
  The previous session's events and queued seek stay with that session.
  Releasing a player removes the video from a mounted view. To play again,
  create a new player.
- `status` (`idle`, `loading`, `readyToPlay`, `error`), `playing`, `duration`,
  and the events `statusChange`, `playingChange`, `timeUpdate` (every
  `timeUpdateEventInterval` seconds), `sourceLoad`, `sourceChange`,
  `mutedChange`, `volumeChange` and `playToEnd`.
- The format comes from `contentType` (`hls`, `dash`, `smoothStreaming`,
  `progressive`) or the address. DRM, `require` sources and addresses Roku cannot
  play set `status` to `error` instead of stopping the screen.
- `nativeControls` defaults to true in expo-video, but this adapter draws none
  and warns once in development: pass `nativeControls={false}` and build the
  controls. `contentFit` other than `contain` warns; fullscreen resolves
  without doing anything and picture in picture rejects.

On a Roku Ultra a screen with `useVideoPlayer` (setup calling `play()`),
`useEvent` for status, playing and time, and a Pause/Play Pressable reported
`readyToPlay`, playing, time updates and a 60-second duration, paused and
resumed.

## Video content fields

`SceneVideoSource` from `react-native-roku/primitives` accepts sidecar files
in `subtitleTracks`. Each entry needs a three-letter ISO 639-2/B `Language`,
a nonempty `Description` and a `TrackName` containing a packaged or HTTP(S)
file address. For example, set
`[{ Language: "eng", Description: "English", TrackName: "pkg:/captions.srt" }]`.
Available tracks, current selection and visible captions are separate. Roku's
caption settings still apply.

`minBandwidth` and `maxBandwidth` are positive integer limits in kbps, with
the minimum below the maximum if both are present. Omit either for no bound.
These are [content metadata](https://developer.roku.com/dev/docs/content-metadata)
for adaptive sources. A field write cannot confirm the selected variant.
Changing these source fields replaces the mounted content.

## Native video protection

`SceneVideoSource.drmParams` accepts a `keySystem` of `widevine` or
`playready` and an HTTP(S) `licenseServerURL`. Prefer HTTPS. Roku handles
the license request. These options do not configure custom license headers
or return a challenge to JavaScript. Keep credentials out of logs. Media
headers are separate. Removing the field on replacement starts clear content
without retaining the prior configuration.

For Widevine, set `"widevine": true` in `roku.config.json` and rebuild the
channel. This adds `requires_widevine_drm=1` and `requires_widevine_version=1.0`
to both SDK and CLI manifests. The default is off. Roku deprecates PlayReady
and restricts it to UK Streaming Store apps. A successful field write cannot
establish entitlement, decryption or playback. Review Roku's
[content metadata](https://developer.roku.com/dev/docs/content-metadata),
[manifest requirements](https://developer.roku.com/dev/docs/playing-videos)
and [content protection rules](https://developer.roku.com/dev/docs/content-protection).

## Observing a video view

Use the binding level 1 entry `react-native-roku/primitives`. A
`SceneVideoObserver` can wrap a direct `SceneGraphVideo` or a component that
renders one internally. The observer adds no layout node. Use one scope per
video. A nested scope owns its own view. If two views share the same scope,
events and range reads are suppressed while the choice is ambiguous.

```tsx
import { SceneVideoObserver } from "react-native-roku/primitives";

<SceneVideoObserver
  ref={observer}
  onObservation={({ kind, snapshot }) => {
    if (kind === "frame") showFirstFrame(snapshot.renderedPosition);
  }}
  onLoad={({ snapshot, startPosition }) => recordStart(snapshot.state, startPosition)}
  onBufferingProgress={showPercentage}
>
  <Movie />
</SceneVideoObserver>;
```

The `SceneVideoObserverRef` exposes `hasActiveSource()` and
`getDownloadedTimeRanges()`. The former checks for a mounted source,
including a paused one. Calling Stop detaches it immediately. Resuming
reattaches it. Switching sources clears the old ranges and starts a new
sequence. A range is a pair of seconds. An absent list means unknown.

For each `VideoObservation`, the scope’s `onObservation` runs synchronously
before the view’s `onObservation` on the same turn, so the view can rely on
the recorded frame when it acknowledges a seek. After that callback, `onLoad` reports the first playing or paused
state or the first frame, whichever arrives first. Its optional
`startPosition` is the requested time in seconds. Duration can arrive later.
Keep a loading view until `frame`. A `progress` sample alone cannot establish
presentation. `snapshot.renderedPosition` tracks the last observed VOD sample.
Use `seek` for confirmation. Live UTC timestamps do not confirm VOD seeks.

A direct view also accepts `onBufferingStatus`. It reports valid percentage
and boolean `prebufferDone` fields as available, plus a finite nonnegative
`actualStart` in seconds when prebuffering is complete. Prebuffer completion
alone does not indicate presentation. See [Video](https://developer.roku.com/dev/docs/video).

For native view bindings, use `resolveVideoFormat(uri, type?, fallback?)` and
`videoSourceError(source)` before mounting. `videoTracks("audio" | "subtitle", value)`
reads IDs and display metadata from the available track lists. Map IDs to
the library's own selection model. `videoReady(event)` and
`videoEndedBeforePlayback(snapshot)` classify observations. If a consumer
needs a single terminal error, create one `createVideoFailureReporter(report)`
per source, pass each event to `observe(event)` and call `retire()` on removal.
It collects details for one turn. Use the raw stream for later updates.

Allocate one `createVideoStateTracker()` per source when deriving playback events.
Call it with each state, including `"error"` on native failure. The result gives
`playing`, `buffering`, their `playingChanged` and `bufferingChanged` flags, and
`finished` for the first finish since play. It leaves the raw stream intact.
`dispatchMediaEvent(listener, onFailure, ...args)` calls one listener in the
current turn and directs thrown errors and rejected promises to the binding's
diagnostic callback. The binding controls subscriber order, retirement and payloads.

## Video error observations

`SceneGraphVideo` observes native `errorCode` and structured `errorInfo` as well
as playback state. Its snapshot retains bounded integer codes and the documented
`http`, `drm`, `mediaerror` and `mediaplayer` categories. Raw native messages,
debug strings and module/source names are excluded. A repeated error state does
not emit another failure; fields arriving later publish `error-details` instead
of another recovery edge. Source replacement and retirement fence all callbacks.
Host ordering fixtures do not establish firmware decoding or recovery behavior.
See the [native Video fields](https://developer.roku.com/dev/docs/video) and
[SDK Video events](https://developer.roku.com/dev/docs/rsg-sdk-video).

## Video seek, pause and buffering

Seek completion requires a rendered video sample near the requested time.
The Video node uses accurate seek mode. An MP4 reporting native
`videoFormat: hevc` switches the declared `seekMode` field to Roku's
sync-frame mode before later seeks. When that seek starts from a paused
state, the runtime reapplies Pause at the matching rendered frame or after a
2.5-second native playback window. Play, Stop, a replacement seek and node
retirement clear the old pause deadline. The consumer still owns recovery if
the native destination frame never arrives.

`onBufferingProgress` reports whole `bufferingStatus` percentages while the
Video is buffering. For HLS, `getDownloadedTimeRanges()` returns up to 64
merged source-time ranges from successful muxed `downloadedSegment` events.
Gaps and other renditions stay unknown, and the ranges reset when the player
stops, finishes, fails or the node retires.

## Sound clips through react-native-sound

The previous renderer supplied `react-native-sound`. One Sound owns
one Roku audio resource. It reports readiness and completion from the decoder.
It plays packaged PCM WAV, packaged audio and supported HTTP audio. Use a
packaged path or HTTP URL. Play, pause, stop, loops, release, mute and stream
seeking map to the available Roku controls. WAV effects restart at zero and
provide no playback clock. System volume, channel count, stereo panning,
variable speed and pitch are unavailable. Device playback is pending.

## Audio resource

For a packaged PCM WAV, `format: "wav"` uses a separate SoundEffect
node. Use a `pkg:/` URI without headers. A ready load status can arrive
before playback. Pause stops the effect and the next play restarts it.
Only zero is a valid seek target. `getCurrentPosition()` rejects because
SoundEffect supplies no playback clock. The streaming rules below apply
to the Audio node.

`SceneGraphAudio` from `/media` mounts a nonvisual Audio node, with an explicit
MP3, MP4, FLAC, HLS or AAC-ADTS stream format and optional request headers.
Position, duration, state and decoder format come only from field observations.
The SDK Tree reports Audio and Video position and duration observations in
milliseconds; the SDK scene adapter converts them to elapsed seconds. Seek
commands already use seconds.
Pause disables autoplay after seek. Audio and Video coalesce imperative
transport commands with the React update for the same intent, so an accepted
Resume is not sent again when the `paused` prop catches up. Resume keeps the
existing decoder. When Audio reports playing with a stationary clock for three
seconds after Resume, the adapter tries one seek to the paused position. Clock
movement, an explicit seek, Pause, Stop and retirement cancel that check. The
SDK host registers a native Audio component (`RNRAudio`). A seek while Audio
is paused goes to that component, which keeps the output muted and holds the
seek until Pause takes effect, so the decoder neither starts nor stalls.
Source replacement and ancestor removal
request Stop before retiring listeners/nodes. The consumer owns queues,
admission, source-time mapping and progress persistence. There is no native
playlist policy or fabricated decoder acknowledgement.

The resource exposes mute, without fractional volume or playback-rate setters.
These controls require additional consumer/output mechanics before claiming
feature parity. Host contracts and packed SDK compilation do not qualify audible
output, seek accuracy or firmware cleanup. See Roku's
[Audio interface](https://developer.roku.com/dev/docs/rsg-sdk-audio) and
[audio stream formats](https://developer.roku.com/dev/docs/roaudioplayer).

## Wrapped styled text

Without outer letter spacing or shadows, nested `Text` with wrapping uses
whole-run font widths to break attributed text
into lines, preserving fonts, colors, explicit blank lines, authored line
heights and tail ellipsis. Its native group usually retains one
`MultiStyleLabel` per line. A line with several runs including a packaged
`monospace` face can use separate labels to preserve spaces between runs.
Line nodes are reused across edits and retired when a paragraph shrinks or its
ancestor unmounts. Exact packaged fonts must finish preparation before commit.
In this case, `numberOfLines={1}` uses a single native mixed label.

With a raster provider, nonzero `letterSpacing`, a `textShadowColor` or
a `textShadowRadius` on the outer mixed `Text` requests a bitmap first,
even with `numberOfLines={1}`. The [mixed bitmap renderer](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/graphics/inlineRaster.ts)
requires 1–64 runs that fit one line, share bitmap geometry and have no
visible shadow. Overflow rejects the request with `C04_INLINE_WRAP`.
If a current request still fails after a retry, the renderer can fall
back to a plain label (`C04_TEXT_RASTER`), losing the nested styles.

`FontResources` and both project builders select explicit physical font files
from `fonts.families` before measurement, native Labels or raster work. Each
font/raster owner captures its asset map at construction. Caller edits or
deletions keep existing readiness, metadata and newly sized font resources on
that captured map; reconfiguration requires a new owner. Host URI checks and
installed Node/Hermes raster-request checks establish this identity boundary. A logical
family declares `normal`/`italic` maps for static weights 100–900 in steps of 100;
RN `normal` and `bold` select 400 and 700. A declaration that points to an
unknown asset fails with `C04_FONT_FACE_CONFIG`. When rendering a logical
family, the selector prefers the requested slant and uses an available slant
if needed. It then [matches a declared weight](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/layout/fontFaces.mjs).
For example, with normal 400 and 700 but only italic 400, a request for
italic 700 selects italic 400. Named physical families remain usable by controls that
already select a concrete face and normalize their weight to 400. No synthetic
bold/italic or variable-font axis selection is implied. Applying italic to a
declared physical normal face selects the group's corresponding real italic
file at that physical weight. Conflicting mappings fail explicitly.

The wrapped paragraph budget is 64 runs, 32,768 code points and 512 laid-out
lines. Nested and plain `Text` share a line breaker, but nested text measures
each run separately. A new style can change the measured width and move a
line break. Wrapped mixed text can lose letter spacing and shadows
(`C04_INLINE_RASTER`). Native shaping, baseline alignment,
accessibility and physical font fidelity remain device-pending. Host contracts
and independent packed-consumer checks establish layout fields and cleanup.

Tabular digits use an explicit static font asset, shared by measurement, Labels,
mixed text and raster requests. Configure `fonts.variants: ["tabular-nums"]` in
the public project builder. `prepareRokuFontAssets` from `build/project` provides
the same preparation for custom build integrations; `fontVariantFamily` from
`fonts` owns the logical face key. When `Text` requests tabular digits
without a packaged variant, `FontResources` uses the underlying face and
reports `C04_FONT_VARIANT_ASSET` in development. An unsupported runtime
variant uses the same fallback with `C04_FONT_VARIANT`.

The build profile admits standalone static TrueType fonts with an unconditional
single-glyph OpenType `tnum` feature. It retains outlines, advances, Unicode
coverage and license records, changes family identifiers, and recalculates
checksums. Contextual or language-specific features and variable fonts
fall outside that build profile. In `fonts.variants` the builder accepts
only `"tabular-nums"` entries.
Browser font output and SDK compilation do not qualify native typography.

## Text wrapping and truncation

Lines break after breakable spaces (which hang past the line end), after a
hyphen-minus or U+2010 inside a word (not before a digit or after a
word-initial hyphen) and between ideographs or kana. No-break space, figure
space, narrow no-break space, word joiner and U+FEFF never allow a break. Line
breaks and truncation never split a grapheme cluster: combining marks, ZWJ
emoji, skin tones, variation selectors, flags, tag sequences, CR LF and common
Indic conjuncts stay whole. This is a compact subset of Unicode UAX #14 and
UAX #29, not a full implementation: Hangul jamo sequences, prepended marks,
Thai-style dictionary breaks and most punctuation rules are not modeled.

A word wider than the line breaks between graphemes. A grapheme wider than the
line still takes a line of its own and overflows; the measured width stays
within the constraint. A zero-width constraint shows no text. With
`numberOfLines`, the last visible line holds the rest of its paragraph, cut at
a grapheme boundary before `…`; text after a newline also counts as cut
content. Spaces before the ellipsis are dropped.

For plain text, `ellipsizeMode` accepts `tail` (default), `head`, `middle` and `clip`. `head`
and `middle` apply to single-line text (`numberOfLines={1}`), where newlines
read as spaces; with more lines they fall back to `tail`, like React Native on
Android. `clip` cuts the last visible line at the last grapheme that fits,
without an ellipsis. Changing only the mode remounts the plain native label.

For nested styles on the [native label path](#wrapped-styled-text),
the single-line `MultiStyleLabel` gets the
complete styled text, wrapping disabled and `…` as its ellipsis. Roku
controls the cut. For wrapped styles, the paragraph layout adds `…` at the
tail when the line limit hides content. Neither path selects a different
cut for `head`, `middle` or `clip`. Keep a filename or channel identifier
in a single plain string if both ends must remain visible with `middle`.

Text rasters sample whole-pixel shadows directly and use bilinear sampling
for fractional offsets. The PNG writer keeps every scanline byte, encodes long
transparent runs with fixed-Huffman DEFLATE matches and stores the rest.

## Text preparation failure

A failed raster preparation releases its own successful sibling leases
immediately, including siblings that complete later. A synchronous layout walk
failure also retires pending acquisitions. Already committed rasters stay owned
until successful replacement or unmount; an obsolete preparation cannot release
a newer cohort. Started font/raster promises remain observed when a later
synchronous failure prevents the normal join, preserving the original error.

The independent consumer exercises the actual cache within an 80,000-byte
two-entry budget, failed preparation, eviction and recovery. This qualifies
resource ownership with synthetic mask/write ports, not device raster output.
The existing root error contract remains: a latched native failure is surfaced
by the next synchronous flush while a new async preparation may already be
queued; callers must handle that error and await the replacement commit.

Native-root retirement preserves the earliest render/cleanup error while
attempting every service binding, text provider, remaining raster lease and
raster-provider cleanup. One failure cannot skip later owners. A later
`unmount()` retries failed provider/resource actions without replaying successful
cleanup or reviving React/native host authority. Reentrant disposal does not
start a second retirement. `TextRasterCache` closes admission and clears its
budget immediately, while retaining a failed transport-disposal callback for
retry. The independent installed consumer uses the actual bounded cache to
check font, raster-transport and previously latched render failures separately.
These are host error/ownership contracts, not observed device cleanup.

The raster cache reserves a keyed entry and its bytes before invoking draw or
eviction callbacks. Reentrant callers of the same key share that pending result;
a distinct key still requires its own budget. Eviction submission retains its
delete-before-draw order. A callback that retires the cache cannot submit a new
bitmap write, restore an entry or subtract an already cleared reservation.
Throwing draw callbacks retain their original error. Source failure cases and
an independent installed public-cache consumer cover these synchronous callback
boundaries with synthetic file ports; native file completion remains pending.

The SDK host retains its existing single shutdown transaction and reports the
first publication, application-disposal or provider-cleanup failure after all
cleanup steps have been attempted. The raster transport separately tracks its
dispose-request submission and owned reply-observer detachment. Both are
attempted after pending work is rejected; a later call retries only a failed
step. Reentrancy and late replies keep admission closed. Pinned SDK call-boundary
tests and packed SDK compilation cover these mechanics. Native task execution
and physical cleanup remain device-pending.

Owned text-entry and device-facts reply/event handlers submit their previous
callback as the pinned SDK's unregister cue. Device-facts fan-out stops when an
earlier callback disposes the bridge, and repeating an old subscription's
removal cannot delete a replacement subscription. A failed raster request
submission clears its timer and current identity before its queued successor
runs. Source tests retain those failures; the installed public device-facts and
raster bridges separately execute with the actual SDK property function under
Node and explicitly selected Hermes, using synthetic Tree API/timer ports.
Text-entry's unregister call has source and SDK-build coverage. Native event
ordering and physical observer removal remain device-pending.

`FontResources` retains failed identities within its existing resource budget;
failures do not enable automatic retries or reclaim that identity's budget slot.
Native initialization failures preserve the original rejection instead of a
resolved placeholder. Retained nonvisual refs have an acknowledged parent
before field writes, and an unacknowledged insertion is explicitly reattached
before release. A failed removal keeps disposal authority; reentrant cleanup
cannot remove the same ref twice. Disposal attempts all fonts, cancels pending
readiness, reports the first failure, and can retry remaining cleanup while
preparation stays retired. Queued readiness does not start after immediate
disposal, and reentrant metric acquisition cannot publish a retired font as
ready. Fault-injected host ports and SDK compilation establish these error-path
contracts; they do not observe firmware font/transport failure behavior.

## Keyed collections

`FlatList` retains a bounded keyed window. `maxToRenderPerBatch` (default 10)
limits newly added offscreen rows; `updateCellsBatchingPeriod` (default 50 ms)
sets the delay between batches. Visible rows have priority and can exceed this
offscreen budget. Deferred work waits for explicit InteractionManager leases and
is cancelled on data/window/configuration replacement, StrictMode replay and
unmount. Existing keyed native rows and held presses survive window expansion.
These are JavaScript-host contracts, not native-thread or device timing claims.

Mounted cells are memoized: a scroll commit renders only newly mounted rows,
while a changed item, index, `renderItem`, `extraData` or separator renders the
cell again. New data rebuilds every key and frame. When only a callback identity
or `extraData` changes, as with inline `keyExtractor` or `getItemLayout`
functions, the cached keys and frames are compared over the mounted rows, their
neighbours and both list ends, and rebuilt only if they differ there. Repeated
keys log a `C05_LIST_KEY` warning instead of failing, as React Native only
warns; later rows with a repeated key render under a generated unique key.

`ListHeaderComponentStyle` and `ListFooterComponentStyle` apply to internal View
wrappers, separately from each boundary component's own style. Wrapper padding
and measured extent participate in the supported axis's index/end geometry;
the committed origin following a header includes its outer margins too.
Replacing or removing a boundary retires its previous extent. Existing layout
and collection limitations still apply. The independent consumer covers vertical
one/two/three-column and horizontal lists, while the SDK/Canvas horizontal
fixture checks wrapper padding and actual background pixels.

`initialScrollIndex` applies once per mounted list and requires `getItemLayout`
for a nonzero index (without it, or past the data, the list starts at the top
with one `C05_LIST_INITIAL_LAYOUT` warning). It waits for viewport/header measurement and includes the
leading content inset. When an initially empty list receives data, it waits for
the new committed content extent before submitting that request. Removal or
arrival of a header uses current geometry. Explicit scroll commands supersede a pending initial
request. `maintainVisibleContentPosition.minIndexForVisible` selects an actually
visible eligible key, preserving its position through insertion and keyed
reordering. Window selection applies the anchor before reconciliation so the
retained visible owner survives a distant reorder; this host guarantee does not
qualify upstream native reorder behavior. It does not
anchor a row below the viewport or below that minimum index.

`numColumns` groups equal-height items into vertical rows, with
`columnWrapperStyle` composed after the default row direction. Incomplete final
rows retain only their actual items. The
[FlatList guide](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/FlatList.md)
walks through a four-column restore. `renderItem` and `keyExtractor`
receive original item indices, while `getItemLayout` receives the original data
and a **row index**. `initialScrollIndex`, `scrollToIndex`, failed-index reports,
initial/batch limits and separators likewise address rows. Declared offsets must
include row separators and authored spacing. These index spaces are distinct.
`getItemLayout.length` controls index alignment; separator spacing belongs in
successive offsets and does not replace that declared length. Repeated explicit
index/offset commands retain the current committed content clamp even when the
scroll owner emits no changed-offset event. Anchor restoration instead retains
its arriving keyed window until a grown native content extent can accept it.

Row keys concatenate the item keys with `:`; child slots retain local column
identity. Moving an unchanged complete row retains it, while changing a row's
membership can remount its items, including an item that moves to another row.
The default item key uses `key`, then `id`, then its index. Visible and retained
windows contain complete rows, and queued offscreen row batches retire on
replacement/unmount. The independent consumer records bounded work for 30,001
items; a seven-item SDK/Canvas fixture separately checks compilation, viewport
geometry, visible pixels and retirement. Neither proves native scrolling/focus.

Changing the `numColumns` prop requires changing the list's React key to remount
it, matching the pinned upstream invariant. Horizontal grids and
`columnWrapperStyle` on a single-column list fail explicitly.

`horizontal` supports a single windowed lane. Item measurements, declared
lengths/offsets, initial/index/end commands, view-position alignment and viewport
changes use widths and x offsets. Header/footer/empty boundaries, leading and
trailing padding, separators, extraData, queued batching and retirement share
the collection owner. Unknown index geometry reports through
`onScrollToIndexFailed`; `scrollToEnd` can measure the destination tail.
`showsHorizontalScrollIndicator` controls the active-axis indicator. Switching
axes requires a new React key in this subset. Independent packed consumers
exercise declared and measured variable widths with 30,001 items, plus a bounded
SDK/Canvas fixture with actual visible pixels. Touch-drag events remain pending.
`removeClippedSubviews` preserves native groups
inside the retained React window. Device scrolling, memory and frame pacing
remain pending. See the upstream
[batch configuration](https://reactnative.dev/docs/optimizing-flatlist-configuration)
for the responsiveness/fill-rate tradeoff.

Use `onEndReached({ distanceFromEnd })` to request the next page. It runs when
the distance from the visible end to the content end is within the threshold
(`onEndReachedThreshold` in viewport lengths, default 2). Check for a call
on first layout, after a scroll (including one that moves focus into view)
or when the content size changes. While within the threshold it runs once
per content length. Moving outside and back in permits a fresh call even
at the same length. Content shorter than
the viewport reports a distance of 0. `onStartReached({ distanceFromStart })` and
`onStartReachedThreshold` behave the same way at the start. Both work for
horizontal lists, and with `numColumns` the distance is measured along the rows.
For a nonempty list the row at that edge must have a declared or measured
length. Content with zero length never reports. If the callback throws or
returns a rejected promise, the list warns once in development and still
counts the notification as delivered. Handle retries in the app.

`onViewableItemsChanged` and one `viewabilityConfig` form a bounded JavaScript
profile. Known row metrics in the retained range determine viewability after
commit: fully visible rows qualify regardless of the threshold, while partial
rows use exactly one item-visible or viewport-coverage percentage (0–100).
Integer pixel rounding matches the pinned `ViewabilityHelper`. Declared lengths
exclude separator stride; measured cells include their measured separator.
Header and leading padding are included. Multi-column callbacks expand each
qualifying row into original item/index/key tokens, including an incomplete tail.
This is list-viewport geometry; covered, clipped or background windows do not
become native visibility observations.

The default threshold is zero viewport coverage. An authored config must specify
exactly one threshold. `minimumViewTime` accepts a finite nonnegative delay up to
2,147,483,647 ms. Following the pinned helper, each changed index set schedules a
timer that filters its captured indices against the current set when it fires.
Leaving and reentering before an earlier timer fires can qualify at that earlier
time; this does not promise uninterrupted dwell time. Unchanged sets do not
schedule more work. Data/extraData replacement cancels pending old-generation
timers, a stricter owner boundary than the pinned helper's captured old props;
published keys remain the comparison identity. Empty data does not itself emit
removal tokens, matching the pinned helper. A known first-cell metric is required,
so replacing all keys away from the origin without declared geometry can defer
callbacks until that metric is observed.

`waitForInteraction` is released by the list ref's `recordInteraction()`. A
programmatic scroll does not fabricate a native drag or record interaction.
Native drag delivery remains pending. Callback function replacement uses the
current committed function, including pending timer delivery. Same-value configs
are allowed; changing config values or callback nullability requires a new list
React key.

For TypeScript with `FlatList` or `VirtualizedList`, pass `viewabilityConfig`
and `onViewableItemsChanged` separately. Only `SectionList` declares
`viewabilityConfigCallbackPairs` among these three lists. At runtime, if
pairs reach the list, only the first pair is used. Its config and callback
each fall back to the corresponding list prop when missing. Extra pairs
trigger `C05_LIST_VIEWABILITY_PAIRS` (a warning by default).

Retirement cancels
pending callbacks and revokes saved interaction handles. Independent consumers
cover 30,001 items with bounded retained work; the SDK/Canvas column fixture
separately checks original-item token delivery. This profile does not certify
the complete upstream viewability API or device timing.

## Image preparation

### Preview and Node testing ownership

`/preview` exports `createCanvasFontRegistry` and `observePreviewText` alongside
the Canvas scene and text adapters. Font registries receive registration and
unregistration factories; no native Canvas dependency is required. Each host
creates an owner, awaits `ready(uri, family, signal?)` before measurement, and
calls `dispose()` on retirement. Exact URI/family registrations are shared.
The default 32-entry budget includes pending and failed-release resources;
`retireUnused()` retires idle registrations, attempts independent releases and
keeps failures for an explicit retry. Active fonts are never evicted. Failed
preparation does not publish a registration; a late completion after retirement
releases its token. Factories must return independently releasable tokens.

`observePreviewText(raster)` wraps the public raster provider and exposes a
`snapshot(sceneRoot)` of attached, enabled label/raster text. Released, detached,
hidden and retired raster history cannot satisfy a later assertion. This does
not prove clipping, rendered pixels or native presentation. The wrapper owns
source disposal; the consumer still owns the scene and its asset policy.

`/testing/node` is an explicitly Node/testing entry. `canvasImageSource(image)`
adapts an injected native decoder's `src` clearing to the Canvas preview's
`removeAttribute("src")` contract. `createNodeTextHttp({createPortableFetch})`
adapts Node fetch to the public text-transport contract and exposes bounded
idle/listener diagnostics. Compile/load `createPortableFetch` from the installed
`/web` entry; Node cannot directly strip package TypeScript in node_modules.
An injected custom fetch port defaults to follow-only; strict support requires
an explicit verified `redirectModes: ["follow", "error"]`. The portable layer
rejects undeclared strict policy before sending a request. Native Node fetch
supports that policy; post-response URL inspection alone is insufficient.
Credentials are omitted, binary responses are cancelled/rejected, and abort
forwarders retire after completion or failure. These helpers do not select
application origins, fixture routes, credentials or assertions.

The independent packed consumer exercises these APIs with its own resources and
real loopback GET/POST/status/header/body/abort/redirect/binary controls. The
runtime graph check covers the root, application, preview and SDK host entries
and rejects Node testing IO. Node sockets, Canvas observations
and SDK compilation do not qualify firmware HTTP, fonts, decoding or storage.

Image load state belongs to the resolved source plus `recyclingKey` tuple.
Changing either remounts the Poster and resets partial readiness, dimensions and
terminal status. A completed or failed generation cannot restart from late
observations. Null/empty recycling keys share the default identity. This follows
the [Expo recycling intent](https://docs.expo.dev/versions/latest/sdk/image/#recyclingkey)
within the existing Poster subset, rather than claiming the entire Image API.

Success requires observed readiness and positive decoded dimensions. Public
callback chains stop if a callback retires or replaces the image owner.
`onDisplay` here describes a loaded renderable Poster raster; it does not
acknowledge a physical device frame. Host fields and independent packed-consumer
callbacks are distinct from actual browser decode/failure/recovery and visible
Canvas pixels. Native event ordering and display remain device-pending.

Canvas Poster/mask replacement, source clearing, ancestor removal and disposal
detach decoder handlers and remove their source attributes. Already queued
callbacks cannot publish a retired bitmap. This is browser resource ownership,
not device decoder or HTTP-cache certification. Image cache methods
continue to return false without an admitted native capability.

### Image API

`Image` accepts the React Native shapes. `onLoad` receives
`{ nativeEvent: { source: { uri, width, height } } }` (the width and height the
Poster reports for the decoded bitmap) and `onError` receives
`{ nativeEvent: { error } }`; `event.source` and `event.error` remain for
existing callers. Sources may be a `{ uri }` object, a list (the entry whose
size is nearest the view, or the first when the view has no size), a string or
the `{ uri, width, height }` object a `require` of a packaged image becomes. A
bare numeric asset ID draws nothing (`C08_IMAGE_ASSET` warning, as React Native
draws nothing for an unknown asset), and a source with `headers` loads without
them (`C08_IMAGE_HEADERS` warning), because the Poster cannot send headers.

`Image.getSize`, `getSizeWithHeaders` and `prefetch` load the image through a
Poster that is attached with zero opacity and removed afterwards, and wait for
the Poster to report that the bitmap is ready and its size. On the same
root, concurrent size queries for a resolved URI share one load. Concurrent
prefetches of that URI share a separate load with bounded decode dimensions.
The [image probe](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/react-native/imageProbe.ts)
belongs to the most recently mounted native root. Without a root, or if
the root unmounts, or after 30 seconds, `getSize` rejects (`C08_IMAGE_NO_ROOT`,
`C08_IMAGE_RETIRED`, `C08_IMAGE_TIMEOUT`) and `prefetch` resolves `false`, as it
does when any image fails to load. Whether the device keeps the bitmap after
the Poster is removed is not verified, so `queryCache` always resolves `{}` and
`clearMemoryCache`/`clearDiskCache` resolve `false`. `resolveAssetSource`
returns `{ uri, width, height, scale }` (0 and 1 when the source does not say).

The loading bitmap comes from `placeholder`, then `defaultSource`, then
`loadingIndicatorSource`, using the first non-null value.
`tintColor` (prop or style) sets `blendColor`, which multiplies
the image color, so it matches a tint only for white or transparent artwork.
`src`, `width`, `height` and `alt` work. `blurRadius`, `fadeDuration`,
`progressiveRenderingEnabled`, `crossOrigin`, `referrerPolicy`, `srcSet`,
`resizeMultiplier` and `onProgress` are accepted and have no effect (the Poster has
no blur, fade, CORS or progress report).

`resizeMode` controls how the image fits the frame. `repeat` and `center`
request no scaling, with no tiling. When the texture bounds are smaller
than the viewport, even these modes use `limitSize`. `resizeMethod="resize"`
requests decode bounds from the laid-out frame for scaled images unless
`allowDownscaling={false}`. A smaller texture budget can independently
require bounds. The direct renderer with a UI resolution also bounds
`cover`, `contain` and `stretch` in physical pixels. A bounded Poster
with zero width or height gets no image URI until the frame has room.
Actual device decoding remains unverified.

## Clipboard text

The preview pair has no replacement for the previous adapter.
The [source review](library-support.md#does-not-load-yet) found
a requirement for `RNCClipboard`. A host run is pending.

The previous renderer supplied `@react-native-clipboard/clipboard`.
Text and text arrays are shared by the channel's React roots while the
JavaScript runtime is active. The hook and removable listeners get updates
when the text changes. Image clipboard methods return the empty answer with
one development warning. The operating system and other channels have their
own state.

## Text entry

The pinned NativeWind focus-style bridge keeps TextInput's focus/blur handlers
without inventing an `onPress` for its internal text display. Authored press
props remain explicit and retain their existing support boundary. Roku Metro
and esbuild use the same source-guarded correction; other platforms keep their
configured transformer unchanged. Independent Metro production/development
Node/Hermes execution and SDK compilation exercise the mounted styled field.
This does not qualify native focus styling or a new TextInput press API.

An editable `TextInput` is a remote focus target, as on react-native-tvos:
Select on it opens the keyboard, and `autoFocus` gives it focus when it mounts
(without opening the keyboard). Set `readOnly` to keep it out of remote
focus. With `readOnly` omitted, `editable={false}` has the same effect.
Explicit `readOnly={false}` wins over `editable={false}`. Setting
`inputMode="none"` or `showSoftInputOnFocus={false}` blocks opening
the dialog but can leave the remote target in place. Its
default accessibility role is `text`. `onChange` receives
`{ nativeEvent: { text, eventCount, target } }` with every `onChangeText`.
The field display applies `textAlign` to the value and the placeholder.
`start` and `end` follow an explicit `style.writingDirection` or `style.direction`
on the input and default to left-to-right.

`TextInput.focus()` uses the mounted host's optional `textEntry` port, or
`DeviceServices.textEntry` when a separate port is not supplied. The SDK host opens Roku's
[StandardKeyboardDialog](https://developer.roku.com/dev/docs/standard-keyboard-dialog).
One dialog is admitted at a time. SDK and Canvas ports publish observed edits to
`onChangeText` while the dialog remains open. Controlled formatting or rejection
updates the same editor; an unchanged controlled echo preserves its draft and
revision. Programmatic updates do not manufacture input events. OK submits the
accepted text through `onSubmitEditing`, without repeating an already observed
change. Cancel/Back ends editing without submission. Changes already published
to React are retained. For the current session, `onEndEditing` can receive
that draft on Cancel, followed by `onBlur`. Only `onSubmitEditing` signals
acceptance. Legacy custom ports without `subscribeText` provide only
accepted-value delivery. Blur, unmount, backgrounding and host retirement
cancel the request; stale replies cannot edit a replacement field. The bridge
limits title/text size, masks secure entry, bounds editing to ten minutes and
clears text-bearing bridge fields after delivery. Ports can also publish actual
selection through `TextEntrySession.subscribeSelection` and ordinary
`onSelectionChange`. The SDK observes the internal VoiceTextEditBox caret and
sends its actual text prefix; JS converts that prefix to UTF-16 offsets without
guessing native character units. Canvas observes DOM ranges, including cursor
movement that does not change text. Initial and programmatic positions are
reported only after reading the editor; missing observations never imply an
end-of-text cursor. Revision, sequence and lifetime fences cover both streams.
Native caret output is collapsed; programmatic selection, native ranges, inline
editing, IME parity and complete Keyboard event support remain outside this
subset. Ports without `subscribeSelection` cannot supply selection observations.
The mechanism uses documented [edit-box fields](https://developer.roku.com/dev/docs/texteditbox)
and [native event identity](https://developer.roku.com/dev/docs/rosgnodeevent);
firmware cursor behavior still requires physical qualification.
Changing a controlled `value` while its editor is active updates that same draft;
uncontrolled `clear()` and imperative text writes also update the editor without
submitting or reopening it. A rerender with the same controlled value does not
overwrite the current draft. Ports expose optional `TextEntrySession.setText`:
return true after admitting the update, or false if already closed. A missing or
failed update capability retires the request and fails explicitly. The SDK sends
monotonic draft revisions and refuses a submission from before the latest update,
while preserving the independent native-close observation. These update paths
have host contracts; actual native editing and race behavior remain unqualified.
`Keyboard.dismiss()` cancels the focused editor and is idle when none is active.
`Keyboard.addListener("keyboardDidHide", listener)` follows the port's actual
closure observation, after accepted text/submission/blur callbacks. Logical
cancellation alone, an unshown editor, a missing acknowledgement or host disposal
cannot manufacture this event. New editors and retired roots fence old callbacks.
`keyboardDidShow` fires when the renderer starts tracking a session that
provides a close promise. A show can occur without a matching hide.
`Keyboard.isVisible()` can become false when the field releases a session,
before the host confirms closure. See the
[search example](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Keyboard.md)
for a way to check the two paths separately.
The Will and frame events are accepted and never fire. Events carry a
zero-size `endCoordinates` because the dialog covers the app. `Keyboard.metrics()`
is `undefined`. Custom ports can provide the optional
`TextEntrySession.closed` promise: true means an observed close, false means
unconfirmed/disposed/failed admission; omit it when closure cannot be observed.

`TextEntrySession.subscribeText(listener)` returns a remover and replays the latest
observed draft to a late subscriber. SDK observations require the active request,
matching controlled revision and increasing native sequence. Canceled, replaced
and disposed sessions cannot publish edits or restore certainty through a draft
packet. Reentrant edits/control updates fence an older publication. Native
`StandardKeyboardDialog.text` observations are distinct from native closure;
neither a change nor logical cancellation fabricates `keyboardDidHide`. Host
protocol and browser input contracts remain separate from physical keyboard,
voice entry and firmware race qualification.

The SDK bridge keeps cancellation separate from closure acknowledgement. A close
without acknowledgement becomes unconfirmed after ten seconds; further editing
is refused until a matching late acknowledgement restores certainty or the host
is recreated. Native protocol v2 is private to the coordinated JS/native package.

Admitting an external text editor cancels the current JS press/long-press work
and pending background focus requests before opening its port. A reentrant
press-out/cancel callback that focuses another editor supersedes the older
attempt. Late key-up or focus-loss is not required to retire that JS work.
This cancellation does not acknowledge native dialog focus, closure or remote
delivery; those remain physical-device gates.

The default browser preview supplies `createCanvasTextEntry()` from `/preview`.
Its modal DOM editor blocks preview remote input, retains drafts locally, clears
input text on close/disposal and reports closure through the real DOM close event.
Email/numeric domains select input mechanics; shared React retains validation.
Custom Canvas hosts own and dispose this port along with their mounted root.
Physical focus restoration, masking and firmware behavior remain device-pending.

## Navigation history

Use [Expo Router's own entry and hooks](getting-started.md#expo-router) today.
The next two paragraphs describe the previous provider.

The old Expo Router adapter owns a JavaScript location history when an app builds its
own shell with `RouterStore` and `RokuRouterProvider` (file-based routes are in
[Expo Router](#expo-router) below). `dismissTo` returns
to the most recent identical normalized href, preserving that entry's identity;
when absent it replaces the current entry. Query ordering is normalized, and
query values cannot override consumer-resolved canonical path parameters.
Invalid navigation does not mutate the retained history. Array path parameters
are copied into immutable snapshots.

`useRouter()` stays bound to its nearest provider and keeps its identity while
that store remains the same. The module-level imperative router selects the most
recently registered live provider; retiring providers out of order cannot
resurrect an unmounted registration. Store disposal remains the consumer's
responsibility. Relative hrefs and the complete Expo Router API remain outside
this subset. The history and provider
contracts run through the React recording renderer; physical navigation and
focus presentation still require device evidence.

Back subscriptions retain callback deduplication, last-registered priority and
consumption before older callbacks. Delivery uses the captured registrations
that still exist: removal during a newer callback retires that registration
immediately, and a replacement or newly added registration waits for the next
event. Repeating an old removal cannot remove a later registration of the same
callback. Input disposal, inactivity or an external editor retiring the current
gesture stops the remaining Back callbacks, even if input becomes active again
before the callback returns. A mounted React route/provider reproduction flushes
the original route's actual cleanup inside a newer Back callback; the removed
callback cannot navigate the arriving route. Source and independent installed
consumer checks establish these host lifetime rules. They do not claim all
upstream mutation quirks or native remote/focus timing.

Observed focus changes retain their target registration and observation order
through held-key cancellation and departing-target blur. Reentrant disposal,
route/target replacement or a newer explicit observation retires the old
continuation before it can acknowledge a successor. Removing only the departing
target still permits the live destination to receive its own observation.
Mounted router/React fixtures
check same-ID route replacement, with the successor's fresh observation
reported separately. These are host callback lifetimes, not physical focus
arrival or native event-order guarantees.

## Expo Router

Use the [companion's build plugin](getting-started.md#expo-router) to
generate the route context and load the original Expo Router. A Stack
with hidden headers and no transition animation passed push and Back
on the Ultra and Stick. The earlier provider and store are unavailable.

### Historical behavior of the bundled router

The following route and subpath descriptions apply to the previous
implementation. Check any other behavior against your installed library.

An app with an `app` (or `src/app`) folder keeps its route files and its
layouts: `_layout` files with `Stack`, `Tabs` or `Slot`, `index`, `[id]`,
`[...rest]`, `(group)` folders, `+not-found`, `Redirect`, `Link`, `useRouter`,
`useLocalSearchParams`, `useFocusEffect` and the other hooks the registry
lists. The adapter implements these on its own navigation state. It does not run
Expo Router or React Navigation underneath, so an app still depends on neither
at run time; see the registry for each export's status and limits.

The following description covers how earlier releases found routes. Expo Router's entry gets its routes from
`require.context`, which neither the esbuild nor the Metro build provides on a
Roku. The build instead lists the files of the routes folder (`app`, then
`src/app`, or `"routes"` in `roku.config.json`) and generates the root component
(`ExpoRoot` with a context of the same shape). A route file loads when its screen
first renders. With no `src/App.tsx` and no `"entry"`, an app that has an `app`
folder is built this way; `"entry": "expo-router/entry"` asks for it when
`src/App.tsx` also exists. A file named `home.roku.tsx` (or `.tv.tsx`, then
`.native.tsx`) stands in for `home.tsx`; files for web, iOS or Android only
(`.web`, `.ios`, `.android`), `+api`, `+html`, `+middleware` and `+native-intent`
files, `.d.ts` files, `__tests__` and `__mocks__` folders and `*.test.*` and `*.spec.*`
files are not routes (Expo Router's own context would load a test file; a TV build
must not bundle one). The
routes are listed when a build or a `dev` session starts: restart `dev` after
adding or removing a route file. An app that builds its own root with
`ExpoRoot context={require.context(...)}` gets a context from its bundler;
`ExpoRoot` accepts any function of that shape.

What works:

- `Stack` has native-stack semantics. A push keeps the screens it covers
  mounted and hidden (`display: "none"`), which costs nothing on a Roku: a
  covered screen that did not change is revealed with no write below its root.
  Back reveals the screen below and gives focus to the control that had it.
  `replace`, `dismiss`, `dismissTo`, `dismissAll`, `setParams`, `navigate`
  and `push` act on the nearest stack along the focused path.
- `Tabs` keeps every tab that was shown, with its state (the stack inside a
  tab too), and hides the others. The tab bar is a row of focusable
  `Pressable`s, at the bottom, top, left or right; `tabBar` replaces it.
  Back from a tab follows `backBehavior` (the first tab by default), and on
  the first tab, out of the app.
- Back on the remote goes back in the router whenever it can, through
  `BackHandler`, after any `Modal` or screen that asked first.
- `useFocusEffect` runs when its screen comes to the front and cleans up when
  it is covered or unmounted, and does not render the screen again; the
  callback must be memoized, as in React Navigation. `useIsFocused` is true
  only for the screen in front inside navigators that are in front. A covered
  screen keeps its own `useLocalSearchParams`.
- `Stack.Protected` and `Tabs.Protected` guard screens: while the guard is
  false the screens are unreachable, and one that was open is dropped. A route
  file's `ErrorBoundary` export catches what the route throws, and `ErrorBoundary`
  from `expo-router` is the default fallback.
- Deep links: `ExpoRoot location="/detail/7"` opens a nested route, with the
  layout's `unstable_settings.initialRouteName` (or `anchor`) screen below it,
  as Expo Router does. A path that no route matches opens `+not-found`.
- Relative paths in `Link`, `router.push` and `router.replace` start from the
  current route, including its groups and path parameters. `Link` supports
  `relativeToDirectory`. A bare `..` or `../` goes Back in history. A
  hand-built `RouterStore` still takes absolute paths.
- The Stack draws a title by default. Set `headerShown: false` to hide it.
  `title`, `headerTitle`, `headerStyle` and `headerTintColor` configure it.
  A custom `header` draws what it returns above the screen.

What does not, or differs:

- A requested animation, touch gesture or full-screen fallback for a native
  presentation warns once per option in development. Transitions, gestures,
  `animation`, native tabs, prefetching, typed routes, API routes, `Drawer`
  and custom navigators are not available.
- `presentation: "transparentModal"` and `"containedTransparentModal"` keep
  the screen below shown; other presentations draw like a push.
- In an Expo Router build, `useIsFocused`, `useNavigation`, `useFocusEffect`,
  `useRoute` and `useNavigationState` imported from `@react-navigation/native` by
  the app's own files answer from this router, so route files that import them
  from React Navigation work unchanged. The build points those imports at a
  generated module that re-exports the real package (themes such as
  `ThemeProvider` and `DarkTheme`, `CommonActions`, `NavigationContainer`) and
  overrides only those hooks. Libraries under `node_modules` keep the real
  package, and an app without Expo Router keeps it everywhere. `useNavigation`
  is the router's: `navigate`, `push`, `replace`, `goBack` and the others listed
  in the registry take hrefs, and `dispatch` handles only `GO_BACK`, `POP` and
  `POP_TO_TOP`. `useNavigationState` reports the containing navigator's `index`,
  `routes` (key, name, params), `routeNames` and `type`. An app that mixes a
  React Navigation container with Expo Router is not supported.
- A control that is pressed to navigate re-renders in the same commit that
  covers its screen, so that screen is planned in full once, as before; it is
  cheap when it is revealed again. Navigation that does not start from a press
  (a deep link, `Redirect`, a timer) covers an unchanged screen at no cost.
  Screens are kept from re-rendering by the adapter; give a screen's own
  expensive children `memo` if its parent re-renders for other reasons.
- Device behavior is not claimed: the tests are host tests on a recording
  SceneGraph, and the example builds with esbuild. The same app, with a route
  that imports `@react-navigation/native`, also built with Metro (production
  profile, in an installed consumer): the bundle holds the generated route
  context and the redirect module, and that route's React Navigation imports
  resolve to it. The Metro build has not been run on the host or a device.

### Expo Router subpaths

These are historical results for the bundled router.

`expo-router/react-navigation` resolves to the router's own answers for the
names Expo Router re-exports from React Navigation: `useNavigation`, `useRoute`,
`useNavigationState`, `useIsFocused`, `useFocusEffect`, the themes (`DefaultTheme`,
`DarkTheme`, `ThemeProvider`, `useTheme`), `useRoutePath`, `useScrollToTop` (does
nothing), `useLinkTo`, `useLinkBuilder`, `useLinkProps`, `useLocale`, the action
creators `CommonActions`, `StackActions` and `TabActions`, `createNavigationContainerRef`,
and the `Text`, `Background` and `PlatformPressable` elements. `NavigationContainer`
and `NavigationIndependentTree` draw their children (with one warning), because
`ExpoRoot` already provides the container. There is no React Navigation behind
it, so `createNavigatorFactory`, `BaseNavigationContainer` and `createStaticNavigation`
are not provided. `navigation.dispatch` carries out go back, pop, pop to top,
jump to, and actions made from a path (`useLinkBuilder().buildAction`).
`expo-router` itself also exports the themes, `useRoute`, `useRoutePath`,
`useScrollToTop`, and the tab primitives `Label`, `Icon`, `Badge` and `VectorIcon`.

`expo-router/ui` imports resolve when an app shares its headless tabs code.
`Tabs`, `TabList` and `TabTrigger` draw their children. `TabSlot` draws nothing,
and the hooks return idle state. Custom tab navigation logs a development
warning. Use `Tabs` from `expo-router` or `NativeTabs` for Roku navigation.

`expo-router/native-tabs` and `expo-router/unstable-native-tabs` draw `NativeTabs`
through this package's `Tabs`.
A `NativeTabs.Trigger` names a route; its `Label` gives the text, its `Icon` an image
source, a `{ default, selected }` pair or a `VectorIcon` through `src`, its `Badge`
the badge, and `hidden` removes the tab from the bar. `tintColor`, `iconColor`,
`labelStyle` and `backgroundColor` become the bar's colors. Options that only change
the platform's own bar (`blurEffect`, `minimizeBehavior`, `indicatorColor`,
`rippleColor`, `role` and the others) are ignored with one `C32_PLATFORM_API`
warning, as are icons given only as `sf`, `xcasset`, `drawable` or `md` (pass `src`).
Routes without a trigger still get a tab, and `BottomAccessory` draws nothing.

## React Navigation

For this candidate use the [navigation setup](getting-started.md#react-navigation)
and check the [installed bindings](library-support.md#what-changed-in-0884-rc2).
The preview companion supplies `RNSScreenStack` for `react-native-screens`.
The `C09_SCREENS_SEARCH_BAR` warning below belonged to the
[0.88.3 SearchBar adapter](https://github.com/react-native-roku/react-native-roku/blob/v0.88.3/src/react-native/screens.ts).
For a search field, see [TextInput](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/TextInput.md).
The versions, host runs and device results below describe the earlier
bundled adapters.

### Historical behavior of the bundled navigators

`@react-navigation/native` 7.5.2 with `@react-navigation/native-stack` 7.21.1
runs on the Roku adapters, and so do `@react-navigation/stack` 7.12.2 and
`@react-navigation/bottom-tabs` 7.22.0. Host tests render a real container and
native stack through the recording SceneGraph; the stack and the tabs were
built into a packed consumer and driven on the host the same way. On a Roku
Ultra, an unmodified three-screen native-stack app (no `hasTVPreferredFocus`)
started with focus on its first item; Select opened the next screen with focus
on its first button, each Back popped one screen with focus back on the
control that opened it, and Back on the first screen closed the channel;
in 240 rounds of that journey in a row (480 pushes and 480 Backs) every
round passed, and resident memory levelled off at 71 MiB. An unmodified app
with bottom tabs around a JavaScript stack also ran on the Ultra: it started
focused, the card below showed while the top card closed, focus returned to the
opener (also after the user had visited the tab bar), the remote switched tabs
and Back returned to the first tab. React Navigation draws a placeholder glyph
for a tab without `tabBarIcon`, and its tab buttons have no focused style of
their own; give them one through `tabBarButton`.

Host tests also drive the bottom tabs through the `react-native-screens` adapter
(`react-native-screens` is resolved by a `require` inside the library, which the
build substitutes) and a stack inside a tab: background tabs stay mounted, hidden
and out of remote focus with their state, Back goes from a tab to the first tab
and then pops the stack. React Navigation renders its own wrappers around a
screen again on every change of state, so a revealed tab is planned in full; no
node is made or dropped.

What works:

- `navigate`, `push`, `goBack`, `popToTop` and route params. The first screen's
  Back is not handled, so the host closes the app (see [known platform
  behaviour](#known-platform-behaviour)); on any other screen the remote Back
  key pops one screen, because React Navigation listens to
  `BackHandler.addEventListener("hardwareBackPress")`.
- Only the top screen is visible and reachable by the remote. Screens below it
  stay mounted and keep their state, but are hidden (`display: "none"`), so
  their controls leave remote focus. Native stack takes this from React
  Navigation's JavaScript view. The adapters for `react-native-screens` do the
  same for the JavaScript stack and for tabs.
- The `react-native-screens` and `react-native-gesture-handler` imports an app
  makes (`enableScreens`, `GestureHandlerRootView`, `gestureHandlerRootHOC`)
  resolve to small adapters. See the registry for each export's status.

What does not, or differs:

- There are no native transitions, swipe-back gestures or native headers.
  Native stack switches screens at once and draws React Navigation's
  JavaScript header (`headerShown: false` hides it). The JavaScript stack
  animates with `Animated`. Touch gesture handlers render their child and
  never fire; `ScreenStackHeaderConfig` renders nothing and the search bar
  (`SearchBar`) draws nothing (`C09_SCREENS_SEARCH_BAR` warning).
- `react-native-gesture-handler` offers the handler components,
  `GestureDetector` and `Gesture`, the buttons, the root view, the constants,
  its drop-in `ScrollView`, `FlatList`, `Switch`, `TextInput` and Touchables
  (React Native's own), `createNativeWrapper`, and a `Swipeable` and
  `DrawerLayout` that render their main content and never open. Other names,
  such as the newer hooks, fail the build.
- `react-native-gesture-handler/ReanimatedSwipeable` and `/Swipeable` draw their
  children and no action panels, warn once (`C32_PLATFORM_API`), and their
  `close`, `openLeft`, `openRight` and `reset` do nothing.
- Any other subpath of an adapted package (`react-native-screens/native-stack`,
  `expo/fetch`) fails the build with a message naming the package, because the
  adapter replaces only the package itself and the subpath would load its native
  code.
- `ScreenStack` keeps every screen mounted with its state as screens are pushed
  and popped. Screens whose activity is an animated value (the JavaScript
  stack's cards) listen to it, so a card shows as soon as the card above starts
  closing. `Animated` interpolations and arithmetic nodes take `addListener`, as
  in React Native.
- Native-stack uses a full-screen card for `transparentModal` and
  `containedTransparentModal` and warns once in development. The card keeps
  remote focus inside the new route. Expo Router's `Stack` and React Native's
  `Modal` can paint the background while the overlay owns focus.
- React Navigation reads cold and warm links through `Linking`. Configure the
  app's ordinary `linking` prefixes and screen paths. The host accepts a URL
  from the channel's launch parameters or from an input to the running channel.
- Focus follows the screens through [focus recovery](#focus-recovery): the
  new screen's top-left control gets it, and the opener gets it back. Use
  `hasTVPreferredFocus` or `requestTVFocus()` in `useFocusEffect` to choose
  another control.
- `@react-navigation/drawer` with `react-native-drawer-layout` renders on the host
  runtime (the drawer and its screens, through the Reanimated and gesture-handler
  adapters); it has not been tried on a device. Nothing can swipe it open.

The earlier build selected native variants of `useBackButton`,
`useDocumentTitle` and `useLinking`. Check the [current file selection](#how-roku-resolves-platform-code)
if a different version assumes a browser or misses remote Back presses.

## Focus recovery

tvOS and Android TV always focus something: a react-native-tvos app that asks
for no focus still starts with its first control focused, and focus leaves a
control that disappears. The native root does the same. Shortly after a commit
(after the application's effects, so their own focus requests come first), if
no focus request is pending and the application's tree left focus nowhere
usable, focus goes to:

1. the control that most recently had focus, was covered since (hidden,
   disabled or blocked by a modal) and can take focus again: the opener, after
   the screen or modal above it closes; or
2. the top-left focusable control.

A control that stayed usable all along is not an opener: after visiting a tab
bar and opening a screen from the content, the pushed screen gets focus, not
the tab bar.

"Nowhere usable" means nothing has had focus yet, or the control that had it
was unmounted, hidden (`display: "none"`), disabled or blocked by a modal. Native
focus moving elsewhere, such as to Roku's keyboard dialog or a system overlay,
is not a loss: the last control is still usable, so recovery leaves it alone. A
direction key that arrives while nothing usable has focus gives focus to the
same control. Recovery costs two lookups per commit while focus is in place; it
looks through placements only when focus is lost.

On a Roku Ultra, a React Navigation app with no `hasTVPreferredFocus` started
focused and kept focus across pushes and Backs (see [React
Navigation](#react-navigation)), and typing in a `TextInput` through the
keyboard dialog while the app re-rendered behind it kept the dialog focused.

## System state

Use [AppState](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/AppState.md)
to respond to channel lifecycle changes and memory warnings. A `change`
event alone does not imply a `focus` or `blur` event. Those depend on
`appFocused` observations. To track a card in a row, use `onFocus` and
`onBlur` on the card.

`react-native-roku/system` exports `NativeSystemState`, the store behind
`AppState`, `Appearance` and `AccessibilityInfo`. A host publishes the facts it
observed (`appState`, `colorScheme`, `reduceMotion`, `screenReader`,
`timeZone`) with `publish`; `getSnapshot`, `subscribe` and `getColorScheme` read
them. An unreported fact reads as unknown in the store, and the store methods
`isReduceMotionEnabled` and `isScreenReaderEnabled` reject when that fact is
missing. React Native's `AccessibilityInfo` defaults to reduced motion and to
no screen reader for unreported facts, with one development warning per
preference. Observed values and change events take precedence as they arrive.
`announceForAccessibility` speaks nothing (`C25_ANNOUNCE` warning) when the host
has no announcement capability. Applications normally use the React Native APIs; the
class matters to a custom launcher or a test that supplies its own facts.

## Device credential serialization

The SDK device-services factory uses the pinned SDK's `DeviceCrypto` device key
and native registry. New secure writes store a `pdr2:` ciphertext containing a
nonempty, versioned JSON string envelope. Empty logical strings, embedded NULs
and escaped lone surrogates round-trip without treating a zero-byte native
decryption as success. Existing nonempty `pdr1:` credentials remain readable
without a write or migration during reads.

Unknown formats, malformed ciphertext, empty native decryption results and invalid
envelopes fail explicitly. Encryption failure cannot write plaintext or flush a
replacement; registry writes retain their serialized flush/rollback contract.
The envelope validates serialization, not ciphertext authenticity or device
protection. Synthetic native-port contracts do not establish hardware key
protection, durable relaunch, interrupted-write or revocation behavior. Those
requirements remain pending native qualification.

## Firmware web boundary

The runtime supplies `navigator.product` as `"ReactNative"` when there is no
`navigator`. It leaves an existing navigator alone. React Native's `FormData`
supports `append`, `getAll` and `getParts`. Pass it as the body of a `Request`
or `fetch` to send text fields, including repeated names. Leave `Content-Type`
unset so the runtime can include the matching multipart boundary. A supplied
header is preserved. A header without a boundary triggers a development
warning because the server may be unable to parse the form. If you supply
a boundary, use one nonempty value that does not start a delimiter line in
the form. Ambiguous or empty boundaries fail before dispatch. When forwarding
a request, omitting `body` or passing `body: null` keeps its original text,
including an encoded form. An empty string replaces the body. Sending a
portable request with its own body consumes that body, and so does building
another request from it with `new Request(request)`. Call `request.clone()`
first if you need another copy.
A file part (`{ uri, name, type }`) fails with
`C22_FETCH_BODY` before dispatch because the transport carries text only.
Roku has no `XMLHttpRequest`, `Blob`, `File` or `FileReader` shim. Use the
fetch path in HTTP libraries. Firmware delivery of multipart forms is unverified.

Roku's [documented fetch deviations](https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-runtime-and-debugging-fetch-spec-deviations)
include absent typed feature metadata, a throwing global AbortController
constructor, case-sensitive header names and missing redirect-control fields.
The native transport captures bindings without probing them during offline
startup. It permits an absent feature-metadata function, validates required
bindings when a request is used, and requires a constructible native controller
for cancellable requests. It does not silently replace native cancellation with
a successful-looking logical cancellation. Unsupported requests fail before
network dispatch. Late responses cannot satisfy an aborted caller.

Firmware response headers are normalized before content-type checks. Binary
responses remain unsupported by the text transport and fail before decoding.
`createPortableFetch` from `/web` snapshots the transport's optional
`redirectModes` contract. Omission admits only `follow`; a verified transport
may additionally admit `error` and receives that policy on every request.
Advertising it requires preventing the hop before it occurs. Rejecting a final
response or inspecting its URL cannot undo a leaked credential. The wrapper also
rejects returned redirect statuses or changed final URLs in error mode as a
defensive check. Manual/opaque redirect handling remains unsupported.

The pinned SDK port refuses error mode independently before constructing a
native request. Its missing redirect fields cannot be enabled through a
capability declaration. `Request` construction and cloning retain policy, and
URL fragments are removed before dispatch. Embedded URL credentials are rejected before dispatch, and
`credentials: "include"` goes out without cookies (one `C22_FETCH_COOKIES` warning). Host text-HTTP conformance
can exercise this portable layer without changing those firmware restrictions.
When firmware supplies no redirect metadata, `Response.url` returns the
requested URL and `Response.redirected` returns false. These fallbacks cannot
verify the final origin. These limits must be resolved or explicitly satisfied by a verified
transport before enabling an authenticated application that requires stricter
fetch semantics. A host browser's full fetch port does not prove this native
path. The SDK-host unit fixture exercises documented missing globals and late
commit/cleanup behavior; it remains a protocol/lifecycle fixture, not firmware
qualification.

## View identity

Native View/Pressable/ScrollView refs expose ordinary `focus()` as well as
`requestTVFocus()`. Both submit native requests, without publishing an accepted
focus event. `AccessibilityInfo.setAccessibilityFocus(tag)` and
`sendAccessibilityEvent(hostInstance, "focus")` resolve the mounted tag or ref
to its owning root, independently of other roots' mount order. Both use that
same native request; they do not simulate a separate OS reader
cursor or certify accessibility traversal. Unknown/retired tags cannot select a
replacement node. Retired refs cannot measure, focus or mutate a later mount
with the same authored ID, including through a delayed font/native commit.
Only the `focus` accessibility event is implemented. By default,
`AccessibilityInfo.sendAccessibilityEvent` ignores other event types
and warns in development (`C25_ACCESSIBILITY_EVENT`). See the
[focus shortcut](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/findNodeHandle.md)
and [motion preference example](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/AccessibilityInfo.md).
Committed accessibility hiding and ordinary native focus admission
still apply. A TextInput ref resolves its current backing host for tag lookup
and accessibility requests, without invoking editing `focus()` or opening its
keyboard. Its non-focusable display label does not become a separately movable
screen-reader cursor.

Focus eligibility is checked after a pending native/font commit. A retained
background ref or accessibility tag can request focus while its modal is being
dismissed, without using the previous commit's blocked placement. Committed
hidden/display-none ancestry rejects input and focus. Becoming ineligible
cancels a held press; revealing that control cannot revive the old gesture.
These mechanical fences do not select a consumer's restoration destination or
fabricate native focus observations.

An unhandled directional press with no authored `nextFocus` link uses committed,
transformed target bounds as a mechanical fallback. It prefers candidates in
the directional beam, then axis-weighted distance, with committed tree order
breaking ties. Explicit tags, null stops and shared input handlers take
precedence. Disabled, hidden, modal-excluded and zero-area targets cannot be
selected. A movement submits the same fenced native focus request as a ref;
only an actual host observation changes input ownership. This host geometry
policy does not certify physical remote latency or native presentation.

Refused focus attempts preserve a held gesture on another eligible control and
cannot supersede an earlier admitted request. Input is fenced when an eligible
native request is submitted; if its target becomes ineligible before the native
acknowledgement, the pending input fence is retired on commit. Modal and hidden
ancestry also disable native focus eligibility rather than only filtering keys.

Focus requests expire after 250 ms without a matching observation. Expiry drops
queued directions and Select gestures from that request. A fresh direction can
retry the same native ID, using the last observed origin if its blur arrived
before the missing gain. The SDK host also samples the requested and previous
native nodes for actual focus, which covers a retry on a node Roku already
focused. A later live observation can restore focus ownership. During recovery,
Select must start after an observation, since a late event for the same native
ID could belong to either request. Back cancels pending input, and retired
targets cannot deliver focus or activation. These rules apply with and without
experimental focus presentation.

`pointerEvents` retains touch hit-testing metadata independently of TV focus.
Opacity zero and accessibility exclusion do not disable a focusable remote
target; accessibility-tag focus and speech still respect accessibility hiding.
Modal isolation, `disabled`, `focusable={false}` and hidden/display-none ancestry
remain separate remote-input fences. Pointer-device dispatch is not implemented.

Absolute layout admits numeric/percentage `inset`, `insetInline`, `insetBlock`
and their start/end aliases. Explicit physical sides override shorthand;
inline aliases override start/end and top/bottom override block-edge aliases.
The current layout direction is LTR; RTL layout remains unqualified.

`createNativeRoot` and `createSceneRoot` accept opt-in `strictMode: true` for
React's development root effect/ref replay. Deferred ref and numeric-tag focus
requests retain their mounted binding generation through that replay. Modal
cleanup waits for committed retirement and suppresses replay-only dismissals.
Nested modal isolation follows hierarchical native paint order; a child's local
z-index is never compared directly with an unrelated parent's. The default root
mode remains unchanged. Host/packed development replay is separate from Roku
firmware execution and production React's behavior.

TextInput keeps one public handle for its mounted lifetime, reads the latest
controlled/accepted text on focus, and cancels its dialog on background,
replacement or retirement. Retired input handles cannot reopen the keyboard or
publish an edit. Native keyboard focus/restoration remains device-pending.

Primitives normalize RN and ARIA accessibility aliases into committed host
semantics. ARIA values override their RN aliases, including false/zero/empty
values; `role` overrides `accessibilityRole`. Pressable's explicit `disabled`
also controls its accessibility disabled state. Labels, hints, labelled-by text,
checked/mixed, `aria-pressed` toggle states, selected, expanded, disabled/busy and range/text values reach the
Audio Guide service on observed focus. A request for focus never speaks as if
focus were accepted. Changed semantics on an already announced focused control
are announced once after commit.

`aria-labelledby` uses an ordered HTML-whitespace ID reference list; commas and
nonbreaking spaces remain part of an ID. An explicit empty ARIA list overrides
the native alias. `accessibilityLabelledBy` supplies one native ID as a string or
an array of explicit IDs, without tokenizing a string. This deliberately follows
[WAI-ARIA ID reference lists](https://www.w3.org/TR/wai-aria-1.2/#valuetype_idref_list)
and the pinned React Native Web 0.21.3 HTML path for the ARIA spelling; the pinned
React Native 0.86.2-0 View implementation instead splits that spelling on commas.
It is a scoped adapter decision, not a claim that those upstream paths agree.

Relationships read direct committed label text from one exposure snapshot, in
reference order, preserving repeated references and skipping missing/empty
sources. A referenced label's own relationship is not followed again, bounding
cycles independently of tree order. Source edits, replacement and retirement
recompute the name; focused updates retain speech de-duplication. Duplicate
mounted native IDs fail explicitly before resolving a name. The host excludes
hidden and modal-background label sources consistently, including a source that
follows its consumer in the tree. This exposure profile differs from HTML's
ability to name a control from an explicitly referenced hidden element. It does
not implement the complete accessible-name algorithm or native traversal.

The committed representation also preserves authored `aria-current`,
`aria-invalid`, `aria-haspopup`, `aria-level`, `aria-orientation` and
`aria-roledescription`. The English speech profile describes these values on
observed focus, focused updates and live-region changes. Current and selected
remain independent. False/empty tokens clear current/invalid state; unknown
nonempty tokens mean true, while an unknown popup token means no popup and true
means menu. Levels require a positive safe integer; orientation is explicit.
Nonempty role descriptions replace the spoken role name only for reviewed
concrete RN/ARIA roles, retaining the underlying role. Missing, unknown and
presentational roles do not acquire a description. These rules follow
[WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/).
Field values, including secure text, are not included in these error descriptors.
Structural traversal, relationships, accessibility actions and actual native
speech remain separate requirements; this does not add a native accessibility
tree or fabricate SceneGraph properties.

Live regions suppress busy updates, de-duplicate committed messages, queue
polite updates and submit assertive updates with interruption. Hidden descendants
and the background of the top modal do not announce; modal background controls
cannot activate. A closing animated Modal retains isolation through retirement.
If an announcement port synchronously unmounts or replaces the committed root,
remaining messages from that publication retire before submission. Old delivery
cannot restore its de-duplication records over the successor. Source and packed
consumer checks exercise actual React retirement. This does not cancel
requests already submitted to a native speech queue.
These are an English speech profile and committed host semantics, not native
SceneGraph role fields or a complete OS accessibility tree. Audio Guide speech,
native dialog interference, queue cancellation after native submission, physical
traversal/order and other language profiles remain pending. Host tests and the
independent packed consumer cover props, changes, exposure and cleanup; they do
not certify firmware accessibility.

Observed Pressable focus/blur captures and bubbles through the committed native
View/ScrollView ancestry. `target` and `currentTarget` are measurable host
instances, while `nativeEvent.target` retains the numeric tag. Propagation can
be stopped; a focus command does not synthesize an event. Portalled modal controls
use their mounted ancestry, leaving background scroll hosts untouched. This is
a bounded focus-event adapter, not complete React synthetic-event support.
When a Modal closes, focus returns to the control that had it when the modal
opened, as a dialog does on Android TV and tvOS, unless `onDismiss` or the app
moved focus first, focus is already outside the modal, or that control has
unmounted. Consumers retain focus topology. As on Android TV and tvOS, a ScrollView (and
so a FlatList) scrolls a focused descendant into view with the smallest move
that shows all of it, or its start when it is larger than the viewport. It
leaves the offset alone when `scrollEnabled` is false, when a focus handler
calls `preventDefault()`, or when a handler scrolls that view itself during
the focus event, so apps with their own alignment policy keep it. On a focus
move, `contentInset` reserves space inside the viewport. `snapToInterval` or
`snapToOffsets` can position the control at the start, center or end using
`snapToAlignment`. An item at either end stays within the available content.
The same behavior applies to the scroll layer in a list, including grid rows
and variable-size virtualized cells. Touch momentum and negative overscroll
offsets are unavailable.

`View.collapsable` is accepted as an optimization hint. This renderer always
retains the native group for both values, preserving refs, native IDs and
measurement when `collapsable={false}` is used. It does not implement layout-only
view removal. Host contracts verify identity and measurement across prop updates;
physical layout still needs device review. Other view props, including
`collapsableChildren`, remain subject to the compatibility registry.

## Pressable controls

Pressable registers a remote-control target. After observed focus, Select
down calls `onPressIn`. A tap on the same eligible target calls `onPressOut`
then `onPress`. A recognized hold calls `onLongPress` once and suppresses
`onPress`. The default `delayLongPress` is 500 ms. The global `longSelect`
event follows key repeats on a separate path. See the
[tap and hold example](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Pressable.md#distinguish-a-tap-from-a-hold).

Style and children functions receive
`{ pressed, focused, hovered }`; `hovered` is always false because there is no
pointer. Rendering is pure: the latest props reach input callbacks through an
effect, so StrictMode replay and unfinished concurrent renders cannot run stale
or uncommitted handlers. Elements from compiled call sites are reused while
their scalar props and style are unchanged, so a focus move updates only the
cards whose appearance changed.

### Pressable text

A top-level `Text` with `onPress` or `onLongPress` works like a Pressable: it
is focusable unless `disabled` or `focusable={false}` is set, Select calls
`onPressIn`, `onPressOut` and `onPress`, and `onFocus`/`onBlur` fire on observed
focus. As in React Native, `onPressIn` or `onPressOut` alone does not make text
pressable, and enabled pressable text gets the `link` accessibility role unless
another role is set. `disabled` also marks the text as disabled for
accessibility. Roku draws no focus highlight for text, so change its style from
`onFocus`/`onBlur` or wrap it in a Pressable when it needs a visible focus
state. Nested text has no native node of its own, so `onPress` on a `Text`
inside another `Text` is ignored with one `C07_TEXT_PRESS` warning; put the
handler on the outer `Text` instead. Adding or removing both handlers replaces the native text node,
as in React Native.

### Touchables

The touchables use Pressable for remote input. `disabled` removes the
control from focus. Use `hasTVPreferredFocus` and `nextFocus*` for focus
requests. Opacity and underlay feedback follow focus, so the viewer can
see the selected control before pressing Select.

- `TouchableOpacity` sets its opacity to `activeOpacity` (default 0.2) while
  focused and enabled, and restores the style's opacity on blur. The change is
  immediate.
- [`TouchableNativeFeedback`](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/TouchableNativeFeedback.md)
  renders a `TouchableOpacity` and warns in development. It drops
  `background` and `useForeground`. The Android ripple helpers return
  descriptors, but no ripple is drawn.
- `TouchableHighlight` needs exactly one child. While focused, and only when it
  has a press handler, it shows `underlayColor` (default black) as its
  background, sets the child's opacity to `activeOpacity` (default 0.85) and
  calls `onShowUnderlay`; blur hides it and calls `onHideUnderlay`.
- `TouchableWithoutFeedback` needs exactly one child and is focusable only when
  it has `onPress` and is enabled. A `View` child becomes the Pressable itself,
  keeping its style, ref and layout. Any other child is wrapped in an unstyled
  Pressable that sizes to its content. Its own `style` prop is not accepted,
  because React Native ignores it.

Touch-only props such as `hitSlop`, `pressRetentionOffset`, `delayPressIn`
and `delayPressOut` do not change how the remote selects a control.

### Switch

`Switch` is a focusable on/off control built on Pressable. It shows `value`
(it is controlled: a value the app does not update stays as it is) and Select
calls `onChange({ nativeEvent: { value, target, timestamp } })` and then
`onValueChange(next)`. `trackColor`, `thumbColor`, `ios_backgroundColor` (the
off-track fallback), `disabled`, `hasTVPreferredFocus`, `nextFocus*`, `testID`
and `accessibilityLabel` are supported. The default role is `switch` with a
checked state. The track is a fixed 64 × 32 rectangle with a 28 × 28 thumb
and a white focus ring. The [control tests](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/react-native/controlPropReview.test.ts)
cover ignored children and obsolete `onTintColor`, `tintColor` and
`thumbTintColor` props.

### VirtualizedList

`VirtualizedList` takes `data`, `getItem(data, index)`, `getItemCount(data)`,
`renderItem` and `keyExtractor`, plus the FlatList props listed under
[windowed collections](#windowed-collections). It reads every item through
`getItem` whenever `data`, the item count or `extraData` changes and hands the
array to FlatList, so windowing, keys and scrolling are FlatList's. That is fine
for TV-scale lists but it is not lazy: change `extraData` when a mutable
collection changes in place, and use FlatList over an array when `getItem` is
expensive for thousands of items. `getItemLayout` receives your original `data`.
`inverted`, `numColumns`, `stickyHeaderIndices` and `CellRendererComponent`
are not supported (`inverted: true` draws the rows in their normal order with
one `C05_LIST_INVERTED` warning).

### SectionList

`SectionList` flattens `sections` into FlatList rows: an optional header, the
items and an optional footer per section. A header or footer row exists only
when `renderSectionHeader` or `renderSectionFooter` is given. It supports
`renderItem({ item, index, section, separators })` (a section's own `renderItem`,
`keyExtractor` and `ItemSeparatorComponent` win), `ItemSeparatorComponent` between
the items of a section, `SectionSeparatorComponent` above the first and below the
last item of each section, `ListHeaderComponent`, `ListFooterComponent`,
`ListEmptyComponent`, `extraData`, `horizontal`, `onEndReached`,
`onViewableItemsChanged` (headers and footers are reported with `index: null`)
and the FlatList props listed under [windowed collections](#windowed-collections).
Row keys are the section `key` (or its index) plus the item key.

The ref method `scrollToLocation({ sectionIndex, itemIndex, animated, viewOffset,
viewPosition })` maps to `scrollToIndex`. As upstream, `itemIndex` 0 is the
section header and 1 is the first item. The footer follows the last item.
An omitted header or footer resolves to the first or last row of the section.
If the section has no rows, the target becomes the next available row or,
at the end, the last row of the list. A list with no rows throws `C05_LIST_INDEX`.

`initialScrollIndex` addresses the flattened rows. A nonzero starting row
needs `getItemLayout(sections, index)`, whose index counts a header and
a footer slot for every section, even when you omit the renderers.
See [the two-day schedule](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/SectionList.md)
for an example where the row and slot differ.

`stickySectionHeadersEnabled` is accepted but headers do not stick. `inverted: true`
draws the rows in their normal order with one warning. `refreshing` and `onRefresh`
are accepted and ignored. `numColumns` is unavailable.

## Windowed collections

`FlatList.extraData` updates the retained window with stable data/render-function
identities. `ItemSeparatorComponent` accepts an element or a component without
props, inserted between rows and omitted after the last row (one item per row
in a single-column list). Measured rows
include separators; declared layouts must include their spacing in offsets.
`renderItem` receives a stable `separators` controller for its mounted keyed
row. `highlight`/`unhighlight` update the separator after that row and the one
before it. `updateProps('leading' | 'trailing', props)` merges consumer props
onto the selected mounted separator. Component separators receive
`highlighted` (initially false) and `leadingItem`; element separators pass
through unchanged. In a grid, `leadingItem` is the entire original row array,
and all items in that row share one controller, matching the pinned upstream
cell renderer. Replaced item objects refresh `leadingItem` while retaining
other separator state. Retired controllers cannot update a returning key.
Measured separators can change size; declared layout remains the consumer's
responsibility. Viewability callbacks report qualifying items, with one
configuration per list.

`removeClippedSubviews` is an optimization hint: native groups remain attached
inside the retained React window for both values. React windowing still unmounts
retired rows. No native clipping-performance improvement is promised. Immediate
`scrollToEnd` keeps the destination mounted until measured tail geometry has
committed, then releases the temporary anchor. The contracts exercise a thousand
items, navigation back to the start, stable refs and complete scene cleanup.
Repeated End requests use the actual committed content extent, including footer
and trailing insets, even if ScrollView's offset does not change and no new
scroll event is emitted. Four fixed seeds replay 64 bounded geometry/data/input
actions each across one/two/three columns and the horizontal lane. Minimized
alignment, removed-header, repeated-End/prepend and delayed-data regressions
also run through an independent packed consumer. These are deterministic host
contracts, not firmware timing or performance qualification.
