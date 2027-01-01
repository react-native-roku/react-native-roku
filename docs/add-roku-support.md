# Add Roku support to your library

Start with your existing public JavaScript. Test the original import, one
operation and its cleanup. A missing native name is a reason to add a factory.
If everything works, there is nothing to ship.

## A stack the remote can navigate

Take `react-native-screens`. Its JavaScript already handles navigation.
It asks for a native view called `RNSScreenStack`. On a TV, push Details
over Home, then press Back. Home should keep its state, and the remote
should reach only the visible screen. That gives us a testable job for
one native view. We can leave the package entry alone.

Add `roku/RNSScreenStack.tsx` in the library package. This is the complete
view used by the companion. It does not implement gestures, native
transition animations or a platform navigation controller.

```tsx
import {
  Children,
  forwardRef,
  isValidElement,
  type ComponentPropsWithoutRef,
  type ComponentRef,
} from "react";
import { View } from "react-native";

// The platform has no navigation controller. Keep covered screens mounted
// for Back, but exclude their content from layout and remote focus.
export default function createScreenStack() {
  return forwardRef<ComponentRef<typeof View>, ComponentPropsWithoutRef<typeof View>>(
    function ScreenStack({ children, style }, ref) {
      const screens = Children.toArray(children).filter(isValidElement);
      return (
        <View ref={ref} style={style}>
          {screens.map((screen, index) => (
            <View
              key={screen.key}
              style={index === screens.length - 1 ? { flex: 1 } : { display: "none" }}
            >
              {screen}
            </View>
          ))}
        </View>
      );
    },
  );
}
```

Merge these fields into the library's `package.json`. If you use a
`files` allowlist, include the `roku` directory. The renderer calls the
default factory when the library requests that exact native name.

```json
{
  "react-native-roku": {
    "binding": 1,
    "nativeComponents": { "RNSScreenStack": "./roku/RNSScreenStack.tsx" }
  }
}
```

## Run the behavior in Node

Use Node 24.18.1. Save this as `roku.test.mjs` in the same package.

```js
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { loadBinding } from "react-native-roku/testing/binding";

test("Back uncovers Home under the same key", () => {
  const { components } = loadBinding();
  const Stack = components.RNSScreenStack();
  // This forwardRef view is a pure function. Inspect its element tree.
  const draw = (...names) =>
    Stack.render(
      {
        children: names.map((key) => createElement("Screen", { key })),
      },
      null,
    ).props.children;
  const [home, details] = draw("home", "details");
  assert.equal(home.props.style.display, "none");
  assert.equal(details.props.style.flex, 1);
  const [back] = draw("home");
  assert.equal(back.key, home.key);
  assert.equal(back.props.style.flex, 1);
  assert.deepEqual(draw(), []);
});
```

Install the tools alongside your library’s React dependency. Use the
repository’s package manager. For a Node-only check in a fresh pnpm
project, skip install scripts if pnpm 11 reports blocked dependency builds.
A device build needs the SDK setup in [Getting started](getting-started.md).

```sh
renderer=/absolute/path/to/renderer.tgz
pnpm add --ignore-scripts -D "react-native-roku@file:$renderer" esbuild@0.28.1
node --test roku.test.mjs
```

`loadBinding(directory)` defaults to the working directory. It compiles and
executes trusted local source. It returns `modules`, `components` and
`warnings`. Each module or component is a factory. Pass a small object with
the platform methods your factory uses, then test a successful call, failure
and cleanup. A host check cannot prove painting, focus or device I/O.

For a module, use `nativeModules` instead of `nativeComponents`. For
example, if the package requests `RNCGeolocation`, map that name to
`"./roku/RNCGeolocation.ts"`. In the test, call
`loadBinding().modules.RNCGeolocation()` to get the native object when
its factory needs no services. Exercise the documented error callback
for an unavailable position and verify that clearing a watch cancels
pending work. This tests the factory directly. A consumer test must
also exercise the public import and platform file selection.

If a library reads preferences synchronously, check
`platform.storage("preferences").sync` when the method runs. Test a host
without it as well as one with it. A synchronous write takes effect at once
or throws, and its promise reports whether the device saved the change.
Test both failures. Use plain storage only for non-secret values. See
[the storage contract](porting-a-library.md#what-platform-offers).

## Choose what to ship

- A **binding** supplies a native module or view under the name the library
  already asks for. Keep public types, option parsing and callbacks upstream.
- A **platform file** fills an existing platform choice. If the library ships
  `Control.ios.tsx` and `Control.android.tsx`, add `Control.roku.tsx` beside
  them. Check that the library's build actually ships that file.
- A **replacement** takes over shared JavaScript. Record the first failing
  operation, look for a missing platform capability, and keep any temporary
  replacement in a companion. An upstream contribution should remove it.

Prefer the [stable binding imports](library-support.md#binding-imports).
Use an optional renderer peer. The explicit `"binding": 1` key requires
0.88.4-rc.1 or later, even if you import no renderer names. For this
example use `>=0.88.4-rc.1 <0.89.0-0` on the React Native 0.88 line.
Raise the lower bound for names or fields introduced in later releases.
Try a clean consumer of the packed library with both esbuild and Metro.
On hardware, push Details, cycle focus, and press Back. Check that Home
keeps its state and regains focus only after Back. Save the model, OS,
versions, output and a picture whenever a view should change.
