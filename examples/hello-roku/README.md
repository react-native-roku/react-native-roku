# Hello Roku

A small [react-native-roku](https://github.com/react-native-roku/react-native-roku)
app. Open the file named by `entry` in `roku.config.json`. Running `init`
without `--template` selects `src/Catalog.tsx`. Try `src/App.tsx` for a
counter, `src/Settings.tsx` for a profile
form or `src/Stream.tsx` for a [video example](https://github.com/react-native-roku/react-native-roku/blob/main/docs/examples.md).

Use macOS or Linux with Node 24.18.1 and pnpm 11.23.0. Windows fails
the host check. Put `zip`, `unzip` and `tar` on your path. Install Chrome
or Chromium and set `ROKU_TEST_CHROMIUM` to the executable if the tools
cannot find it.

## Scripts

```sh
pnpm install        # install dependencies
pnpm run doctor     # check Node, pnpm, tools, dependencies and roku.config.json
pnpm typecheck      # type-check src/ with TypeScript
pnpm dev            # start the browser preview
pnpm build          # build dist/roku-app.zip for a Roku
pnpm run device     # build, sideload and launch on a Roku in developer mode
```

Use `pnpm run doctor` to select the project script. Check its output
before starting the preview or connecting a device.

### Preview changes

`pnpm dev` prints the Canvas preview URL, usually <http://127.0.0.1:9389>.
Set `ROKU_DEV_PORT` or `dev.port` in `roku.config.json` to change the port.
Restart the preview after changing the port. Save a file under `src/` to
rebuild. The default esbuild preview reloads the page and resets local
state. A development Metro preview can keep state across component edits.
If you see an error overlay over an old screen, open `/__roku/status`
on the preview URL and check the latest build's `state` and `error`.

### Build a ZIP

`pnpm build` writes `dist/roku-app.zip`. The build regenerates the Scene,
Main and native files in `.roku/`. Edit your component or `roku.config.json`
to keep changes. Use `pnpm build --profile=development` to write
`dist/roku-app-development.zip` with development React for debugging.

## Run on a Roku

Turn on [developer mode](https://developer.roku.com/dev/docs/developer-setup)
and note the device address and the `rokudev` password you set.
`pnpm run device` builds, sideloads, launches and checks the app. A Roku
has one sideload slot. **This replaces any previously sideloaded channel.**

In Bash, use a hidden password prompt. The parentheses limit the exported
values to this run.

```bash
(
  read -r -p 'Device address: ' ROKU_HOST || exit 1
  test -n "$ROKU_HOST" || exit 1
  read -rs -p 'Developer password: ' ROKU_DEV_PASSWORD || exit 1
  echo
  export ROKU_HOST ROKU_DEV_PASSWORD
  pnpm run device
)
```

The address can also come from `--device` or `device.host` in
`roku.config.json`. The password comes only from the environment.
Add `--logs` to follow the console or `--reboot` to restart the device first.

To sideload by hand instead, run `pnpm build`, open the installer's local URL, sign in
as `rokudev` and upload `dist/roku-app.zip`.

The [getting-started guide](https://github.com/react-native-roku/react-native-roku/blob/main/docs/getting-started.md)
covers device debugging, navigation and the full `roku.config.json` options.

The starter uses Inter; keep that font's license when you redistribute it. The browser
preview does not show how the app renders, focuses or performs on a real Roku, so
check on a device.

## Browse the catalog

Set `entry` to `src/Catalog.tsx` in `roku.config.json`. The example uses a
bundled image and 72 routes in a four-column virtualized list. In the
browser preview, use the arrow keys, Enter for Select and Escape for Back.

1. Start on the first card. Press Right and check that the counter reads
   `3 of 72`. The second card is disabled.
2. Press Right again, then Down seven times. Check for `32 of 72`.
   Note the highlighted card's position on the screen.
3. Press Select to open **Mountain route 32**. Select **Route information**
   to open **Route 32**. Press Back once to dismiss the dialog and check
   that the information button has focus again.
4. Press Back again. Check for `32 of 72` and the same card position.
   The example saves the selected card and scroll offset together.

## Check the screen reader

With the device screen reader on, compare cards 3 and 10. They have
the same long title. Each card's accessibility label starts with its
position so you can tell them apart even when the title wraps. After
returning from a detail screen, compare the spoken position with the
counter above the grid.

Switch `entry` to `src/App.tsx` and rebuild. The counter button has a
fixed label, **Increase count**, and a numeric accessibility value.
Press Select twice. Check that the displayed count reaches 2 and that
the spoken value follows it. Verify speech on a Roku.

## Try a form or the video player

- In `src/Settings.tsx` choose Edit profile, then Select on the name
  field. Cancel the keyboard to discard live edits. Submit a name to
  update the draft, then check the name on the Save button. Blank
  names offer **Save as Guest**. Saving lasts for this session. Back
  from the form discards the draft.
- In `src/Stream.tsx` the episode list works offline. Set `origin` to a
  reachable [test server](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/examples.md#play-a-local-clip)
  and rebuild to try playback. The clock and rewind button wait for a
  reported position. Press Play/Pause while another control has focus
  to test the shortcut. Back returns to the episode you selected.
