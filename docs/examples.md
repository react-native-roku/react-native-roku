# React Native examples for Roku TV apps

[Walk through the catalog](https://react-native-roku.dev/examples/roku-tv-app/) · [Handle D-pad navigation](https://react-native-roku.dev/docs/navigation/) · [Test video playback](https://react-native-roku.dev/docs/video/)

For a single control, start with the [component reference](components/README.md).

[Create the app](getting-started.md#create-and-run) and change `entry`
in `roku.config.json` to try each screen. Both 0.88.3 and the preview
copy all four screens. The `--template` option chooses which one opens
first. For example, `init demo --template=stream` opens the episode list.

The source links and the keyboard cancellation and playback checks
below describe this checkout. For the updated controls use a
[matching archive](getting-started.md#test-a-specific-archive) or the
checkout steps below. The [0.88.3 starter](https://github.com/react-native-roku/react-native-roku/tree/v0.88.3/examples/hello-roku)
has earlier versions of the form and player.

| Entry              | Source                                            | Try this with a remote                                                                                                                               |
| ------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/Catalog.tsx`  | [Catalog](../examples/hello-roku/src/Catalog.tsx) | Move Right from card 1. Card 2 is disabled. On card 32 open the detail screen, open the dialog and press Back twice. Verify card 32 still has focus. |
| `src/App.tsx`      | [Counter](../examples/hello-roku/src/App.tsx)     | Select twice and check the count and font samples.                                                                                                   |
| `src/Settings.tsx` | [Form](../examples/hello-roku/src/Settings.tsx)   | Change the profile with the device keyboard. Cancel an edit, then save one. Changes last for this session.                                           |
| `src/Stream.tsx`   | [Episodes](../examples/hello-roku/src/Stream.tsx) | Pick an episode, pause, resume, seek back and press Back to restore the episode selection.                                                           |

## Try the examples from a checkout

On macOS or Linux with Node 24.18.1 and pnpm 11.23.0, run the following
commands from the repository root. Keep the archive beside the generated app.

```sh
pnpm install --frozen-lockfile
work="$(mktemp -d)"
pnpm pack --out "$work/runtime.tgz"
node bin/react-native-roku.mjs init "$work/demo" --template=stream --package=file:../runtime.tgz
cd "$work/demo"
pnpm install
pnpm run doctor
pnpm typecheck
pnpm dev
```

### Restore a scrolled grid

Switch the demo's `entry` from `src/Stream.tsx` to `src/Catalog.tsx`.
Follow the [catalog walkthrough](../examples/hello-roku/README.md#browse-the-catalog)
through both Back presses. Check the highlighted card **and** its position.
If card 32 returns at the top, check the saved offset and the
[FlatList row calculation](components/FlatList.md).

Then go Up seven times and Left twice to return to card 1. Press Right
twice and Down three times. Pause at `16 of 72`. Watch for focus jumping
back to card 32 as the list mounts more rows. The grid clears its initial
focus request once the target receives focus. The [device replay](../benchmarks/catalog/README.md#preferred-focus-after-row-remount)
can also check that card 32 actually left the mounted window and returned
while card 16 kept focus.

### Edit a profile

Set `entry` to `src/Settings.tsx`. Select Edit profile, then Select
again to open the keyboard. The highlighted
[Pressable](components/Pressable.md) takes remote focus and opens the
[TextInput](components/TextInput.md) through its ref. The field has
`focusable={false}` so there is only one stop on the way to Save.

- In the browser preview, press Enter on the field. Replace `Guest`
  with a name and choose **Cancel** in the keyboard dialog. The form
  should stay open and show `Guest`. While the dialog is open, the
  browser editor handles input and preview remote keys are suspended.
- Submit `Lake`, reopen the keyboard and cancel a second edit. Check
  that the field still says `Lake` and the button says **Save as Lake**.
- Press Back in the form. The original profile should still be on
  screen. Repeat the edit and choose Save to keep it for this session.
  The button shows the name after trimming spaces. Submitting only
  spaces offers **Save as Guest**. Cancel to keep the previous name.

The [form state](../examples/hello-roku/src/profile.ts) tracks the
saved name, the last keyboard submission and the text being edited.
The [TextInput](components/TextInput.md) can send `onBlur` after both
submission and cancellation. The reducer copies the last submission
back into the field on blur. This leaves **Cancel** in the form free
to discard the entire draft, including a name submitted with **OK**.

### Play a local clip

Set `entry` to `src/Stream.tsx`. The episode list opens offline. To enable playback, use the
[media generator](../benchmarks/media/README.md) from a second terminal in
the repository root. It needs FFmpeg with `drawtext` and `libx264`,
and either Menlo on macOS or DejaVu Sans Mono on Linux. Use a fresh
directory for the clip. The generator overwrites its output files.

```sh
clips=$(mktemp -d) && benchmarks/media/generate.sh "$clips"
```

Leave that terminal open. Save the next command for step 2 below.
Run it in the same shell on a trusted LAN. Replace `192.0.2.10` with the LAN
address of the **computer** running the server. The server makes the
files under `--dir` available over HTTP.

```sh
node benchmarks/media/serve.mjs --dir="${clips:?Generate the clip first}" --host=192.0.2.10 --port=8099
```

In step 2, set `origin` in `src/Stream.tsx` to the same address with the scheme
and port, for example `"http://192.0.2.10:8099"`. Omit the trailing slash.
Both episodes use the same 60-second clip with a time display burned
into the picture. Run the app on a
[development device](getting-started.md#sideload-and-debug-on-a-roku).
Use the [transport controls](../examples/hello-roku/src/transport.ts)
to compare what the app requested with what the player reported.

1. Open the episode list with `origin` empty. Select an episode and check
   that the setup instructions and Episodes button are available. Back
   should return to the selected episode.
2. Set `origin` and rebuild. Start a clip with the server stopped. Once
   the player reports an error, start the server and select Retry.
   If playback stays pending, go Back, start the server and reopen the clip.
   An HTTP error can add a reminder to check the address and clip
   path. The action should remain Retry as details arrive.
3. Watch for the first reported position. Until then, the app clock and
   Back 10 s control stay hidden. Choose Pause. The button should
   change to Resume. Wait for the state label to report `paused`.
   Choose Resume and wait for `playing` before testing the shortcut.
4. Move focus to Episodes without selecting it. Press and hold Play/Pause.
   Check for one toggle. Release, then press again to resume. The
   [key handler](../examples/hello-roku/src/Stream.tsx) responds only
   to the first `playPause` down event. It leaves Retry and Replay to
   the on-screen controls. Use the remote for this test. The default
   preview maps Enter to Select and has no Play/Pause key.
5. Select Back 10 s during playback. Check the next position on screen.
   Finish the clip and select Replay. A new attempt clears the old clock.
   If the player refuses a control, check that **Retry** and **Episodes**
   are still available. Playback may continue in the previous state.

The starter sends Pause and Resume through the video ref from both Select
and the remote shortcut. A mounted player can throw during the call.
The starter catches it there, just as it does for a seek. It also listens
to `onError` for deferred failures. Retry mounts a fresh player. Use Back
to leave without retrying.

Check requests in the server terminal if the picture never appears.

- **Across the ridge** uses `/hls/index.m3u8` and segments such as
  `/hls/seg_000.ts`. A `404` means the requested file is missing.
  Check that `--dir` points to the directory containing `hls/`.
- **The valley below** uses `/clip.mp4`. A `206` response is normal
  for a byte range. A successful response alone cannot confirm decoding.
- **No requests.** Check the address and port in the installed build
  and whether the TV can reach the computer. On the TV, `localhost`
  would refer to the TV itself.

Stop the server with Ctrl+C after the manual test or leave it running
for the journey below. The preview cannot validate the native media pipeline.
See [SceneGraphVideo](components/SceneGraphVideo.md) for source and seek limits.

### Check playback and Back in the lab

The [episode journey](../examples/stream.journeys.json) uses the streaming
starter with `origin` set. Build it in the generated demo directory with
`pnpm build`. Keep the media server running. Set `demo` to the absolute
path of that demo directory. Run the following from the renderer checkout.

```sh
pnpm lab:device --app="${demo:?}" --zip="$demo/dist/roku-app.zip" \
  --journeys=examples/stream.journeys.json --dry-run
```

The dry run checks the journey file without contacting a TV. For a device
run, follow the [shared device rules](dev-loop.md#rules-for-a-shared-device).
Set `ROKU_HOST` and `ROKU_DEV_PASSWORD` in the environment and point
`ROLLBACK_ZIP` at the currently installed developer channel without
instant resume. This run replaces the channel and restores it afterward.

```sh
pnpm lab:device --app="${demo:?}" --zip="$demo/dist/roku-app.zip" \
  --journeys=examples/stream.journeys.json --rollback="${ROLLBACK_ZIP:?}"
```

The journey selects the HLS episode, waits for playback to advance, presses
Back and checks focus on `episode-0`. It waits for the player to close
before pressing Down and repeating those checks on `episode-1` with MP4.
In [the report](dev-loop.md#reading-the-report), inspect the `hls-stop`
and `mp4-stop` steps under `journeys[].detail`. A successful return to the
episode list alone cannot prove that playback stopped. Check picture,
sound and the time display separately, then stop the server with Ctrl+C.

## Existing Expo app

Start on a clean branch in your Expo project. For React Native 0.88 run
the commands below, substituting your package manager as needed. See
[Expo version matching](getting-started.md#installing-with-expos-react-version)
for other versions. Review the generated files before committing.

```sh
npx --yes react-native-roku@rn-0.88 add
npm install
npm run roku:doctor
npx react-native-roku audit --strict
npm run roku:dev
```

Run `npm run roku:build` after stopping the preview. For a worked routing
example, see [the file-based router](../examples/router-stack).
The [focus scroll](../examples/focus-scroll), [native stack](../examples/native-stack)
and router examples use Expo 57, React 19.2 and react-native-tvos 0.86.
The two stack templates also name the 0.88 renderer and companion candidates.
Use them to study the screens. For a new 0.88 app, start from the
[matching starter](getting-started.md#create-and-run) and review
[library versions](library-support.md) before copying dependencies.

Start with a single path such as list → detail → Back. Check the focused
item, scroll position and modal behavior on a Roku. Audit scans source files,
including examples you kept in the project. Partial support means you need to
check the APIs you use against the reported limits. A successful build cannot
establish device behavior.
