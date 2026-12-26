# Architecture

An app imports `View` from `react-native`. The Roku build resolves that
import to [this package’s React Native entry](../src/react-native/index.ts).
React reconciles the tree, Yoga lays it out and the renderer writes to
SceneGraph. Android and iOS code cannot run in the channel.

The renderer supplies the platform. It bundles no third-party library
adapters. An installed library or companion can [register a binding](library-support.md)
for a missing native module or view. The app owns navigation, data,
providers and the choice of which control should receive focus.

## From app to screen

1. **Build the React frontend.** [The CLI](../bin/react-native-roku.mjs)
   reads the command. [The project builder](../build/project.mjs) reads
   `roku.config.json` and generates the entry. It uses esbuild by default
   or Metro with `"bundler": "metro"`. Check [resolution](../build/resolution.mjs)
   for `.roku`, `.tv` and shared files, [the registry](../compatibility/registry.json)
   for React Native aliases and [library declarations](../build/libraryNativeModules.mjs)
   for third-party bindings.
2. **Package the channel.** The SDK compiles its host entry separately
   with Solid JSX. The builder includes the React frontend, fonts, assets
   and [native helpers](../native/manifest.json) in the channel build.
   Change the generator in `build/` or the sources in `native/`, leaving
   `.roku/` and `dist/` for the tools. `build` produces a ZIP. `run` can
   also sideload and launch it. `dev` serves a browser preview.
3. **Start.** [createRokuHost](../src/scene/createRokuHost.ts) connects
   device services, input and the scene to the generated mount function.
   The frontend registers library factories before loading the app.
   In component mode the generated entry registers the default export
   with `AppRegistry`. In registry mode the app registers itself.
   [mountApplication](../src/application/mountApplication.ts) owns the
   root, input and cleanup. A custom host can supply its own
   [application lifetime](getting-started.md#custom-application-lifetime).
4. **Render and lay out.** The default [Direct engine](../src/direct/index.ts)
   implements React’s [host configuration](../src/direct/reconciler.ts).
   [DirectLayout](../src/direct/layout.ts) maintains Yoga nodes. Look in
   [layout](../src/layout/) for font selection, paragraph measurement
   and the vendored Yoga 2.0.1 build. [Scene updates](../src/direct/scene.ts)
   apply committed changes through the scene interface.
5. **Handle the remote.** The SDK host passes keys to the mounted app.
   By default JavaScript decides directional moves. With `"focusEngine": true`
   the host also creates `RNRFocusRouter`, which can use prepared targets
   on the render thread and report the move with the key. This option is
   separate from renderer selection. Trace a focus request through
   [focusRequests](../src/react-native/root/focusRequests.ts) and distinguish
   the requested target from a focus observation. An unhandled Back press
   makes the SDK host request exit.

## SceneGraph and device services

[SceneGraphPort](../src/scene/sceneGraph.types.ts) defines how to create
nodes, set fields, insert and remove children, subscribe and batch writes.
Choose the implementation that can answer your question.

- [RecordingSceneGraph](../src/testing/RecordingSceneGraph.ts) records the
  tree and writes for host tests. Use it to check a field or a subscription.
- [CanvasSceneGraph](../src/testing/CanvasSceneGraph.ts) extends the recording
  implementation for the browser preview. Use it to inspect layout.
- [SdkSceneGraph](../src/scene/SdkSceneGraph.ts) uses the SDK on a Roku.
  Verify actual pixels, remote behavior and playback on a device with a
  build of the same commit. A completed write alone cannot prove any of them.

Other host capabilities travel separately. For example, follow a registry
operation through [DeviceServices](../src/services/DeviceServices.ts)
and [SdkDeviceServices](../src/scene/SdkDeviceServices.ts). A library
factory gets the public [platform services](porting-a-library.md#what-platform-offers)
from [the native module registry](../src/services/nativeModuleRegistry.ts).
Keep package-specific API translation in the library or companion.

## Two renderers

[The build options](../build/performanceOptions.mjs) default to `direct`.
`RNR_ENGINE` takes precedence over `engine` in `roku.config.json`.
[The bundlers choose the entry](../build/nativeRootEngine.mjs) before
collecting dependencies. That explains why reading
[nativeRootEngine.ts](../src/react-native/nativeRootEngine.ts) alone
shows the older implementation. The deprecated `planned` engine uses
[createNativeRoot](../src/react-native/createNativeRoot.ts) and
[SceneRoot](../src/renderer/SceneRoot.ts) to plan writes before applying
them. When reporting a difference, include the engine and bundler.

## Where to change behavior

- For a prop, start with the component in [react-native](../src/react-native/).
  Check the [matrix](compatibility-matrix.md) and [failure policy](failure-policy.md).
  Add a focused test for the operation and its cleanup.
- For an event that reached the app but didn't update its state, check
  [callback warnings](callback-warnings.md) for the dispatch site.
- For paint, see [graphics](../src/graphics/) and [vector](../src/vector/).
  For timing and media events, see [animation](../src/animation/) and
  [media](../src/media/). A submitted command and an observed state are
  separate events.
- For version changes, start with [the toolchain](../config/toolchain.json)
  and [versioning](versioning.md). Update the source of generated files.
  `pnpm compat:docs` writes the compatibility tables and
  [derive-yoga](../scripts/derive-yoga.mjs) generates the inlined Yoga code.
- Follow the [dev loop](dev-loop.md) to reproduce a problem in the
  [reference app](../examples/tv-reference/). Then check the actual
  archive in [independent consumers](qualification.md). See the
  [SDK beta limits](roku-certification.md) before planning distribution.
