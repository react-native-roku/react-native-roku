# Holding AppLaunchComplete with SplashScreen, 2026-11-30

Roku measures an app's launch up to its `AppLaunchComplete` beacon. The
adapter tour ([`Adapters.tsx`](https://github.com/react-native-roku/react-native-roku/blob/fa508861b61e0eff19c9a7f7b2b410af622ff839/benchmarks/consumers/Adapters.tsx)) holds it the
way an Expo app does: `SplashScreen.preventAutoHideAsync()` when its module
loads and `SplashScreen.hideAsync()` once every check has reported.

Device: Roku Ultra 4850X, firmware 16.0.4. `benchmarks/startup.mjs`, three cold
launches each from Home. `AppLaunchComplete` as Roku reports it, and `Main` to
the host's first commit:

| Build                                                           | AppLaunchComplete      | Main to first commit |
| --------------------------------------------------------------- | ---------------------- | -------------------- |
| Tour without the hold (`27ff01a`)                               | 2,581, 2,545, 2,557 ms | 2,318–2,377 ms       |
| Tour with the hold, released when the checks are in (`73f498d`) | 2,688, 2,638, 2,623 ms | 2,327–2,421 ms       |
| Same, released 2 s after the checks are in (local variant)      | 4,697, 4,625, 4,625 ms | 2,327–2,390 ms       |

The first build with the hold (`d154429`) never completed the beacon: the app
held its copy of the launch module while the SDK host, bundled separately,
signalled from another (fixed in `9139443` with one shared state). The next
(`9139443`) signalled it, but Roku logged "AppLaunchComplete -> Pending Render
Pass" and, at exit, "Pended without Render": Roku completes the beacon on the
render pass after its signal, and the screen was already still. Since
`73f498d` the host tints a transparent 1×1 rectangle for 100 ms after a late
signal so that a render pass follows.
