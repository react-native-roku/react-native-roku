# Launch freezes, exit and startup, November 28, 2026

Roku Ultra 4850X, Roku OS 16.0.4, SDK 2.19.1. Every cycle recorded the device's
whole BrightScript console (port 8085). Raw per-cycle JSON and consoles are
outside the repository, in `.local/stable-1.0-20261128/runs/` of the campaign
checkout.

## Launch freezes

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

Minifying would cut the starter's JavaScript to 889 KB and its launch chain to
about 3.8 s, but every minified build failed on the device: with the SDK's
`--minify` (with or without its debug preset) the host stopped at startup with
`P.width is not a function`, and with only this package's stage minified the
app never drew. The same minified stage runs correctly under Node in the host
harness, so the failure belongs to the SDK stage or the device's Hermes 0.12.
The device console narrows it: `createContext is not a function (it is
'19.2.8')`. The React module object's properties all returned React's last
export, `version`, as if every getter that esbuild's CommonJS interop
(`__copyProps`, `for (let key of …) … get: () => from[key]`) defines had
captured the same loop variable. The unminified bundle uses the same helper and
works, and the SDK's `hermesc` compiles both spellings to per-iteration scopes
with `-block-scoping`, so the cause is not isolated. Production builds stay
unminified.
