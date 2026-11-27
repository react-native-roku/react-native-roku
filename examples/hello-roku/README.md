# Hello Roku

A small [react-native-roku](https://github.com/react-native-roku/react-native-roku)
app: a normal React component in `src/App.tsx`, configured by `roku.config.json`.
It needs Node 24.18.1 and pnpm 11.23.0 (see `.node-version` and `package.json`).

## Scripts

```sh
pnpm install        # install dependencies
pnpm run doctor     # check Node, pnpm, tools, dependencies and roku.config.json
pnpm typecheck      # type-check src/ with TypeScript
pnpm dev            # start the browser preview
pnpm build          # build dist/roku-app.zip for a Roku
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

Neither command installs anything on a device.

## Run on a Roku

1. Turn on developer mode on your Roku and note the installer's local URL
   ([Roku developer setup](https://developer.roku.com/dev/docs/developer-setup)).
2. Run `pnpm build`.
3. Open the installer URL, sign in as `rokudev` with the password you set, and upload
   `dist/roku-app.zip`. A Roku has one sideload slot, so this replaces any channel you
   sideloaded before.
4. Launch the channel and press Select on the counter; it should increment once.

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
