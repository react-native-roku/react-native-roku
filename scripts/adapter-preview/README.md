# Test the adapter preview from public sources

Use Node 24.18.1, pnpm 11.23.0, npm, Git and tar on macOS or Linux. Run
the following from the framework source checkout. Allow several GiB of
temporary space and network access to GitHub and the npm registry.

```sh
node scripts/adapter-preview/run.mjs
```

The command creates fresh temporary directories and prints their locations.
It fetches nine public forks at the exact commits and Git trees listed in
[sources.json](sources.json). It reads the matching upstream npm manifests to
resolve workspace ranges, then builds 25 local packages from the fork sources.
The compiler comes from the frozen renderer installation. The renderer is
pinned to the signed 0.88.4-rc.0 development commit in [prepare.mjs](prepare.mjs).

Two temporary apps exercise React Native 0.88.1 and the TV alias 0.88.1-0.
Each app has its own package.json, pnpm-workspace.yaml and lockfile. The test
installs local archives under their original import names using a hoisted
layout. It pins transitive copies to the same archives, applies scoped tool
dependency fixes, checks peers and audits the resolved graph. It checks
declarations, loads eight Expo plugins and runs esbuild and Metro.

The TV fixture uses [tv-hook.cjs](tv-hook.cjs) to correct the single upstream
peer declaration for virtualized-lists 0.88.1-0. It accepts the matching TV
build in addition to React Native 0.88.1. Any change in the package version or
the original peer declaration disables this correction.

The generated fork archives are private. Their names follow
`@react-native-roku/<library>-roku`, for example
`@react-native-roku/react-native-video-roku`. Apps continue to import
`react-native-video`. The build writes the proposed npm aliases to
`aliases.json` alongside the archives for review. These aliases require
published versions. The test installs the local files directly.

Keep the temporary source directories while testing the
printed apps. The app manifests point to those files. No published fork
packages or registry account are required. Never publish these development
archives. Do not combine the adapters with the stable 0.88.3 renderer.

This software check leaves existing applications and devices alone. Physical
rendering, playback and native library builds require separate qualification.
