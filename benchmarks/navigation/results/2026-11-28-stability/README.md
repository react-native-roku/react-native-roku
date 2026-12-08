# Launch freezes, exit and startup, November 28, 2026

Roku Ultra 4850X, Roku OS 16.0.4, SDK 2.19.1. Every cycle recorded the device's
whole BrightScript console (port 8085). Raw per-cycle JSON and consoles are
outside the repository, in `.local/stable-1.0-20261128/runs/` of the campaign
checkout.

## Launch freezes

**Correction, later on November 28.** The freezes below were not device
behaviour triggered by overlapping launches. Every lab launch here ran with
Perfetto tracing enabled for the developer channel (`lab.mjs --rk`), which lasts
until a reboot, and with nothing reading the trace the seventh launch never runs
`Main`: reproduced at launches 7 and 14 of 20, and never in 36 launches with a
recording session, 36 with tracing off or 128 launch-exit-relaunch cycles at
gaps down to 0.5 s ([Yoga 2 report](../2026-11-28-yoga2/README.md)). The
journeys that froze most (the gates) enabled tracing without reading it; the
shelf and holdout journeys, which record the trace, never froze.

On November 27 the lab logged 57 launches that never drew: the developer
channel came to the foreground (52 times) or not at all (3 times), and nothing
started again until a reboot. All 57 were launches of React channels by the
lab's journey runner, mostly of the gate apps (about half of the deep-long
app's first launches, 40% of the settings app's, about one in five of the image
and storage apps'); none of about 370 shelf and holdout launches froze.

A cycle driver then launched channels with and without this package and kept
the console. A cycle is: sideload when the app changes (the installer launches
it), close that launch, launch, wait up to 45 s for a SceneGraph tree, dwell,
close.

| Run                                  | Channels                               | Cycles | Froze |
| ------------------------------------ | -------------------------------------- | -----: | ----: |
| Rotation, close the installer launch | plain BrightScript (no SDK), two names |     20 |     0 |
| Rotation, close the installer launch | three React gate apps, Solid shelf     |     16 |     0 |
| Rotation, settle before closing      | the same, and plain BrightScript       |     12 |     0 |
| Perfetto session on every launch     | React, Solid, plain BrightScript       |     20 |     0 |
| Back, exit and startup checks        | React starter, observers               |     31 |     2 |

Both freezes came right after the driver force-closed (`/exit-app/dev/true`)
the instance the installer had just launched, and that close took 5.1 s and
ended in `EXIT_SYSTEM_KILL`. The next launch compiled and never ran `Main`;
waiting 30 s, Home and a relaunch did not help; a reboot did. One freeze was the
plain BrightScript control channel, which contains no SDK and no code from this
package. In all, 2 of 5 cycles that began with such a system kill froze, and 0
of 94 cycles without one. A forced close normally ended in `EXIT_USER_NAV`
(about 3 s for a React channel during its startup, 0.1–0.2 s once it had drawn).

A gate run later froze while the console was being recorded, and the console
shows the sequence. The lab runner sideloaded the storage app; the installer
started it (instance A). Six seconds later, with A still compiling and `Main`
not yet running, the runner's own ECP launch arrived and started instance B.
The device then system-killed A, attempted an `InstantOn` launch and
system-killed B 16 ms later. Nothing ran again until the reboot.

What this supports: the freeze is a device state that follows overlapping
starts and forced system kills of a developer channel, it is not specific to
this package (the plain BrightScript channel froze the same way), and only a
reboot clears it. People using a store channel cannot produce that overlap, and
`react-native-roku run` never closes or relaunches the installer's launch. The
lab runner closes the installer's launch and launches again within seconds,
which is why the gate runs met it so often. Automation should wait for a
developer channel to finish starting, or to finish exiting, before sending
another launch or close.

### Relaunching soon after Back

A launch can also freeze when it follows a clean exit closely. In the
minified starter's startup run, a launch 1.8 s after Back had closed the
previous instance (`EXIT_USER_NAV`, no forced close) compiled and never ran
`Main`, and only a reboot cleared it. An end-user soak then installed the
image catalog once and ran 72 sessions: cold launch from Home, 15 s of remote
navigation, Back to exit. The next launch came about 1.5 s after the exit in
blocks of 12 sessions alternating with blocks where it came about 8 s after.

| Relaunch after Back | Sessions | Froze |
| ------------------- | -------: | ----: |
| about 1.5 s         |       36 |     1 |
| about 8 s           |       36 |     0 |

Every other session launched, navigated and closed with `EXIT_USER_NAV`
(median 275 ms after Back), with no console errors and no forced close.

Generated channels set `sdk_instant_resume=1`, and the frozen launches went
through the device's `InstantOn` path, so a further 120 quick relaunches
alternated, in blocks of 15, between the catalog as built and the same ZIP
without that manifest line: none froze in either (0 of 60 each). Across the
night, 2 of 100 quick relaunches of instant-resume builds froze and 0 of 60
without; that difference is not significant, and the default stays.

### Home while the app is still loading

A probe launched the starter, pressed Home during its startup, waited 6 s and
launched it again, then watched the console for 25 s.

| Build                  | Home pressed                    |  Started after the relaunch |
| ---------------------- | ------------------------------- | --------------------------: |
| `sdk_instant_resume=1` | 2.5 s in (JavaScript compiling) |     0 of 3 (never finished) |
| `sdk_instant_resume=1` | 4.6 s in (host preparing fonts) | 0 of 4 (`C04_FONT_TIMEOUT`) |
| no instant resume      | 2.5 s in                        |                      4 of 4 |

With instant resume, Home suspends a channel that has not finished loading, and
the resumed channel either never completed its launch or never got a measurable
font. Without it, Home closes the channel and the relaunch is an ordinary cold
start. Generated channels now leave instant resume off unless
`"instantResume": true` is set. A deadline that ignores suspended time did not
help the font case (the font never became measurable after the resume), so it
was not kept.

## Back and exit

Back on an app's root screen did not close it, and neither did
`BackHandler.exitApp()`. The request reached the Scene's `exitRequested` field,
but `Main` never received the change: the generated `Main.brs` registered its
observer before `screen.show()`, and Roku OS 16 never delivers such an
observer's events (a plain BrightScript channel behaved the same; with the
observer registered after `screen.show()` the event arrived and the channel
exited 11 ms later). With the generated entry fixed, Back on the starter's root
screen closed it in three of three tries, about 270 ms after the key.

## Startup

The console's launch beacons show where a cold launch goes before any app code
runs (`AppLaunchChainComplete`, medians):

| Channel                  | JavaScript shipped | Launch chain |
| ------------------------ | -----------------: | -----------: |
| Plain BrightScript       |               none |       0.41 s |
| Solid shelf              |             121 KB |       0.55 s |
| React starter (this one) |             2.1 MB |       5.11 s |

Roku OS compiles the shipped JavaScript at every launch, so its size is startup
time: the starter reached `RNR_HOST_READY` 7.3 s after `Main` started (median of
five). The bundle is the React app module (Yoga's prebuilt build 603 KB, this
package 579 KB, the React reconciler 409 KB of source), unminified.

Minified builds first failed on the device. With the SDK's `--minify` the host
stopped at startup with `P.width is not a function`; with only this package's
stage minified, `createContext is not a function (it is '19.2.8')`. A probe
injected into a working bundle settled it: on the Ultra, closures created in a
loop all saw the loop variable's last value (`for (let i = 0; i < 3; i++)`
closures returned 3, 3, 3), so the engine gives `let` and `const` function
scope. The SDK rewrites loops that capture their variable, but only loops that
sit directly in a statement list; a minifier makes the interop helper's loop
the unbraced body of an `if` (every getter of `react` then returned its last
export, `version`) and reuses a short name for `const` bindings in sibling
blocks (the text layout's `P`), and neither was rewritten.

The build now lowers `let` and `const` to `var` in the final bundle with
Babel's block-scoping transform (renaming colliding bindings, wrapping loop
bodies whose variable a closure captures), composing the source map, and
production builds are minified. On the starter:

| Build                      | JavaScript | Launch chain | `Main` to host ready |
| -------------------------- | ---------: | -----------: | -------------------: |
| Unminified (before)        |     2.1 MB |       5.11 s |               7.26 s |
| Minified and lowered (now) |     0.9 MB |       3.84 s |               5.12 s |

Medians of five and six launches; no render or host errors in the minified
launches, and Back closed the app each time.

## Release candidate

`8a90777` (archive SHA-256 `327dc5e1…`): every device gate passed (images,
settings storage and the deep long route each after one reboot, when the lab
runner's own relaunch froze the device) and the physical clipping check passed
all 24 corner observations. Its residency soak ran 600 rounds of mixed
navigation (14,400 inputs, 51 minutes):

| Rounds | Resident memory | SceneGraph nodes | Mounted React nodes |
| -----: | --------------: | ---------------: | ------------------: |
|      0 |          62 MiB |              180 |                 131 |
|    240 |         217 MiB |            6,592 |                 197 |
|    420 |         218 MiB |            8,622 |                 197 |
|    480 |         218 MiB |              833 |                 197 |
|    600 |         219 MiB |            1,179 |                 197 |

Memory was flat after round 240, below the previous build's 252 MiB, and the
device reclaimed SceneGraph nodes in cycles. Right after the soak, the lab's
rollback channel (an older build with instant resume) was left suspended, and
the next sideload froze the device; `react-native-roku run` reported the app
as foreground without drawing and exited non-zero.

The candidate's default build (no instant resume) then ran the end-user soak:
120 sessions of cold launch, 12 s of navigation, Back to exit and a relaunch
about 1.5 s later, in four blocks of 30. The first session met the device
still frozen from the sideload above and needed the reboot; the other 119 all
launched, navigated and closed with `EXIT_USER_NAV` (median 276 ms after Back),
with no freezes, console errors or forced closes. With the 60 quick relaunches
of the comparison above, no launch of a build without instant resume froze in 179.
