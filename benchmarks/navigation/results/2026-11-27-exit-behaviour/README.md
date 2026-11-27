# Channel exit behaviour, November 27, 2026

Roku Ultra 4850X, firmware 16.0.4, SDK 2.19.1. Each cycle launched the
installed developer channel, let it idle for 3 seconds, then either sent ECP
`POST /exit-app/dev` or pressed Back over ECP. The BrightScript console was
read for the `UI: Exiting '...'` line, its exit reason and `AppExitComplete`;
`query/active-app` showed when the channel was gone.

| Channel                             | Close             | Cycles | Exit line after | Reason             | Channel gone after |
| ----------------------------------- | ----------------- | -----: | --------------: | ------------------ | -----------------: |
| `hello-roku` built from this branch | ECP `exit-app`    |      3 |    5061–5084 ms | `EXIT_SYSTEM_KILL` |       5085–5141 ms |
| Full-title Solid shelf (same SDK)   | ECP `exit-app`    |      3 |    5061–5118 ms | `EXIT_SYSTEM_KILL` |       5090–5145 ms |
| Another React channel (Player beta) | ECP `exit-app`    |      3 |    5060–5081 ms | `EXIT_SYSTEM_KILL` |       5092–5143 ms |
| `hello-roku` built from this branch | Back on root view |      2 |         no exit | —                  |      still running |
| Full-title Solid shelf              | Back on root view |      2 |         no exit | —                  |      still running |

Every SDK channel tried behaves the same: an ECP close takes about 5.1 s and
ends in a system kill, and Back on the root view does not close the channel.
The ECP Back request itself was acknowledged (HTTP 202) after about 5 s for
both channels. During the day's lab work, repeated sideload, launch and close
cycles left the device unable to start any channel 46 times until a reboot;
this happened with every channel type the lab used.

These are observations of the platform on one device and firmware, not a
statement about Roku internals. The raw per-cycle JSON is outside the
repository in `.local/solid-parity-climb-20261127/exit/`; [SHA256SUMS](SHA256SUMS)
lists it.
