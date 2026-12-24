# Add Roku support to your library

Start with your existing public JavaScript. Test the original import, one
operation and its cleanup. A missing native name is a reason to add a factory.
If everything works, there is nothing to ship.

## A ten-line binding

Expo Document Picker handles its options in JavaScript. On Roku there is no
system document chooser. Its smallest honest implementation is a native
module that rejects the operation with the code the app can handle.
Add this file as `roku/ExpoDocumentPicker.ts` in the library package.

```ts
/** Expo owns option handling. Roku has no system document picker. */
export default function createExpoDocumentPicker() {
  return {
    async getDocumentAsync(): Promise<never> {
      throw Object.assign(new Error("Document selection is unavailable on Roku"), {
        code: "ERR_UNAVAILABLE",
      });
    },
  };
}
```

Merge these fields into the library's `package.json`. Include the `roku`
directory in the package's `files` list if it has one.

```json
{
  "react-native-roku": {
    "binding": 1,
    "nativeModules": { "ExpoDocumentPicker": "./roku/ExpoDocumentPicker.ts" }
  }
}
```

## Run the behavior in Node

Use Node 24.18.1 and install the renderer and esbuild as development tools.
Run these commands from the package directory.

```sh
pnpm add -D react-native-roku@0.88.4-rc.1 esbuild@0.28.1
node --test roku.test.mjs
```

Save this as `roku.test.mjs` before running the test.

```js
import assert from "node:assert/strict";
import test from "node:test";
import { loadBinding } from "react-native-roku/testing/binding";

test("document selection reports that no chooser exists", async () => {
  const { modules } = loadBinding();
  const picker = modules.ExpoDocumentPicker();
  await assert.rejects(picker.getDocumentAsync(), { code: "ERR_UNAVAILABLE" });
});
```

`loadBinding(directory)` defaults to the working directory. It compiles and
executes trusted local source. It returns `modules`, `components` and
`warnings`. Each module or component is a factory. Pass a small object with
the platform methods your factory uses, then test a successful call, failure
and cleanup. A host check cannot prove painting, focus or device I/O.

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
Use an optional renderer peer if you import renderer names. Its lower
bound must include the first renderer version that ships every name you use.
Try a clean consumer of the packed library with both esbuild and Metro.
On hardware, verify the same operation and cleanup. Save the model, OS,
versions, output and a picture whenever a view should change.
