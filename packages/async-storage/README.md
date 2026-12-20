# react-native-roku-async-storage

The Roku half of `@react-native-async-storage/async-storage`. The library's own
JavaScript runs unchanged on Roku through react-native-roku; this package supplies
the one thing Roku does not have, the `RNCAsyncStorage` native module. Values are
kept in the channel's device registry.

Checked against `@react-native-async-storage/async-storage` 2.2.0 (peer range `^2.2.0`),
including the library's own functional test screen.

## Use it

Install the library as usual, then this package next to it. Nothing else: no
import, no change to your code, no change to the library.

```
npm install @react-native-async-storage/async-storage react-native-roku-async-storage
```

react-native-roku finds the package at build time (its `package.json` says which
library it is for) and registers the native module before your code loads.
Other platforms never see this package.

## What is covered

All 6 methods of the library's native module spec (`multiGet`, `multiSet`,
`multiRemove`, `multiMerge`, `getAllKeys`, `clear`): 6 of 6.

## Coming from the built-in AsyncStorage

Apps that used react-native-roku's built-in AsyncStorage keep their stored values
when they add this package. Both use the same registry section and store each
value under its own key, so each reads what the other wrote. This was checked on
a Roku Ultra in both directions.

## What does not work on Roku

- The device registry is small (about 32 KB for a whole channel). A write the
  device refuses is reported through the callback like any other storage error.
- Values are strings in one registry section named `preferences`; `clear()`
  clears that section.
- The library's "delegate" storage option (a custom storage backend used on
  other platforms) is not part of this module; the library's functional tests
  for it are skipped.

## Tests

`node --test roku/*.test.mjs` (Node 24 or newer). The tests read the real
library's spec file, so run them from a folder that has the library installed
(they look in `node_modules` above the current folder and above this package), or
set `ASYNC_STORAGE_DIR` to the library's folder. If the library cannot be found
the tests fail with a message saying so; they never skip.
