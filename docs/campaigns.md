# Device performance campaigns

A campaign is a block of device time spent testing one or more renderer changes
on a physical Roku. Campaigns are expensive and easy to over-read. These rules
keep them short, decisive, and reviewable.

## Before you start: write the plan

Copy the template below into `benchmarks/<suite>/results/<date>-<name>/PLAN.md`
and commit it **before** the first measured launch. Changing the metric,
threshold or stopping rule after seeing data turns a test into a search; if you
need to, write down why and treat the result as exploratory.

```markdown
# <Campaign name> plan

- Question: one sentence. ("Does memoizing poster rows cut later-Down latency on the image catalog?")
- Change under test: commit or archive SHA-256 of the candidate and of the baseline.
- Primary metric: one metric and endpoint. (e.g. key-down to completed swap, later Downs, matched median per launch)
- Minimum effect worth shipping: e.g. 2 ms on the matched median, and no p95 regression above 3 ms.
- Workloads: primary workload, plus one transfer workload and one regression guard.
- Device(s): model, firmware, output mode. Include a lower-end model when the change targets memory or CPU.
- Design: A/A launches to measure noise first, then at least N candidate/baseline pairs in both orders.
- Stopping rule: the number of launches, or the time box, after which you decide.
- Decision rule: ship if the effect beats the A/A noise and the minimum effect on the primary
  workload, transfers to the second workload, and the guard does not regress.
- Time box: hours of device time.
```

## While it runs

- Freeze the font, SDK, output mode, package and fixture versions.
- Keep failed launches and missing samples in the results; never drop them silently.
- Change one thing per build.
- Run the host checks (`pnpm check:fast`, and the packed lanes for candidates you
  might keep) before spending device time on a build.

## Reporting

Report the matched median, p95, worst case and failed inputs per launch, with
bootstrap confidence intervals on the matched differences. With seven moves per
launch, the per-launch p95 is the worst move — say so rather than calling it a
tail estimate.

End with a decision: **ship**, **reject**, or **inconclusive (stop)**. An
inconclusive result after the time box is a valid outcome; it is not a reason
to extend the campaign with new hypotheses on the same data.

## What goes in git

Commit the plan, a short `README.md` with the decision and the summary numbers,
and a `SHA256SUMS` file listing the raw files. Store raw traces, scorecards and
per-launch JSON outside the repository (a GitHub release asset or CI artifact)
and record where they are in the README.

`build/benchmark-data.test.mjs` enforces this for new result directories: each
needs a `README.md`, no single file may exceed 64 KiB, and the directory may not
exceed 256 KiB in total. The five directories from November 25, 2026 predate
the rule and are exempt.
