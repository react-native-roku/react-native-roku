# Router Stack

This example pairs Expo 57 and react-native-tvos 0.86 with a 0.88
renderer and companion candidate. For a new project, check
[version matching](../../docs/getting-started.md#installing-with-expos-react-version)
first. The commands below assume both candidate versions are available
from your registry. For an archive trial, point both dependencies in the
copied manifest at the supplied tarballs before installing.

An [Expo Router](https://docs.expo.dev/router/introduction/) app on a Roku, with the
route files written as they are for a phone: `app/_layout.tsx` is a `Stack`,
`app/index.tsx` is the first screen, `app/detail/[id].tsx` takes a parameter and
`app/(tabs)` is a group with a `Tabs` layout. There is no `roku.config.json` entry:
the adapters package selected in `buildPlugins` discovers the `app` folder when
there is no `src/App.tsx`.

```sh
cp package.template.json package.json
pnpm install
pnpm start        # Expo phone app
pnpm build        # dist/roku-app.zip
pnpm dev          # browser preview
```

The remote's Back key goes back in the stack. A screen that a push covers stays mounted
and hidden, so Back returns to it as it was, with focus on the control that had it.
