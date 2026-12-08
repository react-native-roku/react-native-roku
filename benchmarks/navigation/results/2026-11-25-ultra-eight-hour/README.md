# Roku Ultra renderer campaign

The campaign started November 25 at 23:33:18 EST (November 26 at 04:33:18 UTC) with a deadline of November 26 at 07:33:18 EST (12:33:18 UTC). The campaign source is `ceb6b54` and the retained renderer is `d4f751b`.

## Outcome

**Retained the signed renderer `d4f751b`.** The repacked runtime exactly matched the archive used in the race, SHA-256 `6eb59875d6d5df01097214037902170df531b998cf09a718ca4fd7fc23f7af57`. Both workloads exceeded the 2 ms median and 3 ms p95 parity margins in both orders.

| Workload             | Launch order | Retained React minus Solid median | Retained React minus Solid p95 |
| -------------------- | ------------ | --------------------------------: | -----------------------------: |
| 24-card shelf        | React first  |                    14.81–17.11 ms |                 19.86–19.93 ms |
| 24-card shelf        | Solid first  |                    15.13–17.79 ms |                 18.92–20.35 ms |
| 48-row image catalog | React first  |                    17.49–18.93 ms |                 27.74–38.09 ms |
| 48-row image catalog | Solid first  |                    20.12–24.32 ms |                 40.80–42.26 ms |

The planned race and its confirmation yielded 56 distinct unmarked launches and 944 scored moves. The same-artifact directional trial sped up first Down in six of eight fresh catalog pairs. Its matched median was slower in all four planned pairs and one of four confirmation pairs. The other confirmation pairs saved 1.59–3.93 ms. The shelf matched medians stayed within same-build variation. The independent settled public catalog confirmed a first-use benefit of 6.12–6.98 ms to focus apply. The ordinary catalog gain was inconsistent across full launches.

On later catalog Downs, the largest retained React versus Solid interval was from focus apply to the required content submission, with matched gaps of 22.62–27.19 ms. Separate phase probes measured 15.77–16.84 ms in retained synchronous render and below 1 ms in host mutation. The heavier retained fiber probes put 11.65–14.44 ms inside function-component bodies, including their hooks. This is the next measured bottleneck. First-visible pixels remain unmeasured.

[Per-launch race results](RACE.md) · [Scored moves and shelf strata](race-scorecard.json) · [SDK phase diagnostics](race-phase-diagnostics.json) · [Raw trace verification](race-raw-verification.json) · [Trial decisions](TRIALS.md) · [Terminal qualification](QUALIFICATION.md) · [Replay commands](REPRODUCE.md)

## Measurement contract

The score is device key-down to the first completed SDK swap whose render starts after the applicable updates to native focus, old and new highlights, full title and scroll. The catalog endpoint also requires the visible rows. First-visible pixels require a separate measurement. Both workloads must reproduce React within 2 ms of Solid at the median and 3 ms at p95, across both launch orders. Repeat units are fresh launches. Each holdout launch has seven Down samples, so its p95 is its worst sample. A renderer change also needs a repeatable end-to-end improvement over same-build variation, independent-consumer transfer, preserved correctness and no tail regression.

Initial hardware order is repeated retained React for an A/A check if the lease is free, then React/Solid followed by Solid/React. Candidate screens use control/candidate followed by candidate/control. Finalist comparisons target two fresh pairs in each order against each reference on each workload. The pending video qualification has first use of the shared lease.

## Experiment register

### Pressable compiler trial

**Hypothesis before implementation.** Compile the package-owned Pressable with React Compiler 1.0.0 in isolation, preserving the frozen consumers and their existing app-compiler settings. An ordinary focus update invokes 22 Pressables whose native output stays identical, so compiler memoization would have to cache repeated package work across fresh props or hoist a truly invariant computation. Inspect success, skip and bailout events and emitted cache slots before choosing the insertion point. Count expressions that still run when handlers and refs change. Verify that packed transformed bytes also build in a compiler-off consumer. If compilation leaves the hot hook path intact or only memoizes the existing output reuse, drop the trial before hardware and test a distinct structural mechanism.

**Prior evidence.** `e9e5aea` reused handle and registration closures, introduced lazy initial state and reused native events and field descriptors. It preserved insertion-effect publication. The light phase probe showed a matched 1.98 ms rendering saving, but first apply to second SDK submission was 22.08 ms for control and 22.09 ms for the trial. Prior exact swap savings switched signs. A new experiment must remove work beyond those changes. The 335 of 535 React stacks with Pressable identify what to inspect. Sampling counts do not assign milliseconds to those frames.

The default app compiler emitted a 33-slot memo cache for the shelf's parent component. Its loop still calls `tiles.map` and constructs each callback and callback ref. Package-owned `nativeTextMemo` precomputes scalar Text and style values in the loop and brands its Pressable elements. The independent holdout materializes its rows through FlatList and has no branded Pressable output. The exact package's Pressable function has no compiler cache because the app plugin excludes installed dependencies. The shelf Solid route uses keyed `For` plus `createSelector`. The observed native focus sets the active signal and scroll offset, touching two selector subscribers, the full title, and the scroll binding. Holdout Solid directly updates row signal bindings and inserts/removes rows when its viewport changes.

Direct scoped compiler runs reported unsupported `??=` and object getter construction in Pressable. The next compiler trial isolates the identity hook called by Pressable. The prediction is one less manual `useMemo` with generated dependencies and cached layout ref helpers. The hook must still perform the React ID, layout lifetime and imperative ref operations. A large gain is unlikely if emitted memo slots substitute comparable dependency checks or leave the other hot operations intact. The trial adds a compiler-off package-consumer build and compares emitted code before considering a physical screen.

**Compiler screen.** The identity-only trial compiled to 21 cache slots across seven cache blocks. It removed one manual `useMemo`, cached two effect arrays and the return record, and replaced that work with 13 emitted scalar checks across the unchanged path plus the compiler cache hook. React ID, layout lifetime, imperative ref bookkeeping and all other Pressable hooks still execute. The independent compiler-off shelf built and typechecked with the compiled helper still present inside the installed package. Its app component contained no app-compiler cache. Trial archive `2b9119859c20c581174b51cbe0bae5e76c71363840df5462ead88e141d3423e0`. Compiler-off ZIP `c20a51d8b0d402af7171fa1cb4b14b12bbdc021ad8872a2b2b4a67e33b69772a`. The predicted savings are too small to justify a device screen. The compiler trial is closed with no runtime retention.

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

### Wrapped-line search bound

**Hypothesis before implementation.** Archived stationary wrapping moves spent a median 4.72 ms inside width calls. The existing prefix search keeps measuring after it has narrowed the return value to several prefixes within the same trailing word. If the shortest remaining prefix already has a usable wrap boundary, every extension under consideration adds only nonwhitespace, and the full string is outside the interval, all search outcomes produce the same rendered line. Stop only at that proven point. Preserve the existing width calls for candidates that could change the line, the full-string branch, surrogate-containing text, and ellipsis. This changes neither the input schedule nor the text layout contract. It targets multiple avoided native width calls on a long wrapped title without a width or layout cache. Expect little change on stationary short or plain image-backed moves, and screen tail and transfer before any retention decision.

### Startup compilation diagnostic

Two delayed React launches still took 25.69 and 28.89 ms to apply the first Down after a 1,500 ms wait. Two time-matched launches following a boundary Up applied Down in 3.69 and 3.41 ms. That Up kept Route 1 and paid the first-use cost itself. This is evidence for a cold input path in addition to the pending mount overlap seen with immediate input. It is a diagnostic perturbation and is outside the scored schedule.

**Hypothesis before building.** Hermes supports lazy compilation in source execution, and the pinned Roku SDK exposes a distinct `--compile-ts` bytecode mode. An unoptimized AOT build from the same JavaScript, if admitted by the device, can test whether paying compilation up front removes the first-use gap. Record the compiler and JavaScript input identities and host-observed launch cost separately. The ordinary JS ZIPs and compiler settings remain the scored cohort. The Roku firmware's exact source compilation policy still needs evidence. [Hermes compilation and runtime modes](https://github.com/facebook/hermes/blob/static_h/doc/blog/2025-11-02-hermes-compilation-runtime-modes.md) [Roku SDK bytecode builds](https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-advanced-rk-build)

### Retained geometry validation

A separate field-preparation shape probe found 54 geometry dependencies and eight dirty dependencies on each of the 30 shelf moves. All 30 retained geometry, and 22 unchanged dependency styles were frozen compiler-owned scalar data. The first seven holdout Downs had 12 preparation events. Seven retained geometry, the median retained event checked 37 dependencies with 29 dirty, and no dependency style was frozen. Several preparations can come from the same launch.

**Hypothesis before implementation.** Capture the provenance of compiler-owned frozen scalar styles at a full layout solve. When a stable-structure commit presents that identical style on an unchanged node with the same line limit, its geometry needs no field-validation walk. For ordinary scalar styles, compare equal values directly and preserve all shape and nested-value checks. The first change predicts fewer repeated geometry scans on the shelf. The second applies with the app compiler off and on the mutable styles observed in the catalog. Validate current layout for any shape, font or structure change, including wrapping, resize, reparent, reorder and unmount. The trial will be measured separately from text wrapping and Pressable binding changes.

### Preferred-focus effect scope

**Hypothesis before implementation.** The shelf renders 24 ordinary Pressables with no preferred-focus request, and the holdout requests preferred focus on only one row. Each baseline Pressable nevertheless executes a passive hook and allocates its dependencies and callback on every render. Mount the existing effect only beside the visual host child when the consumer actually requests preferred focus. Keep its passive timing and cancellation, preserve the native host/ref lifetime across flag changes, and continue invoking function styles, function children and current callbacks. This removes one whole hook path for the common case, unlike the earlier mounted-dependency trial. Expect a small broad reduction in render bookkeeping, with no required native apply change. Test it independently from the binding, text and geometry trials.

In the marked immediate and paced launches, the list expanded from five to seven rows. The interval from renderer entry to publication was 109.38 ms during that expansion on the immediate launch and 109.34 ms on the paced launch. The work was in flight after the first input in the immediate case and finished 88.12 ms before the key in the paced case. The immediate first apply was 168.72 ms on this marked run, compared with 186.01 ms on the earlier unmarked pilot. The paced marked launch still applied first Down at 24.24 ms. Seven declared-cell layout deliveries did no measurement work, but the five initial callbacks together spanned less than half a millisecond and the last two arrived after the slow expansion. They cannot explain the 109 ms phase. The follow-up probe separates field preparation from native writes and publication.

The unoptimized AOT trial compiled the exact JavaScript bytes present in its freshly rebuilt JS sibling with the Roku SDK 2.19.1 bundled Hermes compiler. After replacing only the absolute build-root prefix in asset annotations, the rebuilt JS also matched the archived JavaScript. The rebuilt JS launched and scored a 26.60 ms first apply after the 1,500 ms wait. The bytecode ZIP installed twice but never reached a native Scene or the first input, including after a verified reboot. The console connection emitted no lines. Both attempts verified rollback. Device bytecode timing and the exact mechanism behind the cold input path remain unresolved.

### Directional search allocations

**Hypothesis before implementation.** The paced marked holdout still took 4.66 ms from directional search entry to request on the first Down after the row expansion. This interval includes the candidate walk and request setup. The walker allocates a four-number array for every measured box and a projected rectangle for every eligible box. Use the same ordered eligibility checks, beam and distance math with local scalars. This should reduce allocation and work in the measured search phase without changing observers, React batching, focus requests or the first-input schedule. It differs from the rejected native-direction shortcut, which bypassed part of the dispatch path. The phase gives an upper bound on the opportunity. The physical screen decides whether it transfers to a completed swap.

### SDK key delivery closure

**Hypothesis before implementation.** On the paced phase probe, 6.84 ms elapsed from the first SDK JS key callback to `NativeInput.dispatch`. The CPU lane sampled the SDK callback and the mount adapter in that interval. Return the normalized intent from the existing firmware key session and dispatch it directly in the SDK key callback. This removes the closure allocation and its first invocation from every native key. Keep alias normalization, repeat tracking, observer handling, the normal React batch, the same focus executor and the unhandled Back exit. Compare the separated key-to-dispatch interval and test any first-apply gain on immediate and paced inputs. The 6.84 ms interval includes remaining work and bounds the possible gain.

### Shared primitive identity record

**Hypothesis before implementation.** The marked shelf spent a median 1.48 ms across 24 Pressable calls inside the shared native identity helper. View, Text and Image use this same helper on ordinary paths. The helper already memoizes the handle and closures, and reconstructs the returned identity record plus the two effect dependency arrays on every invocation. Return the memoized record directly and keep its invariant arrays alongside its existing closures. Keep React's `useId`, `useLayoutEffect` and `useImperativeHandle` and their order. The allocation reduction applies beyond the shelf Pressables and leaves callback/ref identity changes visible. The bounded saving must survive field preparation and appear in unmarked swap timing on both consumers.

### Fixed horizontal row geometry

**Hypothesis before implementation.** On the marked five-to-seven-row expansion, Yoga constructed 34 nodes in 20.01 ms, computed their layout in 58.46 ms with zero measure callbacks, and read or freed the tree in 10.68 ms. The fixed-child path retained zero boxes. A normal horizontal row with explicit unchanged width and height can satisfy the same local geometry invariant as a fixed column. Admit an explicit `flexDirection: "row"` to the existing fixed-scroll-box guard. Preserve the same style and child checks and the ordinary solve when the group changes size, content or style. The parent still lays out siblings in current order. Expect fewer Yoga nodes when two rows enter the window while earlier rows stay mounted, with the largest benefit to input arriving during that work. Keep this trial separate from faster key delivery, scalar search and the stable-structure geometry scan.

### Fresh Yoga node style initialization

**Hypothesis before implementation.** The detailed expansion probe measured 20 ms in fresh node construction in both launch conditions. The pinned Yoga build initializes new nodes to column, no-wrap and relative positioning. The renderer calls all three setters even when the consumer omits those fields. It also builds new enum tables, edge lists and authored field names for each node. Preserve validation and setter order for authored values, omit setters for all three absent defaults, and reuse module-level enum and edge data. This removes allocation and JS-to-Yoga calls from every applicable solve, without adding a retained cache. Compare measured tree construction separately from solve and field writes. Check resize, wrapping, gaps, absolute positioning, and input arriving during the window expansion.

### Yoga release calls

**Hypothesis before implementation.** After Yoga computes a 34-node expansion, the probe spends about 10.7 ms reading and releasing the tree. The pinned `yoga-layout-prebuilt` 1.10.0 binding's `free()` detaches the freed node from its parent. An independent host probe verified that behavior with nested attached nodes. Use its existing ownership operation directly for every allocated node in reverse order, preserving releases for failed or partial trees. This removes two binding calls per attached node and uses no retained state. Measure rectangle reads and release separately before considering it in combination with any construction or geometry change. [Yoga upstream node release](https://github.com/react/yoga/blob/v1.19.0/yoga/Yoga.cpp#L249)

### Stock Hermes bytecode admission

**Hypothesis before building.** The unoptimized bytecode diagnostic failed before Scene readiness twice. A sibling produced by the pinned SDK's stock bytecode compiler can distinguish a limitation of that earlier optimization setting from failure in the ordinary bytecode route. Check that the new member was generated from the same exact JavaScript before installing it. If the stock image launches, use a separate first-input diagnostic and include launch readiness. The scored React and Solid archives keep their original compiler modes.

### Empty remote observer path

**Hypothesis before implementation.** The paced control spent 3.04 ms between entering the first React input batch and entering observer notification. Once inside that method, the no-observer path returned in 0.04 ms. Move the empty-set check to both call sites so a first directional event with no subscribers avoids invoking the method. Also avoid copying the empty set during focus-request cancellation. Keep the React batch, reentrancy and observation fences, observer snapshot order, target search and native request. This targets cold entry to a no-work method. The marked interval is the upper bound on a measurable improvement. Compare both orders on the same paced route, with separate startup coverage for a surviving result.

### Direct SDK key-session callback

**Hypothesis before implementation.** A separate idle first-key trace measured 2.79 ms from the SDK JS callback to entry into `RokuKeySession.handle`, and 0.04 ms for the normalization body. The next key reached the method in 0.05 ms. A boundary Up reproduced the delay and the following Down reused the warm path. Install the existing key normalization body as the SDK callback so the first input enters it directly. The renderer still calls the application's remote dispatcher and respects the same lifecycle, aliases, repeat state and unhandled Back. The earlier closure trial retained the cold session-method boundary. Measure this distinct change against the original packed artifact before considering other input changes.

## Wrapped-line search screen

The host regression preserved the same three lines and dropped width calls from 20 to 15. Another 64,800 output comparisons matched the original algorithm, including surrogate pairs, whitespace, ellipsis, negative letter spacing and nonmonotone synthetic metrics. Marked runs verified all required shelf and catalog fields. On the shelf, 30 marked moves aligned and native width calls fell from 177 on the prior control to 96 on the trial. Stationary-wrap medians fell from 4.72 to 3.46 ms in native width and from 7.97 to 6.60 ms in field preparation. These are measurements from separate marked launches.

| Workload      | Order              | Matched median saving | Control median / p95 ms | Trial median / p95 ms |
| ------------- | ------------------ | --------------------: | ----------------------: | --------------------: |
| Shelf         | Control then trial |              +1.53 ms |           30.28 / 40.04 |         29.14 / 36.84 |
| Shelf         | Trial then control |              +1.19 ms |           29.43 / 37.90 |         28.39 / 35.44 |
| Image catalog | Control then trial |              −3.23 ms |           29.35 / 55.81 |         32.58 / 47.81 |
| Image catalog | Trial then control |              −1.77 ms |           29.39 / 55.46 |         31.16 / 59.39 |

All 148 paced moves scored. Matched stationary wrapping saved 3.51 and 3.23 ms, while scrolling switched from a 1.81 ms loss to a 1.31 ms gain. Shelf same-build overall median absolute variation was 3.42 ms on control and 4.81 ms on the trial. The catalog control's variation was 0.86 ms. The trial lost on the independent workload in both orders and was rejected for the default renderer.

## Retained shelf time budget

The archived light probes use the device clock for delivery, submission and eligible swaps. The JS probe alignment checked those boundaries per move. Separate stack and Fiber probes describe the synchronous React interval.

| Phase                                    | React median ms | Solid median ms |
| ---------------------------------------- | --------------: | --------------: |
| Key to first apply                       |            3.87 |            3.74 |
| First apply to focus delivery            |            0.24 |            0.26 |
| First apply to second SDK submission     |           23.43 |            1.72 |
| React render and reconciliation          |           13.36 |               — |
| Renderer field preparation               |            5.88 |               — |
| Native field writes                      |            1.25 |               — |
| Layout effects and refs                  |            0.27 |               — |
| Submission to required apply             |            0.15 |            0.23 |
| Required apply to eligible render start  |            0.05 |            0.08 |
| Eligible render start to swap completion |            2.19 |            9.26 |

The measurements represent independent medians. The targeted Fiber probe attributed 9.38 ms to component calls, 1.35 ms to direct-child reconciliation and 0.75 ms to completion. In the two archived 1 kHz profiles, Pressable appeared in 335 of 535 React render stacks. Within the Pressable stacks, the leading leaf groups included 36 hook-update, 31 dependency-comparison, 18 effect-update, 16 effect-push and 43 young-GC samples across the two launches. These counts identify work inside the large React interval. Wall-clock savings require phase and unmarked swap comparisons.

The new aggregate shelf probe observed 24 Pressable calls and two visual constructions on every one of 30 matched moves. Median total Pressable time was 6.72 ms inside a 13.98 ms render-and-reconcile interval. Median aggregate phase time was 1.48 ms for context and state, 1.48 ms for native identity, 0.63 ms for native descriptors, 0.46 ms for input registration, 0.56 ms for preferred focus, 0.73 ms for visual equality checks and 0.23 ms for visual construction. Phase medians are independent. The marked launch's matched swap median was 0.27 ms below the unmarked reference. The probe timestamps are diagnostic and include instrumentation and runtime interruptions.

### Publish Pressable handlers in host mutation

**Hypothesis before implementation.** The callback publication effect runs on the parent Pressable after its host child has completed mutation and before the Pressable's old layout ref cleans up. Publish through that same host mutation ordering and remove the per-render insertion hook. A retained visual group still needs a new small React host element when callback props change. Preserve the existing native descriptors and let React own ref cleanup and attachment. Separate unchanged field descriptors from the callback publication so they do not mark geometry dirty. Host-compare the packed artifact and test ref and abandoned-render ordering before spending device time. Extra host reconciliation may offset the lighter hook path.

## Preferred-focus effect screen

The trial preserved the host node, both refs and the native focus request as preferred focus appeared and retired. Function-valued style and child rendering still followed native focus. The separate field probe verified all 30 required shelf states after apply two. Both unmarked orders scored all 120 moves.

| Order              | Trial matched median saving | Control median / p95 ms | Trial median / p95 ms |
| ------------------ | --------------------------: | ----------------------: | --------------------: |
| Control then trial |                    +1.68 ms |           30.57 / 37.20 |         26.95 / 38.30 |
| Trial then control |                    −0.37 ms |           28.59 / 38.12 |         28.64 / 41.26 |

Control and trial same-build matched variation was 4.24 and 3.28 ms. Shelf p95 rose in each order. The trial failed the initial shelf screen and the independent catalog timing pairs were skipped. Its packed catalog build and marked input ZIP remain available for reproduction.

## Retained geometry validation screen

The separate field probe verified the required shelf updates on all 30 moves. Its lighter timing sibling reduced median retained-layout validation from 1.75 to 1.29 ms and median preparation from 7.01 to 6.03 ms. First apply to required submission fell from 23.52 to 22.79 ms in those marked launches.

| Order              | Trial matched median saving | Control median / p95 ms | Trial median / p95 ms |
| ------------------ | --------------------------: | ----------------------: | --------------------: |
| Control then trial |                    −0.64 ms |           28.91 / 38.96 |         30.43 / 38.82 |
| Trial then control |                    +0.82 ms |           29.57 / 38.87 |         29.49 / 37.85 |

All 120 unmarked shelf moves scored. Same-build variation was 3.79 ms for control and 2.41 ms for the trial. The small preparation gain did not produce repeatable earlier swaps. Stop at the shelf screen. Keep the exact independent packed artifact available for replay.

## Host-mutation publication screen

The packed Node shelf ran two fresh processes per build in alternating launch orders. Static-title medians were 0.516 and 0.443 ms for control and 0.465 and 0.538 ms for the trial. Changing-title medians were 0.323 and 0.294 ms for control and 0.316 and 0.324 ms for the trial. Intrinsic-title medians favored the trial in the first order by 0.230 ms and in the second by 0.021 ms. Intrinsic p95 rose in both orders. The 42 scoped tests include callback publication, child removal, ref cleanup and abandoned renders. Drop the prototype before physical timing. It introduced a new host element for each visually stable update.

## Cold input and settled appearance follow-up

In a fresh matched CPU-profile lane, React's first Down took 27.62 ms from program receipt to native-focus transaction start. The profiler captured 24 stacks in that interval, including 11 with directional dispatch and zero with React render or young GC. Second Down spent 0.58 ms in the same interval. The Solid profile measured 5.45 ms on first Down and 0.44 ms on second. After the first React focus apply, the distinct interval to the next content submission took 21.15 ms and included seven sampled render stacks, four with preparation and three with young GC. The profile uses an attached inspector and has its own trace cohort.

The extra two mounted catalog rows cost 99.19 and 99.79 ms in synchronous field preparation on separate paced and immediate probes. Native writes took 9.62 and 9.68 ms. The immediate key reached the program thread at 88.23 ms and completed the linked focus apply at 113.06 ms. The paced key reached the program thread at 2.23 ms and applied focus at 30.48 ms. The 240 ms pacing isolates the persistent key-path cold cost from the mounting overlap.

Two fresh exact React launches reproduced the same 1920 × 1080 settled catalog JPEG and native tree. Each accepted the image after two consecutive identical image and XML captures. Decoded comparison found zero differing pixels and Route 9 had the expected blue highlight. The first capture pilot returned a premature image and was excluded. These samples describe settled appearance. First-visible pixels remain unmeasured.

## Input-path screens and startup layout attribution

Both input trials verified all seven scored native field states in their own marked ZIPs. Each ordinary timing comparison used four fresh launches and scored all 28 paced Downs. First Select transport shifted by less than 0.15 ms in either order for either trial.

| Trial                      | Matched median swap saving, two orders | First Down apply saving, two orders | Trial p95, two orders | Control p95, two orders |
| -------------------------- | -------------------------------------: | ----------------------------------: | --------------------: | ----------------------: |
| SDK key delivery closure   |                       +5.51 / −0.70 ms |                    −4.06 / −3.16 ms |         58.74 / 58.69 |           54.43 / 56.87 |
| Directional search scalars |                       +0.19 / −0.18 ms |                    +7.95 / −8.61 ms |         51.25 / 56.90 |           58.76 / 48.97 |

The SDK closure trial's measured first callback-to-dispatch span was 8.63 ms, compared with 6.84 ms in the previously marked control. The trial's same-build matched variation was 8.77 ms and first Down and p95 both regressed in each order. The directional search trial preserved target selection in 100,000 generated host cases, but the separate marked search-to-request interval remained about 5 ms. Its first Down gain switched to a comparable loss in the reverse order. Both trials are rejected for the default renderer. The source, exact ZIPs, marked field proofs and individual steps remain available.

The two additional exact layout probes found 34 allocated Yoga nodes and no measurement callbacks during the five-to-seven-row expansion. The paced and immediate probes spent 20.01 and 19.88 ms constructing the Yoga tree, 58.46 and 58.78 ms computing, and 10.68 and 10.86 ms reading and freeing it. No existing row was retained. The layout measurements justify two distinct candidates that target existing geometry reuse and the setup cost of each fresh Yoga node.

## Shared primitive identity screen

The separate native field proof passed all 30 shelf moves. The trial's marked identity phase was 1.79 ms across 24 Pressables, compared with 1.48 ms in the earlier control marker. The marked trial moved the median swap 1.68 ms later than its exact unmarked sibling. Packed Node results showed mixed medians and p95 above 12 cards.

| Order              | Trial matched median saving | Control median / p95 ms | Trial median / p95 ms |
| ------------------ | --------------------------: | ----------------------: | --------------------: |
| Control then trial |                    +0.19 ms |           29.54 / 39.51 |         30.27 / 38.33 |
| Trial then control |                    +0.47 ms |           29.41 / 34.42 |         28.64 / 36.50 |

All 120 unmarked shelf moves scored. Matched same-build variation was 2.12 ms for control and 2.55 ms for the trial. The trial fell within variation and p95 switched direction. The independent packed catalog remains available for replay. The trial ended at the shelf screen.

## Startup layout screens

The fixed horizontal-row change retained five existing groups in each marked expansion. It allocated 24 Yoga nodes and spent 81–82 ms in field preparation. The fresh-node style change still allocated 34 nodes, cut tree construction from about 20 ms to 14–15 ms, and spent about 95 ms in preparation. Removing the redundant detach calls cut Yoga release from 8.21 ms to 2.70 ms in a separate marked pair. Computation remained about 59 ms, and reading the rectangles stayed about 2.7 ms.

| Trial                 | Immediate first apply saving, two orders | Paced matched swap saving, two orders | Trial paced p95, two orders | Control paced p95, two orders |
| --------------------- | ---------------------------------------: | ------------------------------------: | --------------------------: | ----------------------------: |
| Fixed horizontal rows |                       +14.16 / −26.50 ms |                      −1.44 / −2.04 ms |               57.44 / 55.37 |                 56.00 / 53.33 |
| Fresh Yoga node style |                       −13.42 / +13.45 ms |                      −0.35 / −1.89 ms |               49.03 / 60.48 |                 54.48 / 46.83 |
| Yoga release calls    |                                        — |                      −4.06 / −1.24 ms |               57.82 / 51.86 |                 57.63 / 54.18 |

Each trial scored 28 of 28 paced Downs against its own verified native-field proof. The trials failed the repeatability gate. Immediate input and host-observed destination timing were mixed for both scenarios that had paired immediate launches. In the full SDK flow, the release trial remained 4.55 and 1.96 ms slower on the matched later-Down interval from first apply to required submission. The later apply-to-render and render-to-swap intervals stayed within 0.03 ms in both orders at the matched median. An extra first Select transport sample was unlinked in one fixed-row control. That diagnostic exclusion did not remove a paced Down from the comparison.

## Startup timing conditions

The stock SDK bytecode build contained the same exact JavaScript as the ordinary sibling. Its installer verified the upload and the run expired before a native Scene or any input. The console capture had no lines. The original channel was restored. Both tested bytecode builds left the device's source compilation policy unresolved.

Four exact React launches compared 70 and 25 ms readiness polling. The faster poll observed the first destination 156 and 69 ms earlier on the host. It sent the key to the program thread 103 and 120 ms earlier relative to key-down, while the device first apply took 30 and 13 ms longer from key-down. The marked startup traces show separate overlap and first-use costs that explain why the measured interval can shift. This was a diagnostic perturbation of the observation cadence. The standard paced cohort retained its original input schedule.

The secondary exact-control repeatability check uses 14 shelf launches and 16 holdout launches. The median of the matched absolute pairwise differences was 3.39 ms for the shelf and 2.30 ms for the holdout. For holdout first Down it was 2.68 ms, with a 9.57 ms 95th percentile across pairwise differences. These comparisons reuse launches to describe variation. The trial decisions use the originally paired launches.

A separate exact shelf probe matched all 30 moves. Each move called font identity five times, which took 0.15 ms at the median. The five font lookups took 0.20 ms and the three metrics calls took 0.23 ms, with nested calls included in the respective spans. No measured move invoked font preparation. The probe moved the matched median swap 1.11 ms later than an unmarked launch. Font identity is a smaller source of work than the native width measurements seen on wrapping titles.

## Public catalog transfer and detailed key path

The independent initializer catalog used the same entry source for each packed trial. Eleven cold transfer attempts yielded two successful controls. One passed after a verified reboot. The two successful controls reached the expected Card 3 in 526 and 523 ms after the host sent Right. Eight attempts stopped at native Scene readiness and one stopped before initial Card 1. Failures occurred on both candidate and exact control artifacts. The comparison provides no measured transfer, and all eleven attempts verified restoration of the original channel.

The subsequent exact holdout recovered after a verified reboot. With the 1,500 ms idle delay, first apply was 28.82 ms and second apply was 3.47 ms. In a separate detailed marked launch, SDK program receipt to the first JS key callback took 4.11 ms, then 0.19 ms for second Down. First callback to key-session entry took 2.79 ms and the key normalization body took 0.04 ms. From the application adapter to input dispatch took 2.66 ms, dispatch to directional handling took 2.96 ms, and React batch entry to the observer method took 2.84 ms. The remaining search entry to focus request interval was 4.65 ms. A boundary Up incurred similar entry delays. Its following Down applied in 2.79 ms, with each recorded function-entry gap between the JS callback and search below 0.06 ms. The measured intervals locate the first-use cost across several calls. The exact virtual-machine activity remains unresolved.

The marked collection probe linked every paced Down to its required SDK submission. Inside that boundary, the collection body spent 1.69 ms at the median. It processed 48 frames on each move. Frame construction accounted for 0.39 ms, visible-range selection for 0.19 ms, and host cell element construction for 0.52 ms. This narrows the opportunity for frame-scan changes. The marked first-apply-to-required-submission interval ranged from 21.90 to 28.33 ms.

## Direct SDK callback screen

The SDK callback normalizes keys directly into the existing app remote entry. The unmarked holdout had seven successful Downs in each of four launches. A separate field probe attributed all seven complete states to their second apply. Fifty-three focused host tests and both type configurations passed. Same-build median absolute matched variation was 2.47 ms for retained and 2.77 ms for the trial.

| Launch order     | Retained median / p95 ms | Trial median / p95 ms | Matched median saved ms | First apply saved ms | First eligible swap saved ms |
| ---------------- | -----------------------: | --------------------: | ----------------------: | -------------------: | ---------------------------: |
| retained → trial |            31.07 / 47.04 |         30.41 / 50.30 |                   −0.22 |                −2.66 |                        −3.25 |
| trial → retained |            31.58 / 53.89 |         35.29 / 50.92 |                   −1.29 |                 4.43 |                         2.97 |

The change failed the first-Down repeatability and median gates. All 28 primary endpoints and four first Select SDK delivery endpoints were present. The runtime stays at `d4f751b`.

## Fresh fixed-row child geometry hypothesis

The separate authored-shape probe recorded 25, 25, 26 and 34 Yoga inputs. None called text measurement. In the largest solve, seven rows each had an explicit 720 × 96 box, a 96 × 96 image and a label with width 600 that stretched to the row height. The earlier fixed-row reuse trial could omit children only after a committed layout. This trial derives leaf rectangles for newly mounted fixed rows too, with the enclosing Yoga solve still placing and sizing each row. It falls back to the full solve when authored fields, baseline alignment, or resulting row bounds cannot prove that derivation. The prediction is an expansion below 80 ms by taking fourteen child nodes out of the solve. Immediate input must benefit when that expansion overlaps it, and the paced sequence must preserve all fields and tails.

## Empty observer path repeat

The separate 1,500 ms diagnostic reduced the first React batch-to-empty-observer gap from about 2.84 ms to 0.05 ms. The first pair in each order showed a first-Down swap saving of 11.14 and 6.86 ms, while the all-move matched medians lost 3.39 and 4.57 ms. The next pair in each order showed first-Down swap changes of +3.46 and −1.98 ms and all-move medians of +7.07 and +4.95 ms. All 56 paced moves and the separate seven-state field proof passed. Control same-build variation over the four launches ranged from 2.43 to 8.00 ms across six matched comparisons. The initial first-Down effect faded with fresh launches and the aggregate effect changed direction.

The two immediate-input pairs improved linked apply by 5.72 and 46.82 ms. The host-observed launch-to-destination intervals changed by −147 and +168 ms. In the first order the trial's key reached the program thread 129 ms later and spent 133 ms less from program receipt to focus submission. The movement between phases reflects startup overlap, and the host observation failed to reproduce a benefit. The runtime trial is rejected. The raw comparison contains the per-move phases and first vs later Downs.

## Separate shared-input warmup

A standalone Up release was acknowledged by ECP. No matching Roku key event appeared before the two Downs, so it did not isolate the directional release path. The unchanged Route 1 predicate passed before and after the command. The diagnostic patch and original trace are preserved. [Roku External Control Protocol](https://developer.roku.com/dev/docs/external-control-api)

The idle catalog then received one valid Rewind before the same 1,500 ms first-Down deadline. Rewind executed the shared SDK delivery, key normalization, application adapter, dispatch, React batch and observer path. It left Route 1 selected and had no linked native apply or directional search. Across both fresh orders, first Down applied in 18.59 and 13.67 ms after Rewind, compared with 31.57 and 24.11 ms after the idle control. Program receipt to submission accounted for 12.95 and 10.41 ms of the 12.98 and 10.44 ms changes. No scored fixture receives this prelude.

The separate detailed trial put the first Down after Rewind at 18.87 ms to apply and 16.75 ms from program receipt to submission. Shared callback entries were within 0.06 ms. Entry to the directional branch, the observer-to-search boundary, and search entry to request still took 5.65, 4.96 and 5.19 ms. On the second Down those intervals were 0.045, 0.048 and 0.531 ms. These traces support distinct first-use work in the shared and directional paths.

Eleven exact immediate-input launches had a focus apply between 101.11 and 186.01 ms. Every trace contained an earlier unrelated apply. Key delivery and the following program interval had a descriptive correlation of −0.88. Same-fixture matched absolute first-apply differences had a median of 31.39 ms, and host destination observations had a median absolute difference of 191.91 ms. These differences reuse launches. They describe variability in the startup diagnostic rather than an independent estimate of the scored endpoint.

The exact public catalog also passed all 24 regular deep-route trials, eight each of Down, reversal and paced input. Each trial verified Detail and focus and offset after Back. This single-launch journey is separate from the earlier cold-restart transfer attempts.

Roku documents a device-token requirement for sideloaded Hermes bytecode and a sideload-only optimization flag introduced in tooling 2.20.0. The campaign kept SDK 2.19.1 and tested the flag in a manifest-only diagnostic. The JavaScript, asset and font bytes matched the exact control. The channel launched, first apply took 32.12 ms, and the connected console provided no optimizer confirmation. The token status and optimization support on this device remain unverified. [Roku SDK dev command](https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-advanced-rk-dev)

### Directional call consolidation hypothesis

The retained directional input methods `dispatchDirection` and `navigate` each have one caller. Consolidate them inside existing dispatch and React batching to remove two call boundaries that precede search. Preserve observer delivery and snapshots, reentrancy fences, queued direction and Select order, repeat cancellation, native focus ownership, and the same bound executor. The prelude measured the remaining directional cold work after shared dispatch became warm. A smaller gap needs to repeat in ordinary unmarked input and beyond the immediate startup boundary. This trial excludes the earlier direct SDK callback and observer changes.

## Fresh fixed-row child geometry screen

The trial matched pinned Yoga rectangles and measurement calls on the four recorded trees and 5,000 generated layouts. It passed 191 focused host tests and both type configurations. The separate marked expansion confirmed seven row boxes and 20 Yoga nodes, down from 34. Field preparation fell from 99.60 to 72.06 ms. Yoga construction fell from 20.01 to 9.96 ms, compute from 58.46 to 42.84 ms, and reads and cleanup from 10.68 to 5.75 ms. Native field writes stayed near 9.5 ms.

| Order                    | Matched paced median saved ms | First paced swap saved ms | First immediate apply saved ms | Host launch to first observed destination saved ms |
| ------------------------ | ----------------------------: | ------------------------: | -----------------------------: | -------------------------------------------------: |
| retained → trial         |                         −3.71 |                     +7.01 |                         −23.93 |                                               +101 |
| trial → retained         |                         +0.66 |                     +2.83 |                          +2.01 |                                               +294 |
| retained → trial, repeat |                         −6.51 |                     −6.51 |                          −5.88 |                                               +365 |
| trial → retained, repeat |                         −4.97 |                     −4.97 |                          −1.97 |                                                −50 |

The first paced improvement reversed on repeat. The repeat tail increased from 51.18 to 57.69 ms and from 52.36 to 57.33 ms. The end-to-end result rejected retention despite the measured startup preparation saving. All 56 paced moves scored. An initial JavaScript-marked copy failed native field admission and supplied zero field endpoints. The corrected BrightScript-only field copy attributed all seven required states to their second apply. Both runs restored the original channel. The unchanged public catalog built with the trial archive. The trial closed at the holdout gate.

## Retained shelf field preparation follow-up

A separate marked shelf diagnostic aligned all 30 moves. Its median React render and reconciliation time was 13.73 ms, field preparation 6.29 ms, native writes 1.27 ms, and retained geometry validation 1.69 ms. Geometry stayed settled. Each move checked 78 realized host nodes in the stable commit path, with ten mutated nodes, three to five prepared nodes, and three or four requiring native writes. The corresponding scan median and p95 were 0.51 and 0.85 ms. Native focus preview was unused. The same pass measured 0.18 ms for placement admission, 0.21 ms for assembling affected nodes, and 0.52 ms for the placement walk. The marked launch's matched swap median was 1.25 ms above its unmarked reference.

The SDK trace omitted the initial probe's late event arguments. A second marked build split those values across two events and provided both timing and counts for every move. The emitter places the entire realized-node loop behind a JavaScript function because the optional focus-preview branch captures the current node in a callback. Moving that comparison out of the loop is a distinct candidate with a measured upper bound. The sparse path already restricts its placement and layout work to affected nodes on this workload.

## Holdout layout eligibility and settled shelf

The independent holdout admission trace verified retained geometry in the preparation before every one of its seven required submissions. The observed preparations took 2.10–6.64 ms. Each of the five later misses came from a structural row-window change. Their full Yoga preparations took 112.95–149.47 ms, beginning 34.51–56.40 ms after the already completed qualifying swaps. This locates those rebuilds outside the paced endpoint. The earlier startup probe observed a separate rebuild that did overlap immediate input.

Two exact shelf launches settled on `shelf-0` with the title “Selected Card 1”. Each matched two consecutive native trees and two consecutive 1920 × 1080 JPEGs. The native tree and JPEG digests match across launches, and their decoded pixel difference is zero. This adds an independent settled appearance check alongside the catalog captures. First-visible pixels remain unmeasured.

## Directional call consolidation screen

The isolated source passed 113 focused tests and both type configurations. A differential test matched all 12,480 deterministic events against the signed retained input implementation, including repeats, queued activation, reentrant observer cancellation, replacement, retirement and fake timers. The exact packed candidate is `c8bd790807e20690b826e25469547098d0d1460f0d8da6552c31affe974fd218`. The shelf, holdout and unchanged public catalog kept identical image/font members and package manifests apart from source map digests.

| Fresh pair               | Holdout matched median saving ms | Holdout first swap saving ms | Holdout p95 retained / trial ms | Shelf matched median saving ms | Shelf p95 retained / trial ms |
| ------------------------ | -------------------------------: | ---------------------------: | ------------------------------: | -----------------------------: | ----------------------------: |
| retained → trial         |                            +4.01 |                        +4.37 |                   54.97 / 50.60 |                          +1.10 |                 37.71 / 38.80 |
| trial → retained         |                            +3.78 |                        +9.33 |                   55.75 / 46.41 |                          −0.35 |                 37.83 / 38.19 |
| retained → trial, repeat |                            +0.93 |                        +1.72 |                   52.30 / 50.58 |                          +0.65 |                 37.57 / 37.76 |
| trial → retained, repeat |                            +4.65 |                        +4.65 |                   57.18 / 52.53 |                          +1.06 |                 37.04 / 37.40 |

All 56 holdout and 240 shelf moves scored, with separately verified native applies for all seven and all 30 required states respectively. Later holdout keys saved a median 0.65–3.01 ms between first apply and required submission. The later first-apply change was between −0.01 and +0.38 ms. The swap following the required apply changed by less than 0.06 ms in each later-turn matched median. The post-apply change remains to be explained because the source edit precedes the focus apply. First Select SDK delivery changed by at most 1.06 ms across the eight complete transport endpoints. The shelf estimates sit within its 2.92–5.15 ms same-build variation.

In the separate marked idle pairs, dispatch-to-direction and observer-to-search fell from about 3 ms each to 0.07 and 0.03 ms. Entry to dispatch and to observers took longer. Total first linked apply improved 3.43 ms in one order and regressed 3.62 ms in the other.

Four immediate-input pairs changed first linked apply by −53.33, −27.52, +6.58 and −1.96 ms, where positive is time saved. Host launch-to-first-destination changed by −24, +239, −59 and −7 ms. This diagnostic remains within substantial startup variation and did not establish a launch benefit.

In the unchanged public catalog, one exact control stopped during developer-channel termination before input and supplied no timed endpoints. The full pair was repeated with fresh launches. All five completed launches passed six regular deep-route checks. The completed order pairs saved 3.55 and 3.93 ms from program delivery to focus submission. The first linked focus apply saved 22.87 ms in one order and lost 67.23 ms in the other because delivery shifted by +19.30 and −71.17 ms. The first content swap exceeded its valid diagnostic window in one launch per completed pair. These regular startup results establish a repeated program interval change. The device endpoint during ordinary startup varied across orders.

A separate public diagnostic waited 1,500 ms after native Card 1 readiness before sending the same first Right. Focus apply improved 6.98 and 6.12 ms in the two orders, of which 7.06 and 6.32 ms were between program receipt and focus submission. SDK receipt varied by at most 0.17 ms. The linked content swap also moved earlier by 6.20 and 6.84 ms. All four launches passed six deep-route checks. One prior launch was excluded before input when the device reported an idle Roku shell. One completed launch needed a separate SDK restoration recovery after capture. [Settled public diagnostic](public-settled-directional.json)

The public linked content swaps were diagnostic and lacked a separate first-turn native field proof. This supports advancing the directional trial to ordinary packed comparisons. The default stays at `d4f751b` pending those measurements and qualification.

## Stable native field loop screen

The follow-up replaced the preview-only subscription callback with a loop inside the existing preview guard. The pinned SDK output removed the per-node generated function call. Native order, subscription equality checks, full-layout fallback and commit ordering stayed intact. The exact package passed 58 focused tests and both type configurations.

| Order            | Marked median scan saved ms | Matched swap median saved ms | Retained median / p95 ms | Trial median / p95 ms |
| ---------------- | --------------------------: | ---------------------------: | -----------------------: | --------------------: |
| retained → trial |                      +0.096 |                        +0.43 |            29.42 / 41.86 |         28.75 / 37.87 |
| trial → retained |                      +0.085 |                        +0.44 |            29.46 / 39.12 |         30.03 / 38.77 |

All 120 unmarked moves and the 30-state native proof passed. Both marked comparisons retained the same affected-node counts. The ordinary matched same-build variation was 2.31 ms for retained and 2.14 ms for the trial. The small scan reduction reached the marked boundary and the ordinary swap gain remained within measurement variation. The separate independent holdout package built and the trial closed at the shelf gate.

## Held-out post-apply investigation

Two separately marked holdout pairs attributed all seven Down states in each launch. First Down reached its qualifying swap 5.91 ms sooner in the initial order and 0.27 ms sooner in reverse. Across the later six Downs, the paired median saved 6.26 and 4.77 ms between React render entry and field preparation entry. Preparation saved 0.11 and 0.03 ms. The sum of eligible-render wait and render-to-swap changes was under 0.04 ms in each pair. The marked later swaps moved earlier by matched medians of 9.16 and 5.24 ms. [Marked phase measurements](hill-climb-marked-phases.json)

Independent 1 kHz CPU captures cut the first program-receipt-to-focus interval by 7.93 and 2.76 ms. No first-turn sample in this interval included React rendering or GC. Later apply-to-content submission fell by 2.06 and 0.77 ms using the within-launch medians. Later render-root stack counts fell from 92 to 81 and from 89 to 75. The sampled GC count fell from 21 to 15 in one order and rose from 12 to 15 in the other. Sample categories overlap. These observations locate the repeatable later interval before native field preparation, and the source change occurs before the first focus apply. The experiment has yet to establish a causal link between those two intervals. [CPU capture comparisons](hill-climb-cpu-profiles.json)

## Native-state and appearance admission for the race

Fresh separate BrightScript probes assigned the required native applies for all 30 shelf moves and all seven catalog Downs on each of retained React, the directional trial and full-title Solid. Each proof ZIP changed one BrightScript scene member from the corresponding ordinary ZIP. The six launches restored the original channel. The ordinary directional fixtures preserved every image and font compared with retained React. Their manifests differed only in the source-map digest.

The unmarked directional shelf and catalog settled to the same native trees and 1920 × 1080 JPEGs as retained React. The shelf settled on Card 1 and the catalog on Route 9. Both decoded comparisons had zero differing pixels. First-visible pixels remain unmeasured. [Native proof and settled comparisons](pre-race-native-proof.json)

## Later-Down spacing diagnostic

The same retained catalog waited 750 ms before the six later Downs in a separate diagnostic. First Down stayed at 240 ms. The later within-launch focus-apply-to-next-submission median improved by 3.54 ms in one order and regressed by 0.31 ms in reverse. Post-apply young GC stack counts rose by one and six. There was no repeatable reduction in that interval or in GC samples. Both longer-wait runs changed the observed apply sequence at Route 5. Their linked CPU and delivery intervals remain available, while a field-attributed swap comparison with the 240 ms route is unmeasured. An earlier run lost ECP and the profiler at Route 5 and its entire pair was replaced. [Longer-wait diagnostic](holdout-spacing-diagnostic.json)

## Retained React render and mutation budget

Four additional phase-marked captures separated synchronous render return, React commit entry, mutation and field preparation. The retained later-turn render median was 15.77 ms in one order and 16.84 ms in reverse. Corresponding mutation medians were 0.97 and 0.82 ms. Preparation through the required SDK submission took 7.38 and 7.05 ms. In this probe the directional trial took 0.38 and 3.55 ms longer in the matched later render interval, and its later qualifying swaps were 1.50 and 4.45 ms slower. The earlier marked savings did not reproduce when the probe changed. The retained render interval remains a measured cost, and its response to the trial remains unresolved.

Four separate Pressable probes observed the same 7–11 Pressables per turn, the same function-style invocation counts, and all seven native endpoints. The marked later-turn median savings attributable to the timed Pressable phases were +0.12 ms and −0.12 ms. The selected per-launch Pressable timings had medians of 2.22–2.56 ms. These probes support investigating the broader React render work for the next later-turn improvement. [Render, mutation and Pressable probes](holdout-render-and-mutation.json)

## Fresh same-build calibration

The eight unmarked A/A calibration launches were separate from the final race. Shelf median absolute matched differences were 4.46 ms on retained React and 4.80 ms on the directional trial. The corresponding p95 differences between launches were 2.40 and 3.58 ms. On the catalog, the median matched differences were 0.91 and 0.73 ms, and the p95 differences were 0.99 and 8.44 ms. In all four catalog launches, first Down was the worst of seven. These spreads show why the order-specific launch tails matter alongside matched medians.

Two additional instrumented retained catalog launches measured later-turn function-component bodies, including the hooks called inside the bodies, at 11.65 and 14.44 ms within synchronous renders of 17.58 and 22.40 ms. The React hook wrapper outside those bodies took 0.40 and 0.47 ms. The measured child reconciliation spans took 1.93 and 2.89 ms, and fiber completion took 0.84 and 1.02 ms. The clocks and counters in this probe can affect render duration. The Pressable probe above supplies the narrower phase timings. [Same-build and fiber calibration](pre-race-calibration.json)

## Rapid-route preflight

Both ordinary public consumers passed the immediate Select probe. They reached “Mountain route 40” and returned focus to Card 40 at offset 1,320. Both marked nine-Down consumers observed all nine native focus destinations in order and exactly one activation of Card 64. They settled on “Mountain route 64” and returned focus and offset 2,520 after Back. The strict marked trace gate failed on both builds with two of nine eligible swaps measured per build. [Rapid-route preflight](pre-race-deep-correctness.json)
