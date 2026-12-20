# Hello Roku

A small [react-native-roku](https://github.com/react-native-roku/react-native-roku)
app. Open the file named by `entry` in `roku.config.json`. The default screen is
`src/Catalog.tsx`. Try `src/App.tsx` for a counter, `src/Settings.tsx` for a profile
form or `src/Stream.tsx` for a [video example](https://github.com/react-native-roku/react-native-roku/blob/main/docs/examples.md).
It needs Node 24.18.1 and pnpm 11.23.0 (see `.node-version` and `package.json`).

## Scripts

```sh
pnpm install        # install dependencies
pnpm run doctor     # check Node, pnpm, tools, dependencies and roku.config.json
pnpm typecheck      # type-check src/ with TypeScript
pnpm dev            # start the browser preview
pnpm build          # build dist/roku-app.zip for a Roku
pnpm run device     # build, sideload and launch on a Roku in developer mode
```

Write `pnpm run doctor` with `run`, so pnpm runs this package script rather than a built-in command.

- **dev** serves a Canvas preview at <http://127.0.0.1:9389> (set `ROKU_DEV_PORT` or
  `dev.port` in `roku.config.json` to change the port) and prints the URL when it
  starts. Saving a source or config file rebuilds and reloads the page. This is a full
  reload, not React Fast Refresh. A compile error shows an overlay and keeps the last
  good app on screen until you fix it.
- **build** writes the Roku channel to `dist/roku-app.zip`. The `.roku/` folder holds
  the generated Scene, Main and native files; they are rebuilt each time, so edit your
  component or `roku.config.json` instead. Pass `--profile=development` to build
  `dist/roku-app-development.zip` with development React for debugging.

- **device** runs `react-native-roku run`: it builds, sideloads, launches and confirms
  the app on a Roku (see below). `dev` and `build` install nothing.

## Run on a Roku

1. Turn on developer mode on your Roku and note its IP address and the `rokudev`
   password you set
   ([Roku developer setup](https://developer.roku.com/dev/docs/developer-setup)).
2. Run `ROKU_DEV_PASSWORD=<password> ROKU_HOST=<ip> pnpm run device`. (Or pass
   `--device <ip>`, or set `device.host` in `roku.config.json`. The password is read
   only from the environment.) A Roku has one sideload slot, so this replaces any
   channel you sideloaded before. Add `--reboot` to restart the device first and
   `--logs` to keep printing its console.
3. In the catalog, press Right to skip card 2. Select a route and press Back.

To sideload by hand instead, run `pnpm build`, open the installer's local URL, sign in
as `rokudev` and upload `dist/roku-app.zip`.

The [getting-started guide](https://github.com/react-native-roku/react-native-roku/blob/main/docs/getting-started.md)
covers device debugging, navigation and the full `roku.config.json` options.

The starter uses Inter; keep that font's license when you redistribute it. The browser
preview does not show how the app renders, focuses or performs on a real Roku, so
check on a device.

## Browse the catalog

Set `entry` to `src/Catalog.tsx` in `roku.config.json` and run the same commands. The
example uses a bundled image and 72 routes in a four-column virtualized list. Card 2 is
disabled. Move down past the initial viewport, open a route, then use Back to return to
the same card and scroll offset. Route information opens a modal. Dismiss it to return
focus to the information button. `src/Catalog.tsx` is also the model for two-screen
navigation (see Navigation in the getting-started guide).
