# Replay the eight-hour Roku Ultra campaign

Use the standalone worktree and Node 24.18.1, pnpm 11.23.0 and Roku SDK 2.19.1. Set `ORIGINAL` to the original standalone checkout, `STAGE` to an existing private directory, and `TRACE_PROCESSOR` to the exact executable listed in the raw-verification JSON. Keep `STAGE` on a volume with adequate capacity.

```sh
REPORT=benchmarks/navigation/results/2026-11-25-ultra-eight-hour
HISTORY="$ORIGINAL/.local"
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
