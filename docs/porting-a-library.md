# Add Roku support to an existing React Native library

For a short example with a runnable test, start with
[Add Roku support to your library](add-roku-support.md).

A library can ship bindings declared by native name or `.roku` platform
files alongside its JavaScript. Use the second form when its JavaScript
cannot run, just as a library might ship a separate web implementation.
A companion can supply bindings without a change upstream.

Try one operation through the
ordinary import. If it works, keep a test in your app. If a native call is
missing, keep the library's JavaScript and bind the exact native operation.
Prefer an optional factory in the library when its maintainer opts in.
A Roku maintainer can test that change in a temporary fork and own device
checks separately. Keep an exit plan for the fork. No central registration
or new upstream CI job is required.

Keep the library's public imports and implement the device call. In this walkthrough pressing OK
saves a caption language, reads it back and shows the result on screen.

Use a separate app with the 0.88.4-rc.3 renderer for this walkthrough.
See the [binding contract](library-support.md) for app configuration.

## Check an existing package

With the development CLI on your path, run this in the library directory.
The command is new in this checkout. You can also run it from a renderer clone
with `node bin/react-native-roku.mjs check-library /path/to/library`.

```sh
react-native-roku check-library .
```

The command checks the files declared for native modules, views, startup
code and build plugins. It also lists entry, subpath and file replacements. For each,
try the operation with that replacement disabled and record why it is needed. It runs no library code and needs no app, install step or device. Use
`--json` for a machine-readable report. A missing file or malformed native
declaration fails the check. A possible native call is a hint, even if it
appears only in a mobile variant. Computed names, aliases and dependencies can
hide calls. A clean scan gives no runtime guarantee.

- Try one operation through the usual import. If it works, keep the test.
- If it reaches a missing module, use that exact name in the factory example
  below. Check the actual call first. Several names can be alternatives.
- Check a companion in its own directory. The app build verifies which provider
  it selects and whether its package includes the required files.

### Check the package you will ship

The CLI checks the [binding level](library-support.md#versioned-binding-contract)
and the renderer peer. The JSON report includes `rendererPeer.binding`,
`version`, `range` and `optional`. A missing range is `null`. A mismatch adds
a warning. An unsupported level stops both the check and the app build.

Run this from your library directory after preparing any generated files.
Use the development CLI on your path. The second check catches a binding
that exists locally but was left out of the npm archive.

```sh
react-native-roku check-library .
out=$(mktemp -d)
npm pack --ignore-scripts --pack-destination "$out"
tar -xzf "$out"/*.tgz -C "$out"
react-native-roku check-library "$out/package" --json
```

Use the actual release archive if a packaging script creates the binding.
Verify its imports, behavior and cleanup in a [fresh app](#try-it-in-a-fresh-app).

## How the renderer finds your code

The renderer turns React Native views into a Roku SceneGraph. A library can
also ask for a native service, such as storage, without creating a view.
Here is what happens when the app loads the example below.

1. **Build.** The Roku build reads the installed packages and finds a declaration
   for `RNCaptionPreference`. It registers the matching factory before the app runs.
2. **Import.** The app imports `rn-caption-preference`. Its ordinary JavaScript
   asks React Native for `RNCaptionPreference`. The renderer calls the factory
   once and gives the library the resulting object.
3. **Use.** The user presses OK. The library calls the object's `write` and
   `read` methods. The screen displays the result.

The implementation can live in the library or in a second npm package called
a **companion**. The app uses the same import either way. An upstream release
that preserves this contract can often reuse the same Roku code.

## Find the smallest change

Try your library's usual import in a Roku app and exercise the feature. Check
the library's JavaScript for the following calls. A successful import alone
can miss a native lookup that happens on the first button press.

| What you find                                                                       | What to do                                                                                                                                          |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| JavaScript using supported React Native APIs                                        | Keep the existing package. Test rendering, input and cleanup.                                                                                       |
| `TurboModuleRegistry.getEnforcing("RNExample")`, `get` or `NativeModules.RNExample` | Implement the exact native name and methods with a `nativeModules` factory. Follow the example below.                                               |
| `requireNativeComponent("RNExampleView")` or a codegen native view                  | Register `nativeComponents`. Translate its props, refs, commands and events using [the view example](#supplying-a-native-view).                     |
| A file imports a mobile-only SDK or accesses `window` on load                       | Isolate the platform code in a `.roku.ts` or `.roku.tsx` file, or use a [file replacement](library-support.md#one-companion-for-several-libraries). |
| The feature requires missing hardware or a service Roku cannot provide              | Expose a capability check or reject the operation through the library's documented error path. Never return a fabricated success.                   |

Roku cannot run a library's Kotlin, Swift or Objective-C code. Read the native
implementation to learn the contract, including missing values, errors,
events and cleanup. Map it to [the available platform services](#what-platform-offers).
A library that uses a synchronous getter needs a deliberate design if Roku
can only provide that value asynchronously.

## Try a single platform file

Suppose your library already imports `./picker` and exposes a capability check.
Its `picker.js` loads a phone SDK. Keep the shared entry and all callers. If
every TV needs the same behavior, ship `picker.tv.js`. If only Roku differs,
ship the following sibling instead.

**`picker.roku.js`**

```js
export function canPick() {
  return false;
}

export async function pick() {
  throw Object.assign(new Error("Picking documents is unavailable"), { code: "ERR_UNAVAILABLE" });
}
```

Use your library's own unavailable result or error. For an extensionless
relative import, Roku tries the Roku file, then the TV file, then the plain
file by default. Include the sibling in your published package and make sure
your build preserves the relative import. A prebundled phone implementation
cannot switch files later. This approach needs no Roku dependency, manifest
field, companion or separate release. Test the public import, the capability
check and a direct call to the unavailable operation.

## Maintaining support as the library changes

Keep the ordinary public import. The library can continue shipping JavaScript
features on its usual schedule. Start by running the operation in a clean app.
Check which implementation the bundler selected and what happens on the
first use, on failure and after unmount.

| What changed                                                     | Who needs to act?                                                                                                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| JavaScript reuses existing React Native APIs and native calls    | Run the relevant tests. When the operation passes, no Roku change is needed.                                                                     |
| A feature needs a new native command or event                    | The owner of the Roku factory or view checks the payload, timing, errors and cleanup. If the feature is optional, report when it is unavailable. |
| A standard React Native call fails without the library installed | Give the renderer a small reproduction using React Native alone.                                                                                 |
| The app needs a different screen, focus order or fallback        | Keep that decision in the app. Expose the capability or event the app needs.                                                                     |

For the caption example below, adding a menu of languages uses the same
`write` and `read` calls. A reset button can use `write(null)`. The factory
stays unchanged. If the library starts listening for system caption changes,
that is a new device contract. Check whether the device supplies the event,
test subscription and disposal, and report when it is unavailable.

### Moving a factory into the original library

A companion can supply the factory while the library stays unchanged. If
you take over that factory, ship its declaration and agree on who tests it.
Keep Roku dependencies optional for mobile users. Verify an ordinary Android
and iOS import without the renderer installed.

Test the new package with the existing companion installed. The library's
own declaration now takes priority. Keep the other registrations. Check both bundlers
and verify that one provider handles the call. For stored data, read a value
written by the old version and try restoring the previous packages and
configuration. Keep that working set available while consumers migrate.

## Save a caption preference

Use an empty scratch directory. Create `library/` and, for option B,
`companion/`. The CLI will create `app/` later. The
example package name is local. It saves a preference for this channel and
does not change system captions. Choose **one** way to supply the module.

- **For a library you maintain**, [ship the factory in your package](#option-a-ship-the-factory-in-your-library)
  with an optional renderer peer. Keep mobile installs unchanged.
- **For an independent implementation**, use a [companion package](#option-b-create-a-companion-package).
  Its maintainer tests the binding against the installed library.

### The existing library API

Here is the entire example library. In your library, locate the equivalent
code. The lookup string `RNCaptionPreference` is the native name. The app
imports `rn-caption-preference`, which is the npm name.

**`library/index.ts`**

```ts
import { TurboModuleRegistry } from "react-native";

interface CaptionPreference {
  read(): Promise<string | null>;
  write(language: string | null): Promise<void>;
}

const native = TurboModuleRegistry.getEnforcing("RNCaptionPreference") as CaptionPreference;
export const readLanguage = () => native.read();
export const saveLanguage = (language: string | null) => native.write(language);
```

### Implement the native name

Put this file under `library/` for option A or `companion/` for option B.

**`roku/RNCaptionPreference.ts`**

```ts
import type { RokuPlatform } from "react-native-roku/native";

export default function createCaptionPreference(platform: RokuPlatform) {
  const store = platform.storage("rn-caption-preference");
  return {
    read: () => store.read("language"),
    write: (language: string | null) => store.write("language", language),
  };
}
```

Keep the factory safe to run during import. Here,
only the methods touch storage. A missing preference reads as `null`,
writing `null` removes it, and a storage failure rejects the caller's promise.

### Option A. Ship the factory in your library

**`library/package.json`**

```json
{
  "name": "rn-caption-preference",
  "version": "1.0.0",
  "main": "./index.ts",
  "files": ["index.ts", "roku"],
  "peerDependencies": { "react-native-roku": "^0.88.4-rc.2" },
  "peerDependenciesMeta": { "react-native-roku": { "optional": true } },
  "react-native-roku": {
    "binding": 1,
    "nativeModules": { "RNCaptionPreference": "./roku/RNCaptionPreference.ts" }
  }
}
```

For an existing package, merge the Roku fields into the current manifest.
Preserve its entry points, peers, native sources and existing `files` list.
If the package already includes everything by default, check its ignore rules
before adding a restrictive `files` list. Skip option B.

### Option B. Create a companion package

Leave the upstream package unchanged. For this exercise, use the following
manifest **instead of option A** in `library/package.json`. Keep `index.ts`
as written above. With a real dependency, use the installed upstream release.

**`library/package.json` (companion example)**

```json
{
  "name": "rn-caption-preference",
  "version": "1.0.0",
  "main": "./index.ts",
  "files": ["index.ts"]
}
```

Place the factory under `companion/roku/`. The key inside `libraries` must
match the target's import name. The path resolves inside the companion.

**`companion/package.json`**

```json
{
  "name": "rn-caption-preference-roku",
  "version": "1.0.0",
  "files": ["roku"],
  "peerDependencies": {
    "rn-caption-preference": "~1.0.0",
    "react-native-roku": "^0.88.4-rc.2"
  },
  "peerDependenciesMeta": {
    "rn-caption-preference": { "optional": true },
    "react-native-roku": { "optional": true }
  },
  "react-native-roku": {
    "binding": 1,
    "libraries": {
      "rn-caption-preference": {
        "nativeModules": { "RNCaptionPreference": "./roku/RNCaptionPreference.ts" }
      }
    }
  }
}
```

One companion can have several `libraries` entries. A target that isn't
installed contributes no registrations. Use an optional peer for each
target with a tilde range on its tested minor. Retest before updating the range.

## Try it in a fresh app

Use Node 24.18.1 or later with npm. Start in your scratch directory. For
an unpublished build, set `ROKU_ARCHIVE` to the absolute path of the
renderer tarball before running this block.

```sh
(cd library && npm pack --ignore-scripts)
if [ -n "${ROKU_ARCHIVE:-}" ]; then
  npx --yes --package="file:$ROKU_ARCHIVE" react-native-roku init app --package="file:$ROKU_ARCHIVE"
else
  npx --yes react-native-roku@0.88.4-rc.3 init app
fi
cd app
npm install ../library/rn-caption-preference-1.0.0.tgz
```

For **option B only**, run these two additional commands from `app/`.

```sh
(cd ../companion && npm pack --ignore-scripts)
npm install ../companion/rn-caption-preference-roku-1.0.0.tgz
```

Install runtime packages in `dependencies`. Discovery ignores development-only
dependencies. This factory needs no build plugin, custom Metro resolver or
manual registration. Set `entry` in the app's `roku.config.json` to
`src/Preference.tsx`, keeping the other settings. Create the screen below.

**`app/src/Preference.tsx`**

```tsx
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { readLanguage, saveLanguage } from "rn-caption-preference";

export default function Preference() {
  const [message, setMessage] = useState("Press OK to save Spanish");
  async function save() {
    try {
      await saveLanguage("es");
      const saved = await readLanguage();
      setMessage(saved === "es" ? "Saved es" : "Read-back failed");
    } catch {
      setMessage("Storage unavailable");
    }
  }
  return (
    <View style={{ padding: 80 }}>
      <Pressable
        nativeID="save-language"
        hasTVPreferredFocus
        onPress={save}
        style={({ focused }) => ({ padding: 24, backgroundColor: focused ? "#245fc4" : "#333" })}
      >
        <Text style={{ fontSize: 36, color: "white" }}>{message}</Text>
      </Pressable>
    </View>
  );
}
```

Run `npm run typecheck`, then `npm run dev`. Press Enter on the highlighted button.
The default browser preview supplies no device storage, so
expect **Storage unavailable**. This exercises the error path. A missing
registration would fail earlier when the library calls `getEnforcing`.

Stop the preview and run `npm run build` to check channel packaging. On a host
with storage, press OK and expect **Saved es**. The renderer repository's
`build/libraryGuide.test.mjs` uses an in-memory storage service to exercise
this path without a device.
Test on a physical Roku before claiming device support. To check persistence,
read the saved value on the next launch **before** writing it again.

## When the JavaScript entry itself needs to change

Keep the library's own JavaScript whenever it runs, including a working
fallback. A crash or an out-of-memory exit on a Streaming Stick counts as
a failure. Isolate the failing import or behavior and try a smaller fix
before replacing a file, subpath or entry. Record the failure and why a
smaller fix could not address it. Prefer one file to an entire entry.

Measure and report launch and memory costs. A slow launch, large bundle
or high memory use alone never justifies replacing third-party JavaScript.
Performance fixes for a library belong in that library.

For example, this field goes in a companion's manifest.

```json
{
  "react-native-roku": {
    "binding": 1,
    "libraries": {
      "example-ui": {
        "entry": "./roku/index.ts",
        "subpaths": { "icons": "./roku/icons.ts" }
      }
    }
  }
}
```

An app importing `example-ui/icons` now reaches the companion's icons file.
Unlisted subpaths keep their usual resolution. Avoid importing the replaced
root from its own replacement. That creates a cycle. Keep alternate types
in the Roku TypeScript configuration and test the ordinary configuration too.

List the companion in the app's dependencies. A build hook also requires
selecting its package in `buildPlugins`. Review the
[access rules](library-support.md#review-library-access) before enabling one.

### How this works for a video library

Keep the standard `react-native-video` import. The development companion
provides the `RCTVideo` view and `VideoManager` module. Video continues to
process props, translate events and expose its standard ref methods.

An app can observe the underlying Video node with
[`SceneVideoObserver`](compatibility.md#observing-a-video-view) from
`react-native-roku/primitives`. Keep native details off the library's props
and ref. A loader that depends on imperative source changes belongs to the
app. Test replacement, seeking, events and disposal before a device run.

## Troubleshoot and ship

| Symptom                                 | First check                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| A required native module is missing     | Match the lookup string, including case. Check the packed files and the app's runtime dependencies.                                   |
| Two providers claim the same name       | Check the selected factory. Remove duplicate claims by two libraries or two companions.                                               |
| The build reports unapproved access     | Review the provider, version and requested access. Limit transitive approval to the reviewed range.                                   |
| TypeScript passes but pressing OK fails | Exercise the real method, its rejection path and any device requirements. Check the active implementation in both bundlers.           |
| A dependency update breaks an adapter   | Compare the old and new native names, methods, events and exported subpaths. Restore the last working lockfile while you investigate. |

Before release, inspect `npm pack --dry-run`, test the packed library in a
fresh app, and exercise your supported upstream versions. Test both Metro
and esbuild if you advertise both. Keep regression tests for missing data,
errors, listener cleanup and unsupported operations. Document which versions,
hosts and devices you actually tested. Check that existing Android and iOS
consumers can still import the package without installing the Roku renderer.

## What `platform` offers

These are the capabilities:

- `storage(section)` returns `{ keys(), read(key), write(key, value) }` over
  the channel's persistent storage in a section you name. Values are strings,
  and `write(key, null)` removes the key. `keys()` rejects with
  `C21_STORAGE_HOST` when the host cannot list keys. Only plain sections can
  fall back to the synchronous registry when the host lacks asynchronous listing.

  For a synchronous API, read `section.sync` inside the library method.
  It is `undefined` before a host mounts, on hosts without synchronous
  storage and for the reserved `secure` section. When present, `sync.keys()`
  returns a string array and `sync.read(key)` returns a string or `null`
  immediately. Both APIs use the same section and keys. Await an asynchronous
  write before reading its result synchronously.

  `sync.write(key, value)` changes the value immediately or throws if the
  registry refuses it. Passing `null` removes the key. Handle the returned
  promise even when the library's public API returns immediately. It resolves
  when the device confirms persistence. It rejects if the flush fails,
  the value cannot be read back or the key already holds a different value.
  Confirmation uses the host that accepted the write, even if a new host
  mounts before the promise settles. Later calls use the new host.

  The registry can flush several edits together. If you write `"draft"`
  and then `"final"` to the same key before that flush, the first promise
  rejects with `C21_STORAGE_FLUSH` even when the second succeeds. Edits to
  other keys can still succeed. Serialize writes to the same key when each
  value must persist. A failed asynchronous write can roll back an
  overlapping synchronous edit. Keep secrets and credentials out of plain
  storage.

- `viewHandle(root, methods)` makes the ref handle of a native view. See
  [Supplying a native view](#supplying-a-native-view).

- `appManifest` is the app's evaluated Expo or app config (`app.json`,
  `app.config.js`) as an object, or `null` when the app has none. The build
  includes the config only when the package that reads it says so with
  `"appManifest": true` in its declaration (in its section, for a companion),
  so an app whose libraries never read it carries none of it. Without that key
  the value is `null` and a development build warns once. The config is parsed
  on first use.

- `linking` is `{ current(), subscribe(listener) }`. `current()` returns the
  link that opened the channel, or the latest link after it, as a string, or
  `null`. It is `null` until the first screen is mounted, which is after
  `setup` runs. `subscribe(listener)` calls `listener(url)` for each later link
  (also before the first screen is mounted) and returns the function that stops
  it.

- `launch` is `{ hold(), release() }`: the way a splash screen keeps Roku's
  launch-complete signal back until the app is ready. `hold()` has no effect
  once the signal has gone. `release()` lets it go as soon as the first screen
  is committed.

- `fonts` is `{ registerPackaged(family, face), has(family) }` over the fonts the
  channel packaged when it was built (`roku.config.json` "fonts").
  `registerPackaged` makes the packaged font `face` answer to `family`. `has`
  says whether a family or face of that name was packaged. Both need the first
  screen to be mounted: before that `registerPackaged` does nothing and `has`
  is `false`, so use them when a method is called, not in `setup`.

### Public primitives

- `react-native-roku/motion` exposes the frame clock, reactive values,
  timing curves and subscriptions shared with core Animated.
- `react-native-roku/primitives` exposes host and element hooks, native styles,
  linking and launch lifetime operations. Diagnose unsupported features with
  the supplied warning helpers.
- `react-native-roku/drawing` exposes vector shapes, atlas keys and the
  dynamic raster path. Keep package-specific components and props in the library.
- `react-native-roku/primitives` also exports `SceneGraphVideo` and its
  `SceneGraphVideoRef` type, `LinearGradient`, `getRandomBytes`,
  `getRandomValues`, `randomUUID`, `digest` and `digestStringAsync`.
  Import only the operations your binding uses.

## Supplying a native view

Many libraries draw with a native view they ask for by name, for example
`requireNativeComponent("RCTVideo")`. A library can supply that view in the same
way as a module: with a Roku file whose component draws the view out of what Roku
has.

### Declare the view

Add `nativeComponents` next to, or instead of, `nativeModules`. The keys are
native component names; each value is a file inside the package, starting with
`./`:

```json
{
  "name": "some-library",
  "react-native-roku": {
    "binding": 1,
    "nativeModules": { "RNSomeModule": "./roku/RNSomeModule.ts" },
    "nativeComponents": { "RCTSomeView": "./roku/RCTSomeView.tsx" }
  }
}
```

A module and a view may share a name,
because they are looked up in separate tables. Two installed libraries that
declare the same view name stop the build, and the message names both. Calling
`registerNativeComponent` twice with one name throws `C03_NATIVE_REGISTRY`.

### Write the file

The file's default export is a function that receives the platform and returns
the component. The platform calls it once, the first time the name is looked up,
and keeps the result. The component receives the props the library passes, and
the ref:

```tsx
import { forwardRef, useImperativeHandle, useRef } from "react";
import { View, type NativeViewHandle } from "react-native";
import type { RokuPlatform } from "react-native-roku/native";

export default function createView(platform: RokuPlatform) {
  return forwardRef<object, { label?: string }>(function SomeView(props, ref) {
    const root = useRef<NativeViewHandle>(null);
    useImperativeHandle(
      ref,
      () =>
        platform.viewHandle(root, {
          setNativeProps(next: Record<string, unknown>) {
            // Apply the props your view understands.
          },
        }),
      [],
    );
    return <View ref={root} />;
  });
}
```

The name is found by `requireNativeComponent(name)` from `react-native` and from
`react-native/Libraries/ReactNative/requireNativeComponent`, by
`codegenNativeComponent(name)` from `react-native` and from
`react-native/Libraries/Utilities/codegenNativeComponent`, and by
`NativeComponentRegistry.get(name, ...)`. The library gets back the component
your function returned. A name nobody registered behaves as it did before: the
view draws its children and says once in development that it has no Roku view
manager.

### The ref handle

`platform.viewHandle(root, methods)` makes the handle that `useImperativeHandle`
gives the library. `root` is a ref to the `View` your component renders as its
outermost view. The handle:

- has the same node handle as that view, so `findNodeHandle(handle)` returns the
  view's number while the view is mounted and `null` otherwise;
- has the view's `measure`, `measureInWindow`, `measureLayout`, `requestTVFocus`
  and `focus`, which do nothing when the view is not mounted (a measure callback
  is then not called) and never throw;
- has your own `methods`, which win over the view's. Pass your own
  `setNativeProps` there when the library's JavaScript sends props that way.

### Events and commands

An event is a callback prop that your component calls with a `{ nativeEvent }`
object, as the native view would send it:

```tsx
props.onProgress?.({ nativeEvent: { currentTime: 12.5 } });
```

A command the library sends through `UIManager` or a `codegenNativeCommands`
helper still has no native view to receive it. Give your component's handle a
method for each one the library's JavaScript calls on its ref instead.

### What the file may import

Use `react`, `react-native` and the [stable binding imports](library-support.md#binding-imports).
For example, import `RokuPlatform` from `react-native-roku/native`. Keep
Android and iOS code out of the Roku bundle.
