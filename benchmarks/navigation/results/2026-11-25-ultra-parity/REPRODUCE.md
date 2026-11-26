# Reproduce the Ultra navigation qualification

Run from the standalone repository with its pinned Node, pnpm and SDK.
The original input ZIPs and raw launches are under
`.local/focus-latency-20261125` and `.local/ultra-navigation-parity`.
Set `STAGE` to an existing private output directory. Use the exact archived ZIPs to repeat a measured build. A rebuild can vary
in ZIP metadata. The package archive itself repacks deterministically.

```sh
RUN="$PWD/.local/ultra-navigation-parity"
PRIOR="$PWD/.local/focus-latency-20261125"
BASE="$PRIOR/artifacts"
git verify-commit e738b90 d4f751b e9e5aea
shasum -a 256 -c benchmarks/navigation/results/2026-11-25-ultra-parity/SHA256SUMS
```

The experiments have runtime patches, packed archives, consumer
build receipts, regression logs and exact ZIPs in `RUN`. To rebuild one in a
fresh checkout of the control, apply its patch, check types and tests, and
pack the selected source. Use the resulting archive with the same consumer
recipes.

```sh
pnpm install --frozen-lockfile --registry=https://registry.npmjs.org
git apply "$RUN/continuation.patch" # Or shared-width.patch, native-direction.patch or label-wrap.patch
pnpm typecheck
pnpm pack --out "$STAGE/runtime.tgz"

ROKU_SHELF_WORKLOAD=catalog ROKU_SHELF_MARKS=0 ROKU_SHELF_ACTIVATION=0 \
  node benchmarks/shelf/prepare.mjs "$STAGE/runtime.tgz" "$STAGE/shelf" react
ROKU_SHELF_WORKLOAD=catalog ROKU_SHELF_MARKS=0 ROKU_SHELF_ACTIVATION=0 \
  node benchmarks/shelf/prepare.mjs "$BASE/control-runtime.tgz" "$STAGE/solid" solid-full
node benchmarks/navigation/holdout/prepare.mjs "$BASE/control-runtime.tgz" "$STAGE/holdout-reference"
node benchmarks/navigation/holdout/prepare.mjs "$STAGE/runtime.tgz" "$STAGE/holdout-candidate" react
node benchmarks/consumers/prepare.mjs "$STAGE/runtime.tgz" "$STAGE/catalog" catalog
```

## Replay and score

Configure the device through the public SDK developer login and set
`ROKU_BENCHMARK_HOST`, `ROKU_LEASE_DIR` and `TRACE_PROCESSOR`.
Use the device's shared serial-keyed lease directory. The lab verifies the
rollback ZIP against the installed channel before changing it. The verified
reboot option is available for isolated pre-input startup failures.
Keep each launch directory fresh.

```sh
RK="$PWD/node_modules/.bin/rk"
ROLLBACK="$BASE/rollback.zip"
node benchmarks/navigation/lab.mjs warm react "$BASE/control-shelf.zip" "$ROLLBACK" "$STAGE/react" \
  --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
node benchmarks/navigation/lab.mjs warm solid "$BASE/solid-full.zip" "$ROLLBACK" "$STAGE/solid" \
  --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"

python3 benchmarks/navigation/suite.py compare "$RUN/exact-shelf-reference-pairs.json" --post-apply
python3 benchmarks/navigation/suite.py compare "$RUN/continuation-four-pairs.json" --post-apply
python3 benchmarks/navigation/suite.py compare "$RUN/shared-width-screen-pairs.json" --post-apply
python3 benchmarks/navigation/suite.py compare "$RUN/native-direction-shelf-four-pairs.json" --post-apply
python3 benchmarks/navigation/suite.py compare "$RUN/label-wrap-shelf-four-pairs.json" --post-apply
python3 benchmarks/navigation/holdout-compare.py "$RUN/exact-holdout-reference-pairs.json"
python3 benchmarks/navigation/holdout-compare.py "$RUN/continuation-holdout-pairs.json"
python3 benchmarks/navigation/holdout-compare.py "$RUN/label-wrap-holdout-screen-pairs.json"
```

Use fresh launches in both orders for each runtime comparison. The field
observer is a separate ZIP made with `benchmarks/navigation/probe.py`.
Use `warm-fields` on the shelf and `holdout-fields` with `--holdout` on the
image-backed screen. The comparison uses `warm` and `holdout-timing` on
unmarked ZIPs. Use `holdout` for the unpaced replay.

For the subsequent-input comparison, use the recorded block manifest and
export the key transport from each exact journey trace.

```sh
TRANSPORT="$STAGE/holdout-transport"
mkdir "$TRANSPORT"
jq -r '.blocks[] | .control,.candidate' "$RUN/native-direction-holdout-eight-pairs.json" |
  while IFS= read -r launch; do
    "$TRACE_PROCESSOR" -q benchmarks/navigation/deep/transport.sql \
      "$RUN/$launch/journey/device.perfetto-trace" > "$TRANSPORT/$launch.csv"
  done
python3 benchmarks/navigation/holdout-compare.py "$RUN/native-direction-holdout-eight-pairs.json" \
  --transport-dir "$TRANSPORT"
```

```sh
python3 benchmarks/navigation/mark-turns.py "$BASE/control-shelf.zip" "$STAGE/react-turn.zip" react
node benchmarks/navigation/lab.mjs warm react "$STAGE/react-turn.zip" "$ROLLBACK" "$STAGE/react-turn" \
  --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
"$TRACE_PROCESSOR" -q benchmarks/navigation/turns.sql "$STAGE/react-turn/journey/device.perfetto-trace" \
  > "$STAGE/react-turn.csv"
python3 benchmarks/navigation/turns.py "$STAGE/react-turn/journey" "$STAGE/react-turn.csv" \
  "$STAGE/react-turn.zip.json" --exact "$STAGE/react/journey"
```

Use `solid` for the matching Solid probe. Use `--font` for the separate
native font-cost probe, `--retained` for the retained-layout traversal or
`--fiber` for the component and reconciliation probe.

```sh
node benchmarks/navigation/lab.mjs warm react "$BASE/control-shelf.zip" "$ROLLBACK" "$STAGE/cpu" \
  --restore-dev --cpu-profile --rk "$RK" --processor "$TRACE_PROCESSOR"
python3 benchmarks/navigation/shelf-profile.py "$STAGE/cpu" --exact "$STAGE/react/journey"
```

For the first holdout key, use `benchmarks/navigation/holdout/mark-start.py`,
`holdout-timing` and `benchmarks/navigation/holdout/startup.sql`.

## Resources and route gates

```sh
for loop in idle focus eviction detail; do
  ROKU_CATALOG_RESOURCE_LOOP="$loop" ROKU_CATALOG_SAMPLE_PERIOD_MS=12000 \
  ROKU_CATALOG_IDLE_SAMPLE_MS=30000 \
    node benchmarks/navigation/lab.mjs catalog react "$BASE/control-catalog.zip" \
      "$ROLLBACK" "$STAGE/resource-$loop" --restore-dev --rounds 4
done

python3 benchmarks/catalog/mark-resource.py "$BASE/control-catalog.zip" "$STAGE/heap.zip"
ROKU_CATALOG_RESOURCE_DIAGNOSTICS=1 ROKU_CATALOG_CHECKPOINT_EVERY=3 \
ROKU_CATALOG_MIDPOINT_IDLE_ROUND=9 ROKU_CATALOG_IDLE_SAMPLE_MS=30000 \
  node benchmarks/navigation/lab.mjs catalog react "$STAGE/heap.zip" "$ROLLBACK" \
    "$STAGE/heap" --restore-dev --rounds 18
python3 benchmarks/catalog/resource-inventory.py "$STAGE/heap/journey"

ROKU_CATALOG_CHECKPOINT_EVERY=9 ROKU_CATALOG_IDLE_EVERY_ROUNDS=9 \
  ROKU_CATALOG_IDLE_SAMPLE_MS=30000 \
  node benchmarks/navigation/lab.mjs catalog react "$BASE/control-catalog.zip" "$ROLLBACK" \
    "$STAGE/resource-extended" --restore-dev --rounds 72
python3 benchmarks/catalog/resource-inventory.py "$STAGE/resource-extended/journey"

ROKU_CATALOG_CHECKPOINT_EVERY=3 ROKU_CATALOG_IDLE_SAMPLE_MS=300000 \
  node benchmarks/navigation/lab.mjs catalog react "$BASE/control-catalog.zip" "$ROLLBACK" \
    "$STAGE/resource-long-idle" --restore-dev --rounds 18
python3 benchmarks/catalog/resource-inventory.py "$STAGE/resource-long-idle/journey"

ROKU_CATALOG_CHECKPOINT_EVERY=18 ROKU_CATALOG_IDLE_EVERY_ROUNDS=18 \
  ROKU_CATALOG_IDLE_SAMPLE_MS=30000 \
  node benchmarks/navigation/lab.mjs catalog react "$BASE/control-catalog.zip" "$ROLLBACK" \
    "$STAGE/resource-double" --restore-dev --rounds 144
python3 benchmarks/catalog/resource-inventory.py "$STAGE/resource-double/journey"

ROKU_CATALOG_RESOURCE_LOOP=eviction ROKU_CATALOG_SAMPLE_PERIOD_MS=12000 \
  ROKU_CATALOG_IDLE_SAMPLE_MS=30000 \
  node benchmarks/navigation/lab.mjs catalog react "$BASE/control-catalog.zip" "$ROLLBACK" \
    "$STAGE/resource-eviction-heap" --restore-dev --rounds 4 --heap-snapshot
node --max-old-space-size=3072 benchmarks/catalog/heap-reachability.mjs "$STAGE/resource-eviction-heap"

python3 benchmarks/navigation/deep/mark-directions.py "$BASE/control-catalog.zip" \
  "$STAGE/deep-fields.zip" --sustained
node benchmarks/navigation/lab.mjs deep-long react "$BASE/control-catalog.zip" "$ROLLBACK" \
  "$STAGE/deep" --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
node benchmarks/navigation/lab.mjs deep-long-fields react "$STAGE/deep-fields.zip" "$ROLLBACK" \
  "$STAGE/deep-fields" --restore-dev --rk "$RK" --processor "$TRACE_PROCESSOR"
```

Run `deep-second` and `deep-triple` with the exact catalog. Generate the
missed-focus copy from the exact shelf with `probe.py --recovery`.
The independent resize ZIP is built by applying the retained resize
fixture patch to a scratch holdout checkout and preparing it from the
exact retained archive. Use the same archive with the package-owned
`images` and `settings` consumer recipes.

Keep the score JSON when the strict swap gate returns a nonzero exit.
Read the settled nine-Down, activation and Back checks separately from
the individual swap endpoints. Read the terminal restoration receipt and
verify the installed rollback, closed playback and released lease.

```sh
node benchmarks/navigation/verify-restoration.mjs "$ROLLBACK" "$STAGE/final-restoration.json"
```
