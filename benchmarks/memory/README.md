# SDK-host memory gate

Run the gate with a host Hermes CLI that reports HBC 96. It uses the
production Roku SDK builds of changing-catalog TV Reference and
TVInputDemo, with a simulated firmware API. Run dependency and SDK
code offline. Have a local clone containing the TVInputDemo commit
registered in `compatibility/north-star/apps.json` and the cached
dependencies for an offline install.

```sh
pnpm perf:memory --hermes /path/to/hermes --output .local/memory-current \
  --tv-input-demo /path/to/tv-input-demo
pnpm perf:memory --hermes /path/to/hermes --output .local/memory-baseline \
  --runtime /path/to/a188acb3-worktree --tv-input-demo /path/to/tv-input-demo
```

`ROKU_HERMES_EXECUTABLE` can supply the CLI path. The runtime worktree
must be clean, its dependencies installed, and the output directory
fresh. The app path defaults to the north-star app cache's
`tv-input-demo` directory. The gate stages the registered Git tree
and installs the chosen renderer's packed snapshot without editing
the app checkout. Use the second command to run this gate against a
revision that predates the script.

The gate runs Direct at 720p and 1080p, using the same ten
guarded navigation cycles. It compares settled Home object bytes after
two explicit collections at cycles 5 and 10. TVInputDemo measures
the return to About after each of cycles 1, 5 and 10, using the
registered open-and-dismiss journey. An independent direct process
weakly registers Elements as the packed renderer retires them. That
process keeps census allocations out of the heap measurement.

Every settled checkpoint must have zero live retired Elements. Heap growth is
limited to 2 MiB above the first settled measurement of each workload and
resolution. For a cross-build comparison, pass `--baseline PATH/TO/gate.json`
from a passing run. The gate then applies the same limit against the prior
Direct measurement at each matching resolution and cycle. The report in `gate.json`
records the runtime, packed archive hashes, measurements and each
threshold result. A completed red run writes the report and exits with
status 1. A build or replay error leaves its log in the output
directory. These measurements cover the SDK's JavaScript ownership
under the simulated firmware. Device RSS has its own qualification.
