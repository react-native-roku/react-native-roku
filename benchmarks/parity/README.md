# Shared layout and paint scene

`App.tsx` is a manual recipe for comparing one ordinary screen on a Roku with
the same screen in stock React Native. Nothing runs it automatically. The
automated comparison is `pnpm test:parity`, which checks the smaller core UI
fixture (`examples/minimal/src/coreUiFixture.tsx`) between the Roku Canvas
preview and React Native Web in Chromium; see
[standalone testing](../../docs/standalone-testing.md#parity-with-react-native-web).

## What the scene covers

Inside a 360 × 660 logical area the scene has:

- a wrapping title and a one-line centered title that truncates;
- a rounded clip (`overflow: "hidden"`, `borderRadius: 20`) holding a covered
  image at 70% opacity and two stacked, rotated layers ordered by `zIndex`;
- a centered label, a horizontal `ScrollView` of seven cards;
- a focusable **Change scene** button (preferred focus) that edits the title,
  image opacity and rotation, and an **Open modal** button that opens a
  transparent `Modal` with its own preferred-focus **Dismiss** button.

Every measured view logs `RNR_PARITY_LAYOUT {"id":…,"layout":…}` from
`onLayout`, so both platforms print comparable bounds.

## Running it

1. Copy `App.tsx` and the starter's `src/catalog-cover.png` into a standalone
   Roku app (from `react-native-roku init`) and into a stock React Native app.
   Use the same Inter Regular font bytes in both, and the same viewport origin.
2. Build each with that platform's ordinary image and font setup. On Roku, run
   `pnpm build` and sideload `dist/roku-app.zip`.
3. Capture three settled states on each platform: the initial scene, after
   pressing **Change scene**, and with the modal open. On Roku use the
   developer installer screenshot (as `scripts/device-smoke.mjs` does) and
   collect the layout lines from the debug console on port 8085.
4. Keep the raw captures and layout logs together with the app, package, asset
   and platform versions.

Compare native bounds and text wrapping separately from rendered colors,
stacking, transforms, clipping and focus paint, and compare accessibility
exposure separately from pixels. The
[physical Roku clipping test](../clipping/README.md) uses paired installer
screenshots for the rounded-corner case.
