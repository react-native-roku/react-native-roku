# Fast focus moves on a TV

A remote-control move should light the new card and change the title in the
first screen update after the key, not after React has rendered. This page
explains what the package does for you, what one prop adds, and when it falls
back to the ordinary path.

## What happens on a focus move

When the user presses an arrow key, the package asks Roku to move focus to the
neighbouring `Pressable`. A normal app then waits for Roku to report the new
focus, runs `onFocus`, sets state and renders. That takes about 25 ms of
JavaScript on a Roku Ultra before anything changes on screen.

With focus presentation the package writes the visible change in the same
native transaction as the focus request:

- the old card goes back to its resting look and the new card gets its focused
  one: background color, opacity and scale;
- optionally, a title (a `Text` elsewhere on the screen) gets the new card's
  text, line count and height.

React still renders as before. Its commit follows, owns the final result and
usually finds the fields already correct, so it writes nothing more. If Roku
never confirms the focus request, the package restores the committed screen
when the request gives up. The request waits 250 ms for Roku, counted from the
end of the turn that made it, and the package checks every 50 ms until then, so
the restore comes shortly after that.

## The highlight is automatic

You do not pass anything for the highlight. For a `Pressable` whose `style` is a
function, the package calls it with `{ focused: true, pressed: false }` and
`{ focused: false, pressed: false }`. If the two results differ only in
`backgroundColor`, uniform `borderColor`, `opacity` and a `transform` made of `scale`, `scaleX` and
`scaleY` steps, those values are used for early presentation. A card that only grows
on focus qualifies without a background color. An existing square border can
change color with focus if both states specify the color and share one positive
width. Per-edge and rounded borders wait for React.

```tsx
<Pressable
  nativeID={item.id}
  onFocus={() => setActive(item.index)}
  style={({ focused }) => ({
    width: 366,
    height: 188,
    backgroundColor: focused ? "#3456c0" : "#303040",
  })}
/>
```

A scale-and-opacity highlight needs nothing more:

```tsx
<Pressable
  nativeID={item.id}
  onFocus={() => setActive(item.index)}
  style={({ focused }) => ({
    width: 366,
    height: 188,
    opacity: focused ? 1 : 0.8,
    transform: [{ scale: focused ? 1.08 : 1 }],
  })}
/>
```

A property that changes has to have a value in both states. Write
`opacity: focused ? 1 : 0.8`, not `...(focused && { opacity: 1 })`, and
`transform: [{ scale: focused ? 1.08 : 1 }]`, not a transform that only the
focused state has. Everything else in the style must be the same in both states.

On a Roku Ultra, the 24-card catalog benchmark whose focused card also scales by
1.06 (`catalog-scale`) drew the new highlight and scale 7.2 ms after the key
(median of four launches, 7.0–7.2), against 41.5 ms (40.2–43.2) on the build
before scale was presented early, when both waited for React. Its title, which
comes from React state, still arrives with the commit (about 46 ms).

The style function should be pure. The package calls it extra times, once per
card while the style stays the same.

## Move a title with focus

When the title comes from state (`onFocus` calls `setActive` and a `Text`
shows `titleFor(active)`), pass the title text with `tvFocusPresentation`:

```tsx
<Pressable
  nativeID={item.id}
  tvFocusPresentation={{ label: { nativeID: "selection", text: titleFor(item.index) } }}
  onFocus={() => setActive(item.index)}
  style={({ focused }) => ({ /* as above */ })}
/>

<Text nativeID="selection" style={{ width: 1050, fontSize: 30 }}>
  {titleFor(active)}
</Text>
```

`label.nativeID` names the `Text` that shows the title and `label.text` is
exactly what it will show while this card has focus. The app still renders the
same text from state; the early write only has to match it. If the two ever
differ, the render replaces the early text.

Cards with static styles can present a declared label without specifying
focus colors. The renderer uses the title supplied for each card. It cannot
predict text computed by an arbitrary `onFocus` callback.

Only if the style function cannot be used (for example it reads `hovered` or
changes other styles), pass both colors as well. Explicit colors present the
colors only; opacity and scale are then left to React:

```tsx
tvFocusPresentation={{
  focusedColor: "#3456c0",
  restingColor: "#303040",
  label: { nativeID: "selection", text: titleFor(item.index) },
}}
```

Explicit colors must equal the card's real background colors. Passing only one
of the two colors is a type error; at run time it is ignored and the colors are
read from the style function.

`unstable_tvFocusPresentation` is the earlier name of the same prop. It still
works and logs one warning in a development build. Use `tvFocusPresentation`.
`TouchableOpacity` and `TouchableHighlight` do not take the prop, and their
style has no opacity in the resting state, so a move onto them is not early.

## Exact conditions

A move is presented only when every one of these holds. Otherwise the package
sends the ordinary focus request and React renders the move as usual. Nothing
breaks; the move is just not early.

For the highlight, on both the card losing focus and the card gaining it:

- the card is a `Pressable` that is mounted, committed, visible and focusable;
- its style function returns styles that differ only in `backgroundColor`, uniform `borderColor`,
  `opacity` and a `transform` of `scale`, `scaleX` and `scaleY` steps (at least
  one of them), never reads `hovered`, and does not throw. A difference in
  anything else, including `zIndex`, size, position, border widths, `transformOrigin`
  or a transform step such as `rotate` or `translateY`, rules the card out;
- if the background color changes, the background is a plain rectangle
  without rounded corners. A card
  that changes only opacity or scale needs no background;
- the card's current fill and border colors, opacity and scale are the ones it had in
  its last commit for the state it is leaving. The scale is written with the
  same arithmetic the commit uses, so the commit finds the fields already equal;
- the focus move was caused by an arrow key (not by `focus()` or a modal), and
  no earlier early update is still waiting for its commit.

For the title:

- the `Text` named by `label.nativeID` is committed, visible and uses a ready
  font; it is plain text with a string child (no nested `Text`, no shadow or
  letter spacing, which Roku draws as an image);
- either it has a fixed width and height, or it has a fixed width and
  automatic height and sits alone in the flow of a box with a fixed width and
  height (children placed with `position: "absolute"` do not count). The box
  may not center, reverse or wrap its content, and the title sets no layout
  style other than `width` (no margins, padding, `flexGrow`, `alignSelf`, `maxHeight`,
  `transform`);
- no `alignItems: "baseline"` or `alignSelf: "baseline"` is set on the title or
  on any parent;
- the committed title's logical height before pixel rounding equals its line count times its line height.

A wrapping title gets its text, line count and new height in the same update.
When any of these does not hold, nothing is presented for that move, colors
included.

A change of `numberOfLines` that is made in the same render as the move cannot
be known in advance. The early title uses the limit the `Text` has now, and
the render corrects it.

For a held arrow, the native router prepares up to four moves in every
direction. Along a horizontal row it can prepare up to six left or right
moves, including eligible titles. The table still has room for at most 64
controls. A missing, disabled or dynamic target leaves the key for JavaScript.
Only mounted cards can participate. Keep the usual focus callbacks for all
application state, including other text and artwork.

On a scaled display the renderer measures a wrapping title at the same
logical width as the last render. It rounds the new height at the title's
position on the device pixel grid. A one-line title and a two-line title
can therefore differ by more or less than one rounded line height.

## Focus rings that follow focus

A focus ring is usually a `View` inside the card that is always laid out and
whose opacity (or visibility) follows the card's focused state. Name it in
`tvFocusPresentation.presence` and the package writes its opacity in the same
transaction as the focus move, with the values you give, instead of after
React renders. This is experimental; see [API stability](api-stability.md).

```tsx
<Pressable
  nativeID={item.id}
  tvFocusPresentation={{
    presence: { nativeID: `ring-${item.id}`, opacity: { focused: 1, resting: 0 } },
  }}
  style={{ width: 366, height: 188 }}
>
  {({ focused }) => (
    <View
      nativeID={`ring-${item.id}`}
      style={{ ...StyleSheet.absoluteFill, borderWidth: 4, opacity: focused ? 1 : 0 }}
    />
  )}
</Pressable>
```

`presence` takes one entry or an array. `opacity` gives the value in each
state and `visible` gives the visibility in each state; give at least one.
The package never chooses a color, size or value: the View renders the same
numbers from the card's `focused` state, so React's later commit writes what is
already there. A move is presented only when the View is committed with the
resting value you named (for example `opacity: 0` when not focused); otherwise
the move is not early, as for a card's own opacity.

Adding or removing a border on a View or Pressable keeps its children
mounted. Changing border width can still move the content. To keep the
same layout while focus moves, use a fixed width and change the color,
or use the separate ring above.

## Render-thread focus (experimental)

The early updates above run in JavaScript, so they still wait for JavaScript to
be free. When a commit takes half a second or more (a real catalog screen on a
Roku Ultra), arrow keys queue behind it and focus lags by seconds. The
SceneGraph render thread is not blocked by JavaScript, and the render-thread
focus engine moves focus there.

Turn it on in `roku.config.json` (or pass `focusEngine: true` to
`createRokuHost`, whose `components` must include `FocusRouter`):

```json
{ "focusEngine": true }
```

The host then receives the remote through a native component,
`RNRFocusRouter`, instead of the SDK `KeyHandler`. After each commit, and when
Roku reports a focus change, JavaScript works out where each arrow key would
send focus, with the same rules it uses for a key press (spatial search,
`nextFocus*`, `TVFocusGuideView`, disabled, hidden and modal-covered controls),
for the focused card and the cards within four presses of it (at most 64), and
publishes the answers to the component as a small table. On an arrow key the
component looks the target up, calls `setFocus(true)` on it at once, writes the
card's early presentation and presence (above) and still sends the key to
JavaScript, tagged with where focus went. JavaScript updates `onFocus`,
`onBlur`, `Pressable` state, focus history and `useTVEventHandler` observers
from that report without resolving the move again.

JavaScript still decides, and the key is sent on as it is without the engine,
when:

- the focused card or its target is not in the table (a screen that has just
  changed, a card beyond four presses, a key held past the table);
- the target depends on state that changes between commits: a guide with
  `autoFocus` that returns focus to the card that last had it. A move that such
  a guide does not touch is still prepared;
- the key has no target (the edge of a screen, `nextFocus*` set to `null`, a
  trapped direction) or its target is not usable now;
- JavaScript is still deciding an earlier key. The component counts the arrow
  presses it leaves to JavaScript and moves again only after JavaScript says it
  has settled them, so a later key never overtakes an earlier one;
- the application has asked for focus itself (`requestTVFocus()`,
  `hasTVPreferredFocus`, focus recovery, a modal closing). The request starts a
  new table generation, so the component has nothing to follow until JavaScript
  has the focus it asked for and publishes again. A move the component made on
  the old generation before the request arrived is reported as stale and does not
  override the request;
- Back, Select and every other key: they are always only sent on.

Moves made on the render thread cost JavaScript one report each and a new table
a turn after the commit that follows. A held key keeps moving as long as the
table covers it. When JavaScript catches up it renders each reported move in
turn, so a burst of moves still costs a render per move later; a commit that
began before JavaScript heard of the newest move would paint an older card, and
the table JavaScript publishes after that commit tells the component to put the
focus look of the card that really has focus back on top.

A `useTVEventHandler` observer that returns `true` cannot cancel a move the
component has already made.

On the host, `FocusRouterModel` in `src/testing/FocusRouterModel.ts` is a model of
the component used in the repository's tests. Device runs can also inspect
the focused node and its enclosing native scroll layers.

### Scrolling with the move

A row or page can reveal the newly focused control from measured item sizes
and standard ScrollView props. The focus table holds the range of scroll
positions that show the control. On a quick reversal the remote keeps the
current physical position if the card is already visible. With
`snapToInterval` or `snapToOffsets` it prepares one aligned stop. When JavaScript handles a directional key, a
committed layout can send that stop in the same batch as its native focus
request. The existing focus observation confirms the move. If the device
declines it, the committed scroll position is restored. Layouts
whose nested masks need an unknown displacement wait for the JS scroll.
An explicit `tvFocusScrollPlan` can still supply a custom offset. See
[scroll with focus](getting-started.md#scroll-with-focus-experimental).

A Roku places a mask nested in another mask from the outermost mask's origin,
so a rounded clip inside a scrolling row inside another rounded clip would stay
behind when only the row moved. The move also writes the offset of each such
nested mask, moved by every scrolling container around it, and JavaScript
restores those offsets with the row when it limits the scroll.

## Hints in a development build

The direct renderer warns once with `C03_ROUNDED_BUDGET` above 220 visible
rounded rectangles. It samples after commits settle, at most once a second,
and names up to three groups with the most rounded descendants. Check those
groups for overlapping backgrounds and borders. Use fewer rounded boxes on
screen. On the tested devices, earlier draws could turn black near 248 in one
frame. The count includes rounded gradients drawn over a transparent base
and skips effects whose fitted corner radii are all zero. It estimates
visibility from committed bounds and clips. It cannot predict a particular
device's limit or account for occlusion by siblings.

A development build (`__DEV__` true, see the build profiles in
[getting started](getting-started.md)) explains why a move was not drawn early.
It prints one `console.warn` line, once for each reason on each card, and at
most 12 lines in all:

```text
react-native-roku: focus on "card-3" is drawn after React renders because its focused style also changes width; early paint supports backgroundColor, uniform borderColor, opacity and scale. See docs/tv-focus-performance.md
```

The reasons are a style that differs in a property other than the three above
(the property is named), a `backgroundColor`, `opacity` or `transform` that is
not usable in both states, a style function that reads `hovered`, and a style
function that throws. A move needs both cards to qualify, so the card losing
focus gets a line too (`focus leaving "card-2"`). In a development build the
style function of the card gaining focus is also called when the card losing
focus does not qualify, once per function, so that its reason can be named.

When a move's commit changes the text of a `Text` and the card that gained
focus passes no `tvFocusPresentation.label`, the build prints one line for that
`Text` suggesting the label (see [move a title with focus](#move-a-title-with-focus)).
This is a guess from the text change; if the change has another cause, ignore
it. Production builds contain none of this code and print nothing.

## What this does not cover

- Scrolling. How a list's scroll offset reaches the screen is separate from
  this feature; see the report linked below for what was measured.
- Border geometry, shadows, translation, rotation, images and other text on the card.
- Moves started by `focus()` or by touch.

## Check that it works

Run your screen in a test on `RecordingSceneGraph` from
`react-native-roku/testing`, press an arrow key, and look at the native writes
before any render:

```ts
import { createNativeRoot, NativeInput } from "react-native-roku";
import { RecordingSceneGraph } from "react-native-roku/testing";

const scene = new RecordingSceneGraph();
// ... mount the screen with createNativeRoot and a NativeInput, send "right" ...
const writes = scene.operations.map(({ field }) => field);
// Presented: ["color", "color", "text", "numLines", "height", "gainFocus"]
// (a scaled card adds "scale" and an opacity change adds "opacity" per card)
// Not presented: ["gainFocus"]
```

The repository's [focus presentation tests](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/react-native/focusPresentation.test.ts)
and [shelf workload test](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/shelf/catalogPresented.test.ts) show
complete examples, including the cases that fall back. On a device, build the `catalog-presented` workload as
described in the [shelf benchmark](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/shelf/README.md) and compare
it with `catalog`.

## Measured results

Roku Ultra 4850X, firmware 16.0.4, 1080p, SDK 2.19.1. A 24-card shelf whose
title is one line for a third of the cards and wraps to three lines for the
rest. Each number is the median time from key-down to the first screen update in
which both highlights, the full title (text, width, height, line count), focus
and scroll offset are all correct. Four alternating launch pairs; the Solid
version of the same screen is the control.

| Moves                      | React with `tvFocusPresentation` | Solid (same screen) |
| -------------------------- | -------------------------------: | ------------------: |
| Title on one line          |                           7.1 ms |              8.7 ms |
| Title wraps to three lines |                           9.0 ms |             16.2 ms |
| Moves that scroll the list |                          11.6 ms |             13.8 ms |

The same screen without the title opt-in takes 18 to 23 ms longer per move,
because its title comes from state through React. The highlight alone is
automatic and reaches the screen in about 6.4 ms.

These are measurements of one screen on one device. Your numbers depend on the
screen. The details, the rejected alternatives and the method are in the
[commit path report](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-27-commit-path/README.md).
Device behavior beyond that campaign is unverified.
