# react-native-roku-video

The Roku half of `react-native-video`. The library's own JavaScript (`Video`, its
ref, its events) runs unchanged on Roku through react-native-roku; this package
supplies the library's two native pieces, the `RCTVideo` view and the `VideoManager`
module, on top of a Roku Video node.

Checked against `react-native-video` 6.20.x (peer range `~6.20.0`).

## Use it

Install the library as usual, then this package next to it. Nothing else: no
import, no change to your code, no change to the library.

```
npm install react-native-video react-native-roku-video
```

react-native-roku finds the package at build time (its `package.json` says which
library it is for) and registers the view and module before your code loads.
Other platforms never see this package.

## What is covered

Every native prop, `src` field, event and command in the library's two spec files
is classified in `roku/coverage.ts`, and a test fails when a new upstream name is
not classified. The numbers for 6.20.0:

|                 | works | partial | not on Roku | total |
| --------------- | ----- | ------- | ----------- | ----- |
| props           | 5     | 7       | 30          | 42    |
| fields of `src` | 4     | 0       | 17          | 21    |
| events          | 10    | 3       | 18          | 31    |
| commands        | 3     | 2       | 6           | 11    |
| all             | 22    | 12      | 71          | 105   |

Playing HLS, DASH, MP4, MKV and Smooth Streaming from a URL (with request
headers and a start position), pause, resume, seek, mute, repeat, audio track
choice, progress, load, seek, end, buffer, error and playback-state events, and
`getCurrentPosition` all work.

## What does not work on Roku

The long tail has two parts. Some features have no Roku counterpart: picture in
picture, a separate full screen, playback speed other than 0 or 1, a volume level
other than muted or full, and video track choice. Others exist on Roku and are not
mapped by this package yet: DRM, ads, side-loaded subtitles, bitrate caps, and
bandwidth and timed-metadata events. An unsupported prop or command does nothing
and says so once in the log; a source that cannot play (DRM, an unknown format, a
bad address) is reported through `onError`. The full list with a reason for each
entry is `roku/coverage.ts`.

## Tests

`node --test roku/*.test.mjs` (Node 24 or newer). The coverage and command tests
read the real library's spec files, so run them from a folder that has
`react-native-video` installed (they look in `node_modules` above the current
folder and above this package), or set `REACT_NATIVE_VIDEO_DIR` to the library's
folder. If the library cannot be found the tests fail with a message saying so;
they never skip.
