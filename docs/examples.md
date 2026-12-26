# Build a TV screen

For a single control, start with the [component reference](components/README.md).

The published 0.88.1 and 0.88.2-rc.2 packages include the catalog and counter.
[Create the app](getting-started.md#create-and-run), set `entry` in
`roku.config.json` to the file below and save. The 0.88.2 starter also
includes the streaming and form examples and adds `init demo --template=stream`.
The template option selects the initial screen. All examples stay editable.

| Entry              | Source                                            | Try this with a remote                                                                                                                               |
| ------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/Catalog.tsx`  | [Catalog](../examples/hello-roku/src/Catalog.tsx) | Move Right from card 1. Card 2 is disabled. On card 32 open the detail screen, open the dialog and press Back twice. Verify card 32 still has focus. |
| `src/App.tsx`      | [Counter](../examples/hello-roku/src/App.tsx)     | Select twice and check the count and font samples.                                                                                                   |
| `src/Settings.tsx` | [Form](../examples/hello-roku/src/Settings.tsx)   | Change the profile with the device keyboard. Cancel an edit, then save one. Changes last for this session.                                           |
| `src/Stream.tsx`   | [Episodes](../examples/hello-roku/src/Stream.tsx) | Pick an episode, pause, resume, seek back and press Back to restore the episode selection.                                                           |

## Try the examples from a checkout

In a clean checkout with Node 24.18.1 and pnpm 11.23.0, run the following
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

### Play a local clip

The episode list opens offline. To enable playback, use the
[media generator](../benchmarks/media/README.md) from a second terminal in
the repository root. It needs FFmpeg. Start the server on a trusted LAN.

```sh
benchmarks/media/generate.sh
node benchmarks/media/serve.mjs
```

Set `origin` in `src/Stream.tsx` to the server's LAN URL including port 8099,
without a trailing slash. The TV needs to reach that address. Both episodes use
the same synthetic clip, one as HLS and one as MP4. Run the app on a
[development device](getting-started.md#sideload-and-debug-on-a-roku).
Try launching with the server stopped, start the server and select Retry.
Stop the server after the test. The preview cannot validate the native media pipeline.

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
