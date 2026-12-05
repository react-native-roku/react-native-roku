# SDK-host memory gate

Run the gate with a host Hermes CLI that reports HBC 96. It uses the
production Roku SDK build of the changing-catalog TV Reference fixture,
with a simulated firmware API. Run dependency and SDK code offline.

```sh
pnpm perf:memory --hermes /path/to/hermes --output .local/memory-current
pnpm perf:memory --hermes /path/to/hermes --output .local/memory-baseline \
  --runtime /path/to/a188acb3-worktree
```

`ROKU_HERMES_EXECUTABLE` can supply the CLI path. The runtime worktree
must be clean, its dependencies installed, and the output directory
fresh. Use the second command to run this gate against a revision that
predates the script.

The gate runs planned and direct at 720p and 1080p, using the same ten
guarded navigation cycles. It compares settled Home object bytes after
two explicit collections at cycles 5 and 10. An independent direct
process weakly registers Elements as the packed renderer retires them.
That process keeps census allocations out of the heap measurement.

Every checkpoint must have zero live retired Elements and at most
2 MiB more settled Home object heap in direct. The report in `gate.json`
records the runtime, packed archive hashes, measurements and each
threshold result. A completed red run writes the report and exits with
status 1. A build or replay error leaves its log in the output
directory. These measurements cover the SDK's JavaScript ownership
under the simulated firmware. Device RSS has its own qualification.
