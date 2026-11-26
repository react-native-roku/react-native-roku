# Replay the eight-hour Roku Ultra campaign

Use the standalone worktree and Node 24.18.1, pnpm 11.23.0 and Roku SDK 2.19.1. Set `ORIGINAL` to the original standalone checkout and `STAGE` to an existing private directory with adequate capacity. The evidence includes the exact macOS arm64 trace processor used for scoring. Its SHA-256 is recorded in `race-raw-verification.json`.

```sh
REPORT=benchmarks/navigation/results/2026-11-25-ultra-eight-hour
HISTORY="$ORIGINAL/.local"
EVIDENCE="$HISTORY/ultra-navigation-eight-hour-20261125"
TRACE_PROCESSOR="${TRACE_PROCESSOR:-$EVIDENCE/tools/trace_processor_shell}"
PRIOR="$HISTORY/focus-latency-20261125/artifacts"
ARCHIVED="$HISTORY/ultra-navigation-parity"
ROLLBACK="$PRIOR/rollback.zip"
RK="$PWD/node_modules/.bin/rk"
git verify-commit d4f751b e9e5aea
git show 2554d5728053141e0dd82cd00be7876bd4433a13:benchmarks/navigation/solid_report.py > "$STAGE/solid_report.py"
python3 "$REPORT/verify-reference.py" "$HISTORY" "$TRACE_PROCESSOR" "$STAGE/solid_report.py"
python3 benchmarks/navigation/suite.py compare "$ARCHIVED/exact-shelf-reference-pairs.json" --post-apply
python3 benchmarks/navigation/holdout-compare.py "$ARCHIVED/exact-holdout-reference-pairs.json"
```

The archived reference launches pair the same unmarked package-owned routes. The previously marked shelf and holdout artifacts establish which SDK apply contains all required fields. Device key receipt, SDK program-to-render transactions and the linked render and swap use the device clock. Treat the render-to-program direction as asynchronous. [Roku SDK Perfetto profiling](https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-runtime-and-debugging-perfetto-profiling)

## Compiler inspection

The checkout and consumer lock own the toolchain. The compiler trial's generated source is experiment evidence. It replaces the identity hook only at the Pressable call site in a disposable producer checkout.

```sh
export ROKU_SHELF_WORKLOAD=catalog ROKU_SHELF_MARKS=0 ROKU_SHELF_ACTIVATION=0
node benchmarks/shelf/prepare.mjs "$PRIOR/control-runtime.tgz" "$STAGE/compiler-control" react
mkdir "$STAGE/compiler-probe"
node "$REPORT/compiler-probe.cjs" src/react-native/primitives.ts "$STAGE/compiler-control/react" "$STAGE/compiler-probe"
mkdir "$STAGE/compiler-producer"
git archive ceb6b54 | tar -x -C "$STAGE/compiler-producer"
cp "$STAGE/compiler-probe/primitives-identity-trial.ts" "$STAGE/compiler-producer/src/react-native/primitives.ts"
(cd "$STAGE/compiler-producer" && pnpm install --frozen-lockfile && pnpm typecheck && pnpm pack --out "$STAGE/identity-runtime.tgz")
cp -R benchmarks/shelf "$STAGE/compiler-off-recipe"
node --input-type=module -e '
  import { readFileSync, writeFileSync } from "node:fs";
  const file = process.argv[1];
  const config = JSON.parse(readFileSync(file));
  config.reactCompiler = false;
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
' "$STAGE/compiler-off-recipe/react/roku.config.json"
node "$STAGE/compiler-off-recipe/prepare.mjs" "$STAGE/identity-runtime.tgz" "$STAGE/identity-compiler-off" react
unzip -p "$STAGE/identity-compiler-off/react.zip" source/compiled/index.js | rg -n 'function usePressableIdentity|usePressableIdentity\(|function Catalog\('
```

Probe receipts and exact tested ZIPs prove the built program. A fresh SDK ZIP may differ in archive metadata. Use the exact ZIPs for timing equivalence.

## Physical reference launches

Configure the registered Ultra through the public SDK developer login. Set `ROKU_BENCHMARK_HOST` and the serial-keyed `ROKU_LEASE_DIR` shared with all device jobs. The settings on this Ultra reported 1080p UI. Each launch below takes and releases the lease and verifies the installed rollback ZIP and idle playback on its way out. Choose fresh per-launch paths and let higher-priority jobs run between launches.

```sh
export ROKU_BENCHMARK_OUTPUT_MODE='1080p UI reported by device-info'
node benchmarks/navigation/lab.mjs warm react "$PRIOR/control-shelf.zip" "$ROLLBACK" "$STAGE/warm-react" \
  --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
node benchmarks/navigation/lab.mjs warm solid "$PRIOR/solid-full.zip" "$ROLLBACK" "$STAGE/warm-solid" \
  --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
node benchmarks/navigation/lab.mjs holdout-timing react "$PRIOR/control-holdout.zip" "$ROLLBACK" "$STAGE/holdout-react" \
  --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
node benchmarks/navigation/lab.mjs holdout-timing solid "$ARCHIVED/holdout-fixtures/solid.zip" "$ROLLBACK" "$STAGE/holdout-solid" \
  --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
node benchmarks/navigation/verify-restoration.mjs "$ROLLBACK" "$STAGE/terminal-restoration.json"
```

See the prior [Ultra reproduction notes](../2026-11-25-ultra-parity/REPRODUCE.md) for exact comparison manifest formats, field probe generation, CPU profiles, correctness journeys, recovery, and repeated-navigation resource samples.

## Mounted binding trial and first-input diagnostic

The private campaign evidence directory contains `mounted-dependencies/runtime.patch`, `mounted-dependencies/ordering-test.patch`, exact archive and ZIPs, and marked field proofs. To rebuild the trial from `ceb6b54` use `git apply` with both patches in a fresh producer. Keep the shelf compiler settings above for the score. The unmarked comparisons use the same `warm` and `holdout-timing` recipes with the trial ZIPs. Use a separate `warm-fields` and `holdout-fields` replay of the corresponding field probes. The runtime trial failed the independent catalog screen.

Use `holdout-startup` for the diagnostic only, with a fresh destination each time. It applies the same native Route 1 readiness predicate and sends two Downs. Set `ROKU_HOLDOUT_STARTUP_NOOP_UP=1` to insert an Up that must keep Route 1. The delay is measured from the host readiness observation to first Down and includes the optional Up. The launch timing includes the SDK recorder setup and polling. Host timing and Perfetto device-clock timing are separate.

```sh
ROKU_HOLDOUT_STARTUP_DELAY_MS=240 ROKU_HOLDOUT_STARTUP_NOOP_UP=1 \
  node benchmarks/navigation/lab.mjs holdout-startup react "$PRIOR/control-holdout.zip" "$ROLLBACK" "$STAGE/first-down-probe" \
    --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
python3 benchmarks/navigation/holdout_startup.py "$STAGE/first-down-probe/journey"
```

If a lab run retained its lease after a failed restoration, allow the runner to exit. Use the failed fixture ZIP, the exact original ZIP, and that run's UUID from its retained lease entry. Recovery uses the same lab installer and checks, has no navigation journey, and takes its own recovery claim while retaining the original shared lease until native restoration passes.

```sh
node benchmarks/navigation/lab.mjs holdout-startup react "$PRIOR/control-holdout.zip" "$ROLLBACK" "$STAGE/recover-original" \
  --restore-dev --recover-run="$FAILED_RUN_ID"
node benchmarks/navigation/verify-restoration.mjs "$ROLLBACK" "$STAGE/recovery-verification.json"
```

## Separate text and compilation probes

The wrapped-line search trial is under `wrapped-line-bound` in the private evidence directory. Apply `textLayout.ts.patch` and `textLayout.test.ts.patch` to `ceb6b54` to reproduce it. Its unchanged consumers use `benchmarks/shelf/prepare.mjs` and `benchmarks/navigation/holdout/prepare.mjs` with the trial archive. The width diagnostic uses `benchmarks/navigation/mark-turns.py --font` and `benchmarks/navigation/turns.py`. Use the exact unmarked candidate launch as the scorer's `--exact` input to show the marked launch's perturbation. The trial failed independent transfer.

The AOT diagnostic uses a fresh ordinary holdout packed from the exact control. It runs the pinned SDK in that consumer's prepared `.roku` project with `rk build --debug --compile-ts --local --out-dir`. Set `HERMES_PATH` to the private `startup-aot/hermes-unoptimized` wrapper, `CAMPAIGN_HERMESC` to the bundled SDK compiler, and `CAMPAIGN_COMPILER_INPUTS` to a fresh digest log. The wrapper records the SDK's JavaScript digest and passes `-O0` to Hermes. The ordinary and bytecode siblings contained the same JavaScript. Both device bytecode launches stopped before input, and neither was used for a score.

The geometry comparison uses `geometry-validation/runtime-v2.patch` and its packed shelf and holdout inputs. Use `mark-turns.py --retained` on the exact control and trial shelf ZIPs for the separate field-preparation comparison. The retained and trial layout probes use 30 moves each. Exact shelf timing and field-probe commands are above.

The host publication trial is under `commit-bound-pressable`. Build the trial with its `runtime.patch` from `ceb6b54` and produce a host-only prepared shelf using `node benchmarks/shelf/prepare.mjs ARCHIVE DESTINATION host` with `ROKU_SHELF_WORKLOAD` unset. Run `node benchmarks/shelf/host.mjs HOST_WORKSPACE NEW_OUTPUT shelf --timing-only` once per fresh process and keep launch order. The older structural tap has an anchor mismatch on the exact retained package. The independent timing lane uses the authentic packed sources and no structural taps.

## Phase sampling and settled captures

Set `EVIDENCE` to the private `ultra-navigation-eight-hour-20261125` directory inside the standalone checkout's `.local`. It contains the diagnostic scripts, exact inputs and raw captures referenced by `phase-and-appearance.json`. The retained packed inputs can be checked with `shasum -a 256 -c SHA256SUMS` from `$EVIDENCE/replay-inputs`.

```sh
SHELF="$EVIDENCE/device/pressable-phase-control/journey"
PYTHONPATH=benchmarks/navigation python3 "$EVIDENCE/pressable-phases/analyze.py" "$SHELF" \
  "$EVIDENCE/pressable-phases/control.csv" "$EVIDENCE/pressable-phases/control.zip.json" \
  "$EVIDENCE/pressable-phases/control-turns.json"

PROFILE="$EVIDENCE/device/holdout-cpu-react"
PYTHONPATH=benchmarks/navigation python3 "$EVIDENCE/holdout-profile.py" "$PROFILE" "$PROFILE/journey/transport.csv"

node benchmarks/navigation/lab.mjs holdout react "$PRIOR/control-holdout.zip" "$ROLLBACK" "$STAGE/appearance" \
  --restore-dev --capture-settled --rk "$RK" --processor "$TRACE_PROCESSOR"
node "$EVIDENCE/compare-settled.mjs" "$EVIDENCE/device/capture-retained-catalog-repeat" \
  "$EVIDENCE/device/capture-retained-catalog-reference"
```

Use `--cpu-profile` only in a separate `holdout-timing` replay. Match the exact scored inputs when estimating probe perturbation. The JPEG comparison is a repeatable appearance check on settled states. It does not measure the first-visible frame.

The key-delivery and directional-search trial directories contain fresh paired manifests. Use `python3 benchmarks/navigation/holdout-compare.py "$EVIDENCE/key-delivery/pairs.json" --transport-dir "$EVIDENCE/key-delivery/transport"` and the equivalent `directional-search` path. Both manifests require the independently verified marked field artifacts and exact unmarked ZIPs. The timing JSON includes the seven individual Down moves for every launch. The separate startup probe records host time to observe each destination alongside device-clock timing from its key press.

```sh
DETAIL="$EVIDENCE/startup-diagnostics"
LAUNCH="$EVIDENCE/device/yoga-preparation-240"
"$TRACE_PROCESSOR" -q "$DETAIL/detailed-phase.sql" "$LAUNCH/journey/device.perfetto-trace" \
  > "$STAGE/yoga-phases.csv"
python3 "$DETAIL/layout-window.py" "$LAUNCH" "$STAGE/yoga-phases.csv" \
  "$DETAIL/control-yoga-preparation.zip.json"

PYTHONPATH=benchmarks/navigation python3 "$DETAIL/compare-startup.py" \
  "$EVIDENCE/fixed-horizontal-row/immediate-pairs.json"
```

The layout probe works from the marked preparations of each exact archive. `layout-window.py` verifies the installed ZIP and captures every solve during the first five-to-seven-row expansion, including a fallback solve if one occurs. `compare-startup.py` verifies both launch orders and restores the startup scores from raw traces. Host-observed readiness and destination timing include recorder setup and ECP polling. The device first-focus apply and provisional last-apply swap use separate boundaries.

The optional `ROKU_HOLDOUT_STARTUP_POLL_MS` setting applies only to `holdout-startup`. Leaving it unset uses 70 ms. The comparison under `startup-diagnostics/readiness-poll-pairs.json` pairs exact 70 and 25 ms launches against the same native Route 1 predicate. Ordinary paced holdout comparisons use the default replay. Their full device phases, including the first eligible render start and swap, are exported by `holdout-compare.py` from the saved attribution flows.

`startup-diagnostics/delivery-windows.py` uses `detailed-phase.sql` to line up the JS key phases with Perfetto's SDK delivery flow. Pass the launch directory, its CSV and `control-delivery-path.zip.json`. `window-phases/analyze.py` takes the marked launch, its `phases.sql` CSV, `control.zip.json`, the original holdout field proof and the launch's export from `deep/transport.sql`. The initializer catalog uses `catalog-cold` under the same lease. `terminal-inputs/public-transfer.py "$EVIDENCE"` collects all attempts and verifies the restoration receipts before summarizing readiness.

The direct key-session trial applies `$EVIDENCE/direct-key-session/runtime.patch` to a disposable producer at `ceb6b54`. Its `pairs.json` uses the ordinary holdout recipe in both launch orders and a separate native field proof. Export each raw device transport with `deep/transport.sql` into that trial's `transport` directory, then rerun `holdout-compare.py` with `--transport-dir`. The previous per-key closure trial and this callback-entry trial are separate packed inputs.

The layout shape probe lives under `$EVIDENCE/layout-shape`. Given the marked `device/layout-shape-holdout` launch, export its device trace with `shape.sql`. Invoke `analyze.py LAUNCH CSV control.zip control.zip.json` from that directory. The script verifies the marked installation against its exact source receipt and records each Yoga tree and its measurement callback count.

The empty-observer trial's `repeat-pairs.json` contains two fresh pairs in each order. Run `holdout-compare.py` against it to recover all 56 paced device moves from the original traces. Run `startup-diagnostics/compare-startup.py` against `empty-observer-path/immediate-pairs.json` for the four immediate fixtures and their separate diagnostic endpoints. The marked idle trace is under `device/empty-observer-path-delivery`. Its source and extraction recipe are in `empty-observer-path`.

For the separate shared-input diagnostic, set `ROKU_HOLDOUT_STARTUP_NOOP_REWIND=1` for the exact same `holdout-startup` replay with `ROKU_HOLDOUT_STARTUP_DELAY_MS=1500`. Measure both launch orders with `startup-diagnostics/rewind-pairs.json`. The detailed marked launch recorded under `device/rewind-entry-proof` must have one linked Rewind, keep Route 1 and show zero Rewind-linked native applies. The ordinary unmarked timing replays do not set either prelude option.

The unsuccessful release-only diagnostic is reproducible with `startup-diagnostics/release-probe.patch` in a disposable checkout of `f5b67d1`. Use `ROKU_HOLDOUT_STARTUP_RELEASE_UP=1` on the separate startup replay. The manifest-only optimization trial is rebuilt with `on-device-optimizer/mark.py EXACT_ZIP NEW_ZIP` and measured with `ROKU_STARTUP_DIAGNOSTICS=1`. Check the actual console for a firmware confirmation before interpreting it as optimized JavaScript. `startup-diagnostics/immediate-control-variation.py` recalculates the separate exact-control variability from raw device launches and their restoration receipts.

The fresh fixed-row trial lives under `fixed-row-leaves`. Apply `runtime.patch` to `ceb6b54`. Rebuild the same locked shelf, holdout and public catalog consumers from the trial archive, and use `holdout-native-fields.zip` for separate required-state attribution. Replay `paced-repeat-pairs.json` with `holdout-compare.py` and `immediate-repeat-pairs.json` with the startup diagnostic scorer. Extract the full startup marked layout trace from `device/fixed-row-leaves-yoga-240` with `detailed-phase.sql` and `layout-window.py`. The host differential uses the exact shape JSON and the archived `host-differential.test.ts`.

The `sparse-preparation` probe analyzes a separate exact shelf marker. Run `phases.sql` with the trace processor on `device/sparse-preparation-shelf-v2`, then invoke `analyze.py LAUNCH CSV control-v2.zip EXACT_SHELF.zip` from the private campaign sources with the navigation module on `PYTHONPATH`. The canonical `turns.py` score from the same marked launch aligns phases to the SDK submission and eligible swap.

For the holdout layout-admission trace, use `layout-diagnostics/admission.sql` and `deep/transport.sql` on `device/holdout-layout-admission-control`. With the navigation directory on `PYTHONPATH`, run `layout-diagnostics/analyze-admission.py LAUNCH MARKERS TRANSPORT MARKED_ZIP EXACT_ZIP FIELD_PROOF`. The field proof is the existing native seven-state `holdout-timing.json`. The analyzer ties every preparation to its required submission and completed eligible swap.

The shelf appearance check replays `warm` twice on the exact archive with `--capture-settled`. Compare `device/capture-retained-shelf-01` and `device/capture-retained-shelf-02` with `compare-settled.mjs`. Use the receipt and XML for the settled title and native focus. Their device sequences are separate from the performance comparisons.

The directional call trial under `direction-call-fusion` has the isolated source patch, exact package and three packed consumers. Rebuild the host differential by placing the archived `differential.test.ts` under the producer's `src/react-native` and copying the retained `NativeInput.ts` alongside it as `NativeInput.retained.ts`. Use the native-only `shelf-fields.zip` and `holdout-fields.zip` for separate marked attribution. `shelf-repeat-pairs.json` and `repeat-pairs.json` retain both launch orders twice. For first Select, export `deep/transport.sql` separately then use `holdout-compare.py --transport-dir`. `immediate-repeat-pairs.json` uses the separate frozen startup diagnostic.

The public transfer runs use the unchanged initializer catalog and the existing `deep-second` journey with `ROKU_SECOND_REPEATS=2` for each launch. Feed each saved launch and exact ZIP to `direction-call-fusion/public-first.py` with the navigation modules on `PYTHONPATH`. It verifies replay integrity and restoration, then scores the first two Right presses from the existing program delivery flow. The linked public content swap is diagnostic because that first public turn has no separate native field attribution.

The native stable-field trial lives under `stable-field-loop`. Apply its small `runtime.patch` to `ceb6b54`, and compare the saved emitted `commitStableFields` bodies. The two compact shelf probe events use the same extraction recipe as the retained `sparse-preparation` probe. Run `matched-phases.py` on the four marked phase JSON files and `suite.py compare PAIRS --post-apply` on the unmarked `pairs.json`. The separate `shelf-field-proof.json` verifies every required native state.

For the separate settled public comparison, also set `ROKU_SECOND_FIRST_IDLE_MS=1500` on both exact public `deep-second` fixtures. The delay begins at the native Card 1 readiness observation. It does not change the default replay. Run `PYTHONPATH=benchmarks/navigation python3 "$EVIDENCE/direction-call-fusion/compare-public.py" "$EVIDENCE" settled`. The scorer includes the pre-input exclusion, the verified matching rollback after the one recovery, and the content-swap diagnostic.

## Post-apply directional diagnosis

Export `deep/transport.sql` from the four separate `hill-profile-holdout-*` and `hill-reverse-profile-*` runs. Use the private `holdout-profile.py LAUNCH TRANSPORT_CSV` to verify the 1 kHz capture receipt and match the program delivery and content windows. `hill-climb/summarize-profiles.py` takes the output directory and the four profile JSON stems in launch order.

For the four marked companion launches, export `startup-diagnostics/detailed-phase.sql` and `deep/transport.sql` from the same raw trace. Run `layout-diagnostics/hill-turns.py LAUNCH MARKERS TRANSPORT MARKED_ZIP NATIVE_FIELD_JSON` with `PYTHONPATH=benchmarks/navigation`. Exact control uses `layout-diagnostics/control-admission.zip` and the original retained seven-state field proof. The trial uses `direction-call-fusion/holdout-admission.zip` and the separate `direction-call-fusion-holdout-fields` native route. `hill-climb/compare-turns.py` compares the saved named output files by destination and emits both launch orders.

## Fresh native proofs before the scored race

Use the six separate `preflight-fields-*` captures. The ordinary and marked ZIP identities are recorded in `pre-race-native-proof.json`. From the standalone source checkout run `PYTHONPATH=benchmarks/navigation python3 "$EVIDENCE/final-race/preflight-summary.py" "$EVIDENCE"` to verify admission. `make-fields.py --fresh` builds exact manifest associations for the holdout.

Compare unmarked appearance separately with `compare-settled.mjs`. The shelf uses `capture-retained-shelf-01` and `preflight-capture-direction-shelf`. The holdout uses `capture-retained-catalog-reference` and `preflight-capture-direction-holdout`. Compare each pair's `settled.xml` byte for byte as well.

For the separate pacing experiment, use `holdout-timing --cpu-profile` with the exact retained catalog. Set `ROKU_HOLDOUT_DIAGNOSTIC_DOWN_MS=750` only on the longer-wait launches. The replay writes `holdout-spacing.json` for that setting and the ordinary scorer rejects its pacing. Analyze each profile with `holdout-profile.py`, then use `hill-climb/summarize-profiles.py` and `hill-climb/compare-spacing.py` for the two saved orders. The latter attempts native field attribution and records the reason when the observed apply sequence differs from the ordinary native probe.

The finer post-focus timing uses `hill-climb/react-commit/mark.py` on each of the earlier admission ZIPs. Extract `detailed-phase.sql` and `deep/transport.sql` from `hill-commit-*` and run `react-commit/analyze.py LAUNCH MARKERS TRANSPORT ZIP NATIVE_FIELD_JSON`. It admits only one ordered phase sequence between first apply and required submit per Down. The four `hill-pressable-*` runs use the companion `hill-climb/pressable/mark.py` and `phases.sql`, then its `analyze.py` with the same argument order. `pressable/compare.py` combines both launch orders by destination.

Recompute the separate A/A calibration with `PYTHONPATH=benchmarks/navigation python3 "$EVIDENCE/hill-climb/unmarked-noise.py" "$EVIDENCE"`. It binds both launches of each pair to the same exact ZIP and keeps these launches out of the race. To replay the two retained fiber-budget captures, use the control ZIP under `hill-climb/fiber-budget` and export its `budget.sql` and `deep/transport.sql`. The same directory contains `mark.py` and `analyze.py LAUNCH MARKERS TRANSPORT ZIP NATIVE_FIELD_JSON`. Use the fresh marked retained holdout proof for the field JSON.

The rapid-route preflight replays `deep-triple` on the two exact ordinary public ZIPs. Replay `deep-long-fields` with each variant's `terminal-inputs/long-fields.zip` to observe the ordered native focus, exact activation count and return offset. The preflight's strict intermediate-swap gate and its settled checkpoints are available in `pre-race-deep-correctness.json` and each launch's `direction-score.json`.

## Recompute the fresh race from evidence

Run the scorers from the isolated campaign checkout. Each manifest points to unmarked launches in actual order and to the separate holdout native proof. Before recalculating timings, re-extract the accepted Perfetto traces with the pinned processor and the archived verifier.

```sh
export PYTHONPATH=benchmarks/navigation
race="$EVIDENCE/final-race"
python3 "$race/verify-raw.py" "$EVIDENCE" "$TRACE_PROCESSOR" "$race"/*-manifest.json
for manifest in "$race"/*-shelf-manifest.json; do
  name=${manifest##*/}
  python3 benchmarks/navigation/suite.py compare "$manifest" --post-apply > "$STAGE/${name%-manifest.json}-score.json"
done
for manifest in "$race"/*-holdout-manifest.json; do
  name=${manifest##*/}
  python3 benchmarks/navigation/holdout-compare.py "$manifest" > "$STAGE/${name%-manifest.json}-score.json"
  python3 "$race/transport-phases.py" "$manifest" "$TRACE_PROCESSOR" "$STAGE/transport" > "$STAGE/${name%-manifest.json}-transport.json"
done
```

The launch journals retain all attempts. Rebuild a balanced manifest with `make-manifest.py JOURNAL SCENARIO LEFT_ROLE RIGHT_ROLE` and add `--attribution FIELD_SPEC` for holdout. Its field specifications live beside the corresponding holdout journals. The paired scorers report native-gated completed swaps. The optional transport report gives key receipt and dispatch intervals for each Down and for first Select.

The launch-level catalog intervals can be recomputed with `final-race/build-budgets.py "$EVIDENCE/final-race"` from the per-cohort score and transport JSON. For the decoded component samples, use `hill-climb/render-stack-ownership.py LAUNCH TRANSPORT NATIVE_FIELD_JSON` on the same four 1 kHz profile captures. Then run `node hill-climb/resolve-render-owners.mjs EVIDENCE EXACT_ZIP OWNER_JSON...` with the paths under the evidence root. It verifies the packaged program and resolves anonymous sampled frames to the same `forwardRef` wrapper under both possible location origins. Unresolved sample positions remain in the output.

## Retained qualification replay

The exact ten gate inputs and hashes are listed in `terminal-inputs/retained-gates.tsv` and `terminal-inputs/retained-gate-artifacts.sha256`. Use the shared lease and the same package-owned `lab.mjs` command used for measurement, substituting the named gate and ZIP. The activation-enabled shelf builds use `ROKU_SHELF_WORKLOAD=catalog ROKU_SHELF_MARKS=0 ROKU_SHELF_ACTIVATION=1` with the exact retained package. `probe.py` adds the native reversal observer or the separate forced-recovery hook. The ordinary scored shelf uses its original settings.

The retained compiler-off shelf is under `retained-compiler-off/shelf/react.zip`. Its independent consumer recipe sets `reactCompiler` to false. Use a fresh folder and `--capture-settled` for the compiler-off and resize gates. The terminal public repeat uses `ROKU_SECOND_REPEATS=2`. Use `--home-before-launch` for the verified Home retries and add `--reboot-before` for the recorded confirmed cold starts. Reboot verification, native startup outcomes and the original channel receipts appear under their individual launch folders.

```sh
export PYTHONPATH=benchmarks/navigation
(cd "$EVIDENCE" && shasum -a 256 -c terminal-inputs/retained-gate-artifacts.sha256)
python3 "$EVIDENCE/terminal-inputs/summarize.py" "$EVIDENCE" retained
python3 "$EVIDENCE/terminal-inputs/verify-traced-gates.py" "$EVIDENCE" "$TRACE_PROCESSOR"
node benchmarks/navigation/verify-restoration.mjs "$ROLLBACK" "$STAGE/final-rollback-check.json"
```

The terminal host logs, independent restoration and regenerated trace checks are indexed in [the qualification report](QUALIFICATION.md). The private evidence root contains `evidence-sha256.txt` for the exact inputs, patches and primary raw receipts. `checks/terminal-receipts-sha256.txt` covers the preserved trace processor and terminal proofs.
