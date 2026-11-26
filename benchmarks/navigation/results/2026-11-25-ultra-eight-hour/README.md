# Roku Ultra renderer campaign

The campaign started November 25 at 23:33:18 EST (November 26 at 04:33:18 UTC) with a deadline of November 26 at 07:33:18 EST (12:33:18 UTC). The campaign source is `ceb6b54` and the retained renderer is `d4f751b`.

The score is device key-down to the first completed SDK swap whose render starts after the applicable updates to native focus, old and new highlights, full title and scroll; the catalog also requires the visible rows. First-visible pixels require a separate measurement. Both workloads must reproduce React within 2 ms of Solid at the median and 3 ms at p95, across both launch orders. Repeat units are fresh launches. Each holdout launch has seven Down samples, so its p95 is its worst sample. A renderer change also needs a repeatable end-to-end improvement over same-build variation, independent-consumer transfer, preserved correctness and no tail regression.

Initial hardware order is repeated retained React for an A/A check if the lease is free, then React/Solid followed by Solid/React. Candidate screens use control/candidate followed by candidate/control. Finalist comparisons target two fresh pairs in each order against each reference on each workload. The pending video qualification has first use of the shared lease.

## Experiment register

### Pressable compiler trial

**Hypothesis before implementation.** Compile the package-owned Pressable with React Compiler 1.0.0 in isolation, preserving the frozen consumers and their existing app-compiler settings. An ordinary focus update invokes 22 Pressables whose native output stays identical, so compiler memoization would have to cache repeated package work across fresh props or hoist a truly invariant computation. Inspect success, skip and bailout events and emitted cache slots before choosing the insertion point. Count expressions that still run when handlers and refs change. Verify that packed transformed bytes also build in a compiler-off consumer. If compilation leaves the hot hook path intact or only memoizes the existing output reuse, drop the trial before hardware and test a distinct structural mechanism.

**Prior evidence.** `e9e5aea` reused handle and registration closures, introduced lazy initial state and reused native events and field descriptors. It preserved insertion-effect publication. The light phase probe showed a matched 1.98 ms rendering saving, but first apply to second SDK submission was 22.08 ms for control and 22.09 ms for the trial. Prior exact swap savings switched signs. A new experiment must remove work beyond those changes. The 335 of 535 React stacks with Pressable identify what to inspect; sampling counts do not assign milliseconds to those frames.

The default app compiler emitted a 33-slot memo cache for the shelf's parent component. Its loop still calls `tiles.map` and constructs each callback and callback ref. Package-owned `nativeTextMemo` precomputes scalar Text and style values in the loop and brands its Pressable elements. The independent holdout materializes its rows through FlatList and has no branded Pressable output. The exact package's Pressable function has no compiler cache because the app plugin excludes installed dependencies. The shelf Solid route uses keyed `For` plus `createSelector`. The observed native focus sets the active signal and scroll offset, touching two selector subscribers, the full title, and the scroll binding. Holdout Solid directly updates row signal bindings and inserts/removes rows when its viewport changes.

Direct scoped compiler runs reported unsupported `??=` and object getter construction in Pressable. The next compiler trial isolates the identity hook called by Pressable. The prediction is one less manual `useMemo` with generated dependencies and cached layout ref helpers. The hook must still perform the React ID, layout lifetime and imperative ref operations. A large gain is unlikely if emitted memo slots substitute comparable dependency checks or leave the other hot operations intact. The trial adds a compiler-off package-consumer build and compares emitted code before considering a physical screen.

**Compiler screen.** The identity-only trial compiled to 21 cache slots across seven cache blocks. It removed one manual `useMemo`, cached two effect arrays and the return record, and replaced that work with 13 emitted scalar checks across the unchanged path plus the compiler cache hook. React ID, layout lifetime, imperative ref bookkeeping and all other Pressable hooks still execute. The independent compiler-off shelf built and typechecked with the compiled helper still present inside the installed package. Its app component contained no app-compiler cache. Trial archive `2b9119859c20c581174b51cbe0bae5e76c71363840df5462ead88e141d3423e0`; compiler-off ZIP `c20a51d8b0d402af7171fa1cb4b14b12bbdc021ad8872a2b2b4a67e33b69772a`. The predicted savings are too small to justify a device screen. The compiler trial is closed with no runtime retention.

### Mounted Pressable dependencies

**Hypothesis before implementation.** Preserve React's insertion and layout effect sequence while moving dependencies and callback closures with host-lifetime identity out of render. Reuse mounted layout dependencies, read the current ref from the insertion-published props in a stable attach effect, and use the mounted tuple when preferred-focus inputs are all absent. Keep React's dependency-aware detach/attach for changing callback refs. Remove the per-render insertion dependency array by publishing at every committed Pressable render. This removes render allocations that `e9e5aea` still made while retaining its safe per-binding handle/field lifetime. For a shelf move, predict four fewer dependency arrays and one fewer ref-attach closure per unchanged sibling compared with `e9e5aea`, and stronger gains against retained from eliminating the imperative-hook wrapper and eager state/native descriptors. For a generic consumer without changing refs, the same binding also avoids ref-array allocation. The reported GC and hook samples motivate the experiment. The required result is earlier completed swaps with current handlers, identical ref ordering and no displaced field preparation.

The binding lookup also uses the last committed host, input port and native ID. Reads require one ref and direct identity checks. Unlike `e9e5aea`, this removes the remaining binding `useMemo` and its dependency array, bringing the predicted removal to five arrays per unchanged shelf sibling. If a new ID or host is rendered and abandoned, it never replaces the committed binding, callback props or cached visual output. The same mutation-phase effect publishes all three after child cleanup and before this Pressable’s layout-ref cleanup.

### First-Down diagnostic

Separate unmarked holdout launches reproduce the late first apply on four React and four Solid traces across the archived and fresh references. SDK `transaction.toTS.update` arrives about 2–3 ms after the key in both frameworks. In React, that receive point to focus submission takes 27.69–33.52 ms on first Down and 1.13–1.88 ms on second Down. Solid takes 8.54–9.30 ms and 1.61–2.68 ms in those same segments. The raw boundary is program-thread receipt, and earlier marked launches supply distinct in-JS callback, dispatch, search and native-request boundaries. Neither the SDK receive flow nor React's post-focus commit accounts for the first large delay.

**Hypothesis before implementation.** Separately replay first and second Down from the unchanged readiness condition. If waiting 1,500 ms after readiness removes the first-Down penalty without invoking the input path, pending work or device settling explains part of it. If a boundary no-op Up reduces the penalty before a time-matched Down and the idle wait fails to do so, first use of the key path is implicated. Compare immediate, 240 ms and 1,500 ms delay profiles and record how long it took the host to first observe readiness. The no-op diagnostic must still be on Route 1 when it sends Down. The result will retain host-observed launch timing and device-clock key/apply boundaries independently. The standard seven-Down route and readiness condition remain frozen for scoring.

## Fresh reference and noise

| Workload      | Order            | Framework | Moves | Median ms | p95 ms | Worst ms |
| ------------- | ---------------- | --------- | ----: | --------: | -----: | -------: |
| Shelf A/A     | First            | React     |    30 |     30.00 |  39.05 |    39.31 |
| Shelf A/A     | Second           | React     |    30 |     30.68 |  37.57 |    38.27 |
| Shelf         | React then Solid | React     |    30 |     28.65 |  37.60 |    37.97 |
| Shelf         | React then Solid | Solid     |    30 |     13.34 |  16.84 |    16.93 |
| Shelf         | Solid then React | Solid     |    30 |     12.61 |  19.79 |    19.98 |
| Shelf         | Solid then React | React     |    30 |     30.88 |  38.38 |    39.21 |
| Image catalog | React then Solid | React     |     7 |     30.47 |  52.31 |    52.31 |
| Image catalog | React then Solid | Solid     |     7 |     13.70 |  21.68 |    21.68 |
| Image catalog | Solid then React | Solid     |     7 |     14.45 |  22.05 |    22.05 |
| Image catalog | Solid then React | React     |     7 |     32.46 |  56.41 |    56.41 |

The fresh A/A median absolute difference across matched shelf moves was 2.49 ms. React's matched median gaps versus Solid were 17.94 and 17.41 ms on the shelf and 19.15 and 17.40 ms on the image catalog. All 208 paced moves in the successful launches scored. The initial A/A wrapper omitted the output-mode argument, stopped before any inputs and restored the rollback. The archived runs and this exclusion remain separate in the evidence.

## Mounted Pressable screen

The separate marked shelf launch verified the full required state after the second apply on all 30 moves. The marked holdout verified the required visible state on all seven Downs. All 148 scored moves in the exact unmarked screen had eligible endpoints.

| Workload      | Order              | Trial median saving on matched moves | Control median / p95 ms | Trial median / p95 ms |
| ------------- | ------------------ | -----------------------------------: | ----------------------: | --------------------: |
| Shelf         | Control then trial |                             +2.35 ms |           28.82 / 37.95 |         28.44 / 38.77 |
| Shelf         | Trial then control |                             +1.96 ms |           30.74 / 37.41 |         29.43 / 37.38 |
| Image catalog | Control then trial |                             −1.46 ms |           32.23 / 58.56 |         33.06 / 54.77 |
| Image catalog | Trial then control |                             −1.03 ms |           36.84 / 54.18 |         39.34 / 56.33 |

The shelf's matched first-apply-to-second-submission intervals improved by 2.90 and 2.42 ms and its eligible render starts by 2.60 and 2.01 ms. Those improvements were accompanied by completed-swap gains in both orders, but were smaller than the 4.01 ms median absolute variation between trial launches. The control's corresponding variation was 1.93 ms. The holdout's matched result went in the opposite direction in both orders. Its first Down improved 3.80 ms in one order and lost 2.15 ms in the other. The trial was rejected for the default renderer.

The trial passed 632 renderer tests, 110 build tests, 29 navigation tests, both TypeScript configurations, independence, compatibility and package checks. A targeted regression exercised the order of child cleanup, publication of current focus handlers, old ref cleanup, and new ref attachment. The official full seal refused startup at 14.114 GiB available and a 32.000 GiB floor. Reinstallable compiler fixture dependencies were reclaimed with their lock, exact packed inputs, ZIP and receipts preserved. APFS reported the same available block count immediately after removal. This admission result was independent of device performance.

The immediate React pilot issued Down 1.38 ms after observing the same Route 1 readiness. One earlier SDK transaction started 17.59 ms after the key and applied at 27.94 ms. The key reached the program thread at 28.02 ms. The key-linked focus transaction started at 51.11 ms and applied at 186.01 ms. The second Down applied in 3.35 ms. The first version of the diagnostic scorer assumed the key-linked submission was the first in its input window. The raw trace showed the overlap and was rescored by selecting the unique submission initiated within the key-delivery flow and reporting earlier applies separately. The pilot diagnostic advances through only two Downs. It supplies no state-attributed swap score.

The first fresh Solid immediate input applied in 11.47 ms, and the first fresh React 240 ms delay input applied in 27.83 ms. The 1,500 ms diagnostic attempt failed before input when the Ultra stopped answering ECP and the installer. The lab retained its own lease. After the device responded again, the recovery path verified ownership and restored the rollback. A separate check reported matching installed digest and byte count, rollback in the foreground, idle playback and released lease. This attempt contributed no timed inputs.
