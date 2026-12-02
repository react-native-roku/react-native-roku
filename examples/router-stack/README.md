# Router Stack

An [Expo Router](https://docs.expo.dev/router/introduction/) app on a Roku, with the
route files written as they are for a phone: `app/_layout.tsx` is a `Stack`,
`app/index.tsx` is the first screen, `app/detail/[id].tsx` takes a parameter and
`app/(tabs)` is a group with a `Tabs` layout. There is no `roku.config.json` entry:
with no `src/App.tsx` and an `app` folder, the build treats the folder as the app's
routes.

```sh
cp package.template.json package.json
pnpm install
pnpm start        # Expo phone app
pnpm build        # dist/roku-app.zip
pnpm dev          # browser preview
```

The remote's Back key goes back in the stack. A screen that a push covers stays mounted
and hidden, so Back returns to it as it was, with focus on the control that had it.
