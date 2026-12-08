# Trial ledger

Saved = champion minus candidate, in ms (positive is faster). Shelf launches:
four candidate and four champion, alternating C B B C C B B C. Image catalog:
two and two, C B B C. "Quick" trials ran no gates.

| Trial              | Change (commits)                         | Against | Shelf saved median / p95 | Catalog saved median / p95 | Gates                                      | Decision                        |
| ------------------ | ---------------------------------------- | ------- | -----------------------: | -------------------------: | ------------------------------------------ | ------------------------------- |
| layout-boundary    | Fixed-box layout (09f22b4)               | start   |    +6.7 / +7.2 (bug run) |        +2.6 / −3.4 (1 + 1) | quick                                      | not used (launch-directory bug) |
| bytecode probe     | Precompiled Hermes bytecode              | —       |                        — |                          — | channel did not run                        | closed (needs Roku token)       |
| layout-full2       | Fixed-box layout (09f22b4)               | start   |              +6.7 / +7.2 |               −1.2 / −11.2 | smoke timed out on a wedged device         | reject (catalog p95)            |
| layout-series-full | + in-flow boxes and three layout fixes   | start   |              +6.6 / +6.5 |                +1.4 / +4.2 | storage relaunch timed out                 | superseded by combo2            |
| scroll-q           | Overscan lag (b3d8eef)                   | start   |              +1.6 / +0.5 |              +91.0 / +98.1 | quick                                      | reworked (see combo1)           |
| render-q           | Fewer Pressable hooks (68782c8)          | start   |              +1.2 / +1.1 |                +0.4 / −4.8 | quick                                      | reject (under 1.5 ms)           |
| combo1-full        | layout series + overscan lag + task stop | start   |              +7.3 / +7.5 |             +90.8 / +103.3 | catalog route failed: window short at rest | reject                          |
| combo2-full        | layout series + task stop                | start   |              +6.3 / +7.9 |                +1.0 / −2.1 | pass                                       | **accept**                      |
| scroll2-full       | overscan lag + fill after 400 ms quiet   | combo2  |              −0.0 / +0.6 |              +91.0 / +98.6 | pass (storage rerun after reboot)          | accept (exploratory rule)       |
| fieldplan2-q       | Commit field planning (2 commits)        | combo2  |              +0.2 / +1.4 |                +0.2 / +7.0 | quick                                      | reject (no gain)                |
| render3-q          | Fewer hooks + further Pressable trimming | combo2  |              +3.0 / +1.5 |                +0.3 / +0.9 | pass (storage rerun after reboot)          | accept                          |
| final-full         | combo2 + scroll2 + render3 (b54dcd0)     | combo2  |              +3.3 / +2.2 |              +88.5 / +99.0 | pass (smoke rerun after reboot)            | **accept**                      |

An interrupted run of field planning against the start (`fieldplan-q`) was
replaced by `fieldplan2-q`. The Ultra wedged 17 times; `wedges.txt` in the raw
data lists each one.
