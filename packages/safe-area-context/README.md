# react-native-roku-safe-area-context

The Roku half of `react-native-safe-area-context`. The library's own JavaScript
(`SafeAreaProvider`, `SafeAreaView`, `SafeAreaListener`, `useSafeAreaInsets`,
`useSafeAreaFrame`, `initialWindowMetrics` and the rest) runs unchanged on Roku
through react-native-roku; this package supplies the library's three native names:
the `RNCSafeAreaContext` module and the `RNCSafeAreaProvider` and `RNCSafeAreaView`
views.

Checked against `react-native-safe-area-context` 5.11.x (peer range `~5.11.0`).

## Use it

Install the library as usual, then this package next to it. Nothing else: no
import, no change to your code, no change to the library.

```
npm install react-native-safe-area-context react-native-roku-safe-area-context
```

react-native-roku finds the package at build time (its `package.json` says which
library it is for) and registers the module and the views before your code loads.
Other platforms never see this package. The library's own `.native` file
(`InitialWindow.native.ts`) is the one the Roku build uses; every other file it
needs is the plain one, so no library file is replaced.

## What Roku has: no safe area

A Roku gives a channel the whole screen. Neither the Scene Graph nor
react-native-roku reports an overscan or safe-zone value, so every inset is 0 on
every edge and the frame is the window (1280 by 720 or 1920 by 1080 points). That
is the same answer react-native-roku's built-in replacement for the library
gives. `roku/metrics.ts` is the one place that says so; if the platform ever
reports a safe zone, that is the only function to change.

What this adds over the built-in replacement is that the library's real code runs:

- `SafeAreaProvider` renders its children after one `onInsetsChange` event, and
  `useSafeAreaInsets` and `useSafeAreaFrame` throw outside a provider, exactly as
  the library does.
- `initialWindowMetrics` is the window with no insets (so a provider given
  `initialMetrics={initialWindowMetrics}` renders its children on the first pass)
  and `null` only while the window has no size.
- `SafeAreaView` takes `edges` as a record of `off`, `additive` and `maximum`, and
  `mode` as `padding` or `margin`, and does the arithmetic. With 0 insets nothing
  moves; the arithmetic is covered by unit tests with non-zero insets.
- `SafeAreaListener` reports once, and again when the frame changes.
- The provider's frame is its own rectangle in the window, measured after layout,
  so a provider that is not full screen reports its real frame.

## What is covered

Every native name, module member, constant, prop, event field and value the
library's spec files declare is classified in `roku/coverage.ts`, and a test fails
when the installed library has one that is not classified. The numbers for 5.11.1:

|                   | works | partial | not on Roku | total |
| ----------------- | ----- | ------- | ----------- | ----- |
| native names      | 3     | 0       | 0           | 3     |
| module members    | 1     | 0       | 0           | 1     |
| constants         | 0     | 1       | 0           | 1     |
| fields of metrics | 3     | 1       | 0           | 4     |
| provider props    | 1     | 0       | 0           | 1     |
| event fields      | 3     | 1       | 0           | 4     |
| view props        | 2     | 1       | 0           | 3     |
| edge names        | 4     | 0       | 0           | 4     |
| values            | 8     | 0       | 0           | 8     |
| all               | 25    | 4       | 0           | 29    |

The four partial entries are the insets (always 0), the constant that carries them,
and `edges`, whose padding or margin can only have an inset added when it is a
number of points: a percentage, or a value authored with start or end, is left as
authored with one warning. With 0 insets that never changes what is drawn.

## What does not work on Roku

- There is no safe area to report. An app that wants a margin around its UI for
  TVs that overscan has to add it itself; this package cannot know whether the TV
  does.
- Insets are the same for the whole window. If the platform ever reports non-zero
  insets, `SafeAreaView` would need to subtract the part of them that lies outside
  its own frame, as the native views of the library do; today they are 0 so there
  is nothing to subtract.
- The provider's first event uses the window as its frame, and a second event
  corrects it after layout when the provider is not full screen.

## Tests

`node --test roku/*.test.mjs` (Node 24 or newer). The coverage and package tests
read the real library's files, so run them from a folder that has
`react-native-safe-area-context` installed (they look in `node_modules` above the
current folder and above this package), or set
`REACT_NATIVE_SAFE_AREA_CONTEXT_DIR` to the library's folder. If the library cannot
be found the tests fail with a message saying so; they never skip. The two views
are `.tsx` files that node cannot load; their logic is in `edges.ts` and
`metrics.ts`, which are tested, and the views themselves are exercised by the host
journey proof app.
