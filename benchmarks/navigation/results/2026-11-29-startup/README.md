# Startup of a large app, November 29, 2026

Roku Ultra 4850X, Roku OS 16.0.4, SDK 2.19.1. The control is release
candidate 1.0.0-rc.3; the candidate is the `campaign/maturity-20261129`
branch packed as 1.0.0-rc.4. The large app is a private TV app (fixture
build, about 2,650 Metro modules and a 21.6 MB bundle). Raw results are
outside the repository, in `.local/release-1.0-20261129/rc4/` of the
standalone checkout.

## Where the app's start went

With rc.3, the app reached `AppLaunchComplete` 33.4 s after launch. Timing
each Metro module factory on the device (exclusive and inclusive
milliseconds, printed at the first render) showed:

- 1,612 modules evaluated before the first render, 14.8 s in total. Most
  were not needed for the first screen (phone, desktop and browser views).
- Small modules cost 5–7 ms each, whatever their size. Garbage collection
  was not the cause (199 collections, 0.54 s).
- Padding the bundle with 10 MB of comments added 1.0 s before the first
  statement and nothing after it, so the per-module cost did not come from
  the size of the source.

### The per-function compile cost

Hermes on Roku compiles each function the first time it is called. To
compile a nested function it copies the bindings of every enclosing function
scope. The Roku SDK build (`format: "iife"` in `@roku-sdk/tooling`) wraps the
whole program in one function, whose scope held the app's 2,576 top-level
bindings, so every first call paid for all of them.

Desktop Hermes (`hermes -lazy`) shows the same effect with 1,500 small
functions, each called once:

| Where 8,000 top-level bindings live       | First calls |
| ----------------------------------------- | ----------: |
| Enclosing function (the SDK's IIFE)       |    2,190 ms |
| Enclosing function, one level further out |    2,207 ms |
| Global `let`                              |    1,424 ms |
| Global `var` (properties of the global)   |      137 ms |
| No large scope                            |      198 ms |

`rokuSdkPipeline()` (`build/scriptScope.mjs`) now emits the channel as a
classic script, whose top-level bindings are global `var`s. With it, the app's
modules each load in 0–1 ms.

## The app, step by step

Cold launches of the app's fixture build, each change on top of the previous
one (patched ZIPs, one traced launch each):

| Build                                                      | `AppLaunchComplete` |
| ---------------------------------------------------------- | ------------------: |
| rc.3                                                       |              33.4 s |
| The app loads modules on first use (Metro inline requires) |              28.3 s |
| Lazy time zones, no formatter in `configureIntlTimeZone`   |              24.8 s |
| Classic-script build                                       |              10.3 s |

With the packed candidate installed through the app's runtime updater (all of
its gates passed), three cold launches of the fixture build reached
`AppLaunchComplete` in 10.37, 10.34 and 10.35 s. The first launch after a
sideload ran about 1.6 times slower in every phase and is left out.

Where the 10.4 s goes now (one traced launch, milliseconds after the host is
created; the launch itself starts about 2.3 s earlier, mostly while Hermes
reads the 21.6 MB source):

| Phase                                                |   Time |
| ---------------------------------------------------- | -----: |
| Native root, web runtime, Intl and style setup       |  1.3 s |
| Loading the app                                      | 0.37 s |
| First render (including modules loaded on first use) | 1.84 s |
| Five commit passes superseded while fonts prepare    |  1.2 s |
| Layout of the committed pass (first Yoga calls)      | 0.86 s |
| Planning its fields                                  | 0.33 s |
| Drawing its 16 text rasters                          | 0.71 s |
| One more commit for a React update, then publish     | 0.55 s |

No single phase dominates any more.

## The SDK's starter apps

`benchmarks/compare.mjs` (two blocks of six launches of each starter, then
the focus A/B: the 24-card shelf eight times and the holdout list four
times, alternating), medians:

| Measure                           |          rc.3 |    Candidate |
| --------------------------------- | ------------: | -----------: |
| `AppLaunchComplete`               |      2,767 ms |     1,934 ms |
| `Main` to `RNR_HOST_READY`        |      2,528 ms |     1,725 ms |
| Host creation to first commit     |      1,382 ms |       890 ms |
| Shelf focus move (median / p95)   |  6.7 / 7.8 ms | 6.4 / 8.2 ms |
| Holdout focus move (median / p95) | 10.6 / 146 ms | 8.2 / 147 ms |

No launch froze (0 of 24). Focus moves are unchanged: reading top-level
bindings from the global object did not slow the running app.

## Device checks on the candidate archive

The release device checks passed on the packed candidate (a local pack of
`fb6fa8d` plus the version commit, SHA-256 `57d6be6b…`): the smoke test,
the image, settings (letter-spaced and shadowed lines), saved-settings and
catalog journeys, and the physical clipping check.

## What is next

- **Layout of a text-heavy screen.** Opening the app's Settings takes about
  6.4 s, the first time and again later. Nearly all of it is Yoga: one
  `calculateLayout` of the 323-node tree takes 2.9 s, and the next commit (a
  small React update) lays the whole tree out again in 2.9 s. Text measuring
  is not the cost (130 measure calls, 50 ms; native widths 23 ms). Find which
  part of that tree makes Yoga lay nodes out repeatedly, and why the second
  commit is not incremental.
- **Source size.** Hermes reads the app's 21.6 MB source in about 2.2 s before
  the first statement (10 MB of padding cost 1.0 s). 6.5 MB of it is the
  collator's tables, which load only when `Intl.Collator` is first used but
  are still in the source. Minifying cut the bundle only to 16 MB.
- **The app's pipeline** runs `rk build` itself; it does not lower block
  scoping (`lowerBlockScoping`), which a minified build would need.
