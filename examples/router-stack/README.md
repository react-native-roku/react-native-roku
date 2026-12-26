# Router Stack

Study the screens here, then use
[version matching](../../docs/getting-started.md#installing-with-expos-react-version)
for a new app. This template pairs Expo 57 and react-native-tvos 0.86 with
a 0.88 renderer and companion candidate. Check the installed bindings and
versions before relying on the example.

## How the build finds the routes

[The configuration](roku.config.json) selects the adapters package in
`buildPlugins`. It omits `entry`, and there is no `src/App.tsx`. The plugin
finds the `app` folder and supplies the entry for Expo Router. The React
TypeScript project extends the companion's configuration. See
[Expo Router setup](../../docs/getting-started.md#expo-router) for the
explicit entry option when an app also has a component entry.

- `app/_layout.tsx` declares the stack, including `detail/[id]`.
- `app/index.tsx` pushes an item or opens `/feed` in the tabs group.
- `app/detail/[id].tsx` reads the item ID from the route.
- `app/(tabs)/_layout.tsx` declares Feed and Settings.
- [controls.ts](controls.ts) lives outside the routes folder. It gives the
  buttons a shared focus color without changing their size.

## Try a copy

In a separate copy of this directory, start with
`cp package.template.json package.json`. For an archive trial, point
`react-native-roku` and `@react-native-roku/adapters` in that copy at the
matching tarballs before installing. Otherwise both candidate versions
must be available from your registry.

```sh
pnpm install
pnpm run doctor
pnpm typecheck
pnpm build        # dist/roku-app.zip
pnpm dev          # browser preview
```

Run `pnpm start` separately for the Expo app. The preview cannot verify
focus restoration on a TV.

## Check focus and state on the TV

Use [the journey](journeys.json) to check focus. Check the displayed
counter separately. The journey only records which control has focus.

1. Move down from item 1 and open item 2. Expect `next-2` to be highlighted.
   Press remote Back and check that the highlight returns to `home-2`.
2. Move down twice and select **Open the tabs**. Press Select on the feed
   counter. Check that it reads **1 press**.
3. Move down to the tab bar. Open Settings, switch back to Feed and move
   up. Check that the counter still shows one press and has focus.

Try a nonnumeric ID such as `/detail/trailer` separately. The screen
should show the supplied ID without offering **Open item NaN**. Its Back
button calls `router.back()` and needs a previous route. A direct launch
may have no history. Check that case separately before using this pattern
for external links.
