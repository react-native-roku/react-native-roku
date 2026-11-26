# Default React navigation on the Roku Ultra

The control is signed runtime `d4f751b6f6365e06a40ceb1610ad3667872c47f4`.
Its exact archive SHA-256 is
`6eb59875d6d5df01097214037902170df531b998cf09a718ca4fd7fc23f7af57`.
The campaign started from report `e738b90`. The earlier Pressable trial
remains isolated on `renderer/focus-latency-trial` at `e9e5aea`.

The frozen practical-parity margins are 2 ms at the median and 3 ms at p95.
The repeat unit is a fresh launch in each order. The endpoint is device
key-down to the first completed SDK swap whose render began after the
required native fields applied. First visible pixels are unmeasured.

## Where the time goes

The positive focus callback arrived about a quarter of a millisecond after
the first native apply in React and full-title Solid. The first large
difference came after that observation. In the exact retained shelf runs,
the first apply to the second SDK submission took **22.08 ms for React,
22.09 ms for the isolated Pressable trial and 1.52 ms for Solid**.

The lightweight probe aligned its JS elapsed measurements to native delivery
and submission trace instants. The control and trial each supplied all 30
moves. Solid supplied all 30 native boundaries and 29 aligned JS phase records.
The excluded Solid JS alignment differed from the trace by 2.30 ms. These
medians are computed independently on matched moves.

| Phase median (ms)                               | React control | React Pressable trial | Full-title Solid |
| ----------------------------------------------- | ------------: | --------------------: | ---------------: |
| Key-down to first apply                         |          3.87 |                  3.96 |             3.74 |
| First apply to focus delivery                   |          0.24 |                  0.24 |             0.26 |
| Delivery to SDK submission                      |         23.18 |                 20.99 |             1.46 |
| React callback to render entry after scheduling |          0.04 |                  0.04 |                — |
| React render and reconciliation                 |         13.36 |                 11.33 |                — |
| React mutation to renderer entry                |          0.63 |                  0.67 |                — |
| Renderer prepare fields                         |          5.88 |                  6.98 |                — |
| Native field writes                             |          1.25 |                  1.24 |                — |
| Layout publication                              |          0.43 |                  0.42 |                — |
| Layout effects including ref attachment         |          0.27 |                  0.26 |                — |
| Callback return to SDK submission               |          0.10 |                  0.10 |             0.09 |

Both React builds ran 24 ref removals and 24 attachments per move. The shelf
provides new callback ref identities on each parent render. Those React
effects write the consumer's ref array. The native field transaction did
not require a replacement observation or a fresh native handle for each
callback ref. The separate component probe showed 22 Pressables returning
unchanged native output and two changing highlights. The callbacks still
need current committed props.

The older detailed probe measured a 2.98 ms shorter callback-to-renderer
entry in the Pressable trial. The detailed scope assigned 6.75 ms to 22 unchanged
Pressable calls and 6.11 ms to work outside the named application and
component calls. The lighter probe saw a 1.98 ms matched render-and-reconcile
saving. Time from scheduling to render entry, native writes and ref effects
stayed nearly identical. For stationary wrapping moves, the control and trial
spent 13.34 and 12.01 ms rendering, then 7.78 and 8.98 ms preparing fields.
Their median first-apply-to-submit intervals were 24.00 and 24.16 ms. Exact
launch-pair shelf savings switched sign and were smaller than the 2.59 to
3.69 ms median absolute matched-move differences between repeated launches.
The observed local improvement did not establish a repeatable device gain.

The lighter probe's matched swap differences against exact control launches
were +0.45 and +1.07 ms in two marked launches. The separate font probe was
+1.57 ms. These comparisons include launch variation. They bound the
observed perturbation and do not isolate the logger's cost. No kernel
scheduler timeline was captured. The JS instrumentation establishes a
synchronous call span and its native width calls.

Stationary short, stationary wrapping and scrolling moves accounted for 9,
15 and 6 samples. The lighter control's field preparation medians were
3.10, 7.78 and 7.58 ms. The separate probe spent 0.16, 4.72 and 2.43 ms
inside native width calls in those groups. Revisited wrapping titles
repeated up to 25 synchronous calls. The native height calls took about
0.11 ms per move across all three groups.

## CPU samples in the focus turn

A separate launch sampled Hermes at the accepted 1,000 Hz on the exact
retained shelf ZIP. The profiler and Perfetto shared the device
monotonic clock. Within the first native apply to second SDK submission
windows, all 30 moves had React render samples. Of 633 samples in those
windows, 289 were under React rendering and reconciliation and 162 under
field preparation. Pressable was on 178 of the 289 React stacks. The
Pressable samples included 20 in hook bookkeeping, 17 in hook dependency
comparison, 12 in effect bookkeeping and 24 in young-generation GC as
the leaf frames. Those counts locate work without assigning a wall-clock
duration to individual stacks. The profile's matched swap shifts against
two exact unprofiled launches were +0.47 and −0.04 ms.

A second accepted 1,000 Hz capture used the package-owned runner after a
fresh launch. All 30 moves aligned again. Of 588 samples in the focus
windows, 246 were in React rendering and 171 in field preparation.
Pressable appeared in 157 of the 246 React samples. The matched
profiled-minus-unprofiled swap medians were −2.15 and −1.18 ms against
its two exact comparisons. Launch variation is included in these differences.

The separate Fiber-marked launch aligned 29 of 30 JS phase records. One
delivery clock delta of 1.61 ms exceeded the 0.50 ms tolerance. Native
endpoints remained available on all 30 moves. Marked render and
reconciliation had a 14.42 ms median. Component calls accounted for
9.38 ms, direct-child reconciliation for 1.35 ms, completion for
0.75 ms, and the rest of the synchronous render span for 2.12 ms.
The phase medians are independent. Matched marked-minus-exact swaps
shifted +1.15 and +0.89 ms. The SDK traces supplied no kernel scheduler
samples. Pressable hook and allocation work during unchanged sibling
renders is the largest directly identified cost left on the shelf.

## Resource ownership

The retained mixed soak's 30-second idle samples grew from 1,267 to 2,618
SceneGraph nodes, 45 to 94 roots and 173.8 to 202.0 MiB RSS. The observed
tree had 175 nodes and 28 mounted cards at both samples. The detached subtree
inventory grew by 613 RenderableNodes, 253 Labels, 250 Rectangles and 235
Posters. Detached roots included old catalog grids and rows, Detail
controls, and modal subtrees. Fonts and the active scene did not account for
the growth. The detached roots had a native reference and zero BrightScript
references in the full-tree inventory.

| Loop                   | Inputs | SceneGraph nodes at successive checkpoints | Roots after idle | RSS after idle MiB |
| ---------------------- | -----: | ------------------------------------------ | ---------------: | -----------------: |
| Idle                   |      0 | 180, 180, 180, 180, 180, 180               |                3 |               91.8 |
| Focus only             |     32 | 180, 180, 180, 180, 180, 180               |                3 |              100.0 |
| Evict and remount rows |     96 | 180, 444, 357, 621, 885, 885               |               36 |              141.6 |
| Detail and Back        |     32 | 180, 865, 1505, 2189, 353, 353             |               11 |              130.0 |

The four launches used the exact control catalog ZIP and a shared
12-second sampling period, followed by a 30-second idle checkpoint.
Row eviction verified that the first row retired on the way down and
the deep row retired on return. Detail verified each selected route and
the restored card bounds. Both structural loops lost previously detached
nodes during later inputs and held their ending inventory through idle.
The short loops show delayed reclamation and an RSS increase during
navigation. An eventual plateau and live owner reachability remain
unmeasured by these counters.

The corrected heap probe repeated all 432 inputs. Its live SDK handle
map held **170** entries in both idle windows. The weak retired-handle
inventory held **1,042** and **2,437** entries, exactly the size of the
detached native inventory beside the 180-node active scene and its
default node. Both weak-reference and Hermes live-heap counts dropped
during later inputs. In one pair of adjacent diagnostic samples the
retired count fell from 2,503 to 379 while live handles stayed at 258.
The second idle point still held 94 native roots and **203.0 MiB RSS**.

The renderer had removed the retired SDK handles from its strong map.
These observations identify delayed reclamation of retired SDK/native
handles and leave long-run RSS plateau unmeasured. The evidence
established no renderer ownership bug. The first disposable heap
probe aborted after 21 inputs when it attempted to serialize a BigInt.
The corrected probe uses string serialization for those counters.

At the matching marked idle windows, Hermes reported a heap size of 77.0
and 100.5 MiB. Its external-byte counter stayed near 128.0 MiB.
The counters track different allocations and are not additive.

The exact retained package completed a separate **1,728-input** replay,
with eight identical 216-input blocks. All eight idle checkpoints had
28 mounted cards, 175 observed nodes and the same native tree bounds.

| Inputs | SceneGraph nodes | Unparented roots | Channel RSS MiB |
| -----: | ---------------: | ---------------: | --------------: |
|    216 |            1,267 |               45 |          173.58 |
|    432 |            2,618 |               94 |          201.91 |
|    648 |            3,592 |              130 |          217.72 |
|    864 |              293 |                9 |          229.53 |
|  1,080 |              877 |               35 |          230.70 |
|  1,296 |            1,644 |               58 |          231.96 |
|  1,512 |            2,241 |               81 |          232.75 |
|  1,728 |            2,728 |               99 |          234.01 |

The repeated first two inventories matched the previous unmarked run.
Between the third and fourth blocks, 3,299 nodes left the inventory
while RSS rose 11.80 MiB. The departing subtrees contained 1,497
RenderableNodes, 617 Labels, 610 Rectangles and 575 Posters. Detached
roots with one OS reference and zero BrightScript references fell from
128 to seven. The five live font nodes stayed fixed. RSS continued to
rise but gained only 4.48 MiB
over the final 864 inputs. Anonymous memory accounted for all but 4 KiB
of that RSS increase. The file-backed and shared counters were nearly flat. This window establishes native reclamation
and much slower process growth. The last checkpoint still leaves the
eventual RSS ceiling unmeasured.

A second exact launch completed 432 inputs and then waited five minutes
with no further navigation. The before-and-after samples both contained
2,618 SceneGraph nodes and 94 roots, with 28 mounted cards and 175
observed nodes. RSS went from 201.62 to 202.47 MiB. This high-inventory
sample persisted through idle. The earlier drops occurred during
continued navigation.

A fresh **3,456-input** launch used eight blocks of 432 inputs over
27.1 minutes. The 30-second idle samples all preserved the same 28 cards,
175 observed nodes, focused first card and its native bounds.

| Inputs | SceneGraph nodes | Unparented roots | Channel RSS MiB |
| -----: | ---------------: | ---------------: | --------------: |
|    432 |            2,618 |               94 |          199.11 |
|    864 |              293 |                9 |          219.96 |
|  1,296 |            1,688 |               60 |          221.02 |
|  1,728 |            2,744 |              115 |          225.48 |
|  2,160 |              271 |                8 |          225.48 |
|  2,592 |            1,245 |               44 |          228.32 |
|  3,024 |            2,131 |               76 |          229.38 |
|  3,456 |            3,105 |              112 |          229.39 |

The sharp node drops at 864 and 2,160 inputs reconfirmed reclamation during
navigation. RSS rose 3.91 MiB from 1,728 to 3,456 inputs and 16 KiB in
the final 432-input block. The longer run ended at 229.39 MiB, below the
234.01 MiB ending sample from the shorter launch. The two runs establish
slower late growth and sizable launch variation. They leave a common
long-run RSS ceiling unmeasured.

A separate exact 432-input replay attempted a Hermes heap snapshot at
the settled destination. The snapshot did not finish within the 45-second
diagnostic timeout. The 2,618 SceneGraph nodes and 94 roots stayed fixed
through inspector attachment and the attempt. RSS went from 199.65 MiB
immediately before the snapshot to 299.00 MiB afterward. This inspector
run supplies no heap graph or production RSS peak.

The focused **96-input** row-eviction retry completed a Hermes graph
using the SDK's full timeout. The strong SDK adapter map held 168 live
entries. Of 880 SDK DOM wrappers in the graph, 176 were strongly
reachable. The other 704 wrappers had no strong root path and their
native HostObjects appeared only under the reported Hermes weak roots.
Their types matched the detached native row subtrees exactly, with 320
RenderableNodes and 128 each of Label, Rectangle and Poster. The
separate standalone Label and Poster roots were outside those subtrees.

The native inventory stayed at 885 nodes and 36 unparented roots through
the snapshot. RSS rose from 140.71 to 158.55 MiB during capture. The graph
ties the evicted rows to SDK native handles awaiting reclamation. It
found no strong renderer path retaining those rows. The longer mixed
run's distinct objects remain covered by the weak-handle and inventory
observations.

## Exact shelf reference

The refreshed launches used the same frozen 24 cards, Inter font,
SDK 2.19.1, Ultra 4850X, firmware 16.0.4 build 853 and 1080p UI.

| Launch order | Renderer | Moves | Median ms | p95 ms | Worst ms |
| ------------ | -------- | ----: | --------: | -----: | -------: |
| React first  | React    |    30 |     30.18 |  37.69 |    38.02 |
| React first  | Solid    |    30 |     11.91 |  18.76 |    19.61 |
| Solid first  | Solid    |    30 |     15.29 |  18.21 |    20.73 |
| Solid first  | React    |    30 |     29.22 |  39.90 |    41.35 |

Pooled React was **29.78 ms median and 39.26 ms p95**. Full-title Solid was
**14.00 ms median and 18.43 ms p95**. The respective gaps were **15.79 ms**
and **20.82 ms**, beyond the 2 ms and 3 ms margins. The matched move median
gaps were 16.92 ms and 15.79 ms by order. Same-build launch median ranges
were 0.95 ms for React and 3.38 ms for Solid. Median absolute matched-move
differences were 2.71 ms and 1.68 ms. All 120 moves had a qualifying endpoint. Four earlier
launch attempts stopped before any paced input and each restored the
rollback channel.

## Continuation experiment

The candidate tests the full remaining text and skips prefix measurements
when it fits. It adds no persistent storage.
The baseline failed the new prefix-call regression and the candidate
passed it. A separate field-probe launch verified the complete required
state after apply two on all 30 moves.

| Launch order    | Artifact     | Moves | Median ms | p95 ms | Worst ms |
| --------------- | ------------ | ----: | --------: | -----: | -------: |
| Control first   | Control      |    30 |     31.38 |  38.09 |    40.15 |
| Control first   | Continuation |    30 |     28.57 |  37.02 |    37.06 |
| Candidate first | Continuation |    30 |     28.67 |  38.43 |    39.11 |
| Candidate first | Control      |    30 |     30.01 |  39.52 |    41.83 |

Matched median savings were 2.55 ms and 1.49 ms across the two launch orders.
Same-build launch median ranges were 1.37 ms for the control and 0.10 ms for
the continuation. Absolute matched-move differences were 2.61 ms and 4.20 ms.
All 120 scored moves had an endpoint. One startup failed before the 30
scheduled moves. A verified reboot recovered that launch slot.

The two additional fresh pairs gave matched savings of **+0.58 ms** and
**−2.92 ms**. Across the four pairs the pooled median went from **30.01
to 28.73 ms** and p95 from **38.33 to 38.05 ms**. The same-build absolute
matched-move differences ranged from 2.46 to 4.31 ms on the control and
3.16 to 4.30 ms on the candidate. Matched savings from first native apply
to second SDK submission were +1.53, +1.27, −0.78 and −2.12 ms.
The cohort failed the repeatability screen.

The independent paced holdout recorded matched median savings of
+0.76 and +0.66 ms. Same-build median absolute matched-move differences
were 7.86 ms for the control and 2.87 ms for the candidate. The unpaced
candidate passed all 16 settled checks, including Route 7 to Route 8,
Back restoration, removal and successor activation.

## Shared font-width budget experiment

The baseline repeated up to 25 native width calls on a revisited title.
The second candidate gave each renderer one 256-entry budget across its
prepared fonts, replacing separate 64-entry budgets per font. Keys use
font identity and text. The focused regression verified reuse beyond 64
entries, separation by font, bounded eviction, and disposal.

In marked runs the width-call total for 30 moves fell from 177 to 73.
Stationary wrapping width time fell from 4.72 to 0.00 ms at the median,
field preparation from 7.97 to 5.11 ms, and the apply-to-submit interval
from 27.17 to 24.46 ms. Across all marked moves the corresponding
apply-to-submit median shifted from 23.12 to 23.42 ms.
The unmarked shelf finished as follows.

| Launch order    | Artifact            | Moves | Median ms | p95 ms | Worst ms |
| --------------- | ------------------- | ----: | --------: | -----: | -------: |
| Control first   | Control             |    30 |     28.58 |  40.21 |    41.12 |
| Control first   | Shared width budget |    30 |     29.34 |  35.33 |    36.65 |
| Candidate first | Shared width budget |    30 |     28.09 |  40.27 |    40.30 |
| Candidate first | Control             |    30 |     30.14 |  38.32 |    38.66 |

Matched median savings were +0.61 and +0.17 ms. Scrolling matched savings
were −3.72 and −0.88 ms. Same-build absolute matched-move differences
were 3.65 and 5.40 ms. The field-attributed shelf launch and all 120 scored moves completed.
On stationary wrapping moves specifically, the first native apply to the
second submission shortened by 2.24 and 2.71 ms. The completed qualifying
swap improved by 1.79 and 3.70 ms. The scrolling regressions and the
overall mixed results ruled out retention.

## Exact image-backed holdout reference

The independent holdout kept the same packaged image, 48-row model, and
paced and unpaced replays across both renderers. Separate native
observation established the first qualifying apply. Both renderers
required their second apply. React performed an additional apply on the
five scrolling moves.

| Launch order | Renderer | Moves | Median ms | p95 ms | Worst ms | Route 8 ms |
| ------------ | -------- | ----: | --------: | -----: | -------: | ---------: |
| React first  | React    |     7 |     32.55 |  59.11 |    59.11 |      31.75 |
| React first  | Solid    |     7 |     13.17 |  20.10 |    20.10 |      16.45 |
| Solid first  | Solid    |     7 |     14.75 |  20.17 |    20.17 |      12.20 |
| Solid first  | React    |     7 |     31.76 |  57.11 |    57.11 |      31.92 |

Pooled React was **31.84 ms median and 59.11 ms p95**. Solid was **13.49
ms median and 20.17 ms p95**, leaving **18.35 ms** and **38.93 ms**.
Matched median gaps were 18.27 and 16.72 ms. Same-build launch median
ranges were 0.79 and 1.58 ms, with median absolute matched-move
differences of 0.79 and 1.80 ms. All 28 scored moves supplied their
qualifying endpoint. With seven moves per launch, the reported p95 in
each launch is its worst observed move. Eight earlier paced launches stopped before the first
input and each restored the rollback channel.

The React first Down reached the first native apply after 35.88 and
34.70 ms. Its next submission took another 22.26 and 21.45 ms.
The second Down reached apply one in about 3 ms. The shelf probe's
retained-layout validation took 1.77 ms in total, with 1.86, 1.77 and
1.82 ms in the short, wrapping and scrolling groups.

On a separate marked holdout, the first Down reached the JS key callback
at 5.98 ms, directional search at 20.06 ms, and the focus request at
24.88 ms. The second Down reached those points at 2.15, 2.28 and 2.82 ms.
The delay began before React committed the new focus state.

The exact React control also ran throughout the candidate screens. Across
16 distinct shelf control launches and 480 moves, launch medians ranged
from 27.50 to 31.38 ms and launch p95 values from 37.69 to 42.18 ms.
Across 14 holdout control launches and 98 moves, the ranges were
29.01 to 36.93 ms at the median and 47.69 to 59.11 ms at p95. These ranges
describe run-to-run variation beyond the paired reference launches.

## Native direction experiment

The finer first-key probe reproduced the late first apply. At Route 2,
the SDK key callback entered at 8.26 ms, input dispatch at 17.79 ms, the
React sync batch at 22.99 ms, observer handling at 26.35 ms, directional
search at 29.64 ms, and the native request at 34.95 ms. The next Down
reached the same boundaries at 2.06, 2.14, 2.27, 2.31, 2.40 and 3.44 ms.

The third candidate tests the native-only direction path with no input
observers or held press. It leaves genuine focus observations, subscriber
callbacks and press cancellation on their batching path. The measured
6.61 ms between first React sync entry and search, compared with 0.13 ms
on the next key, bounds this part of the opportunity. The focused
regression covers queued direction and Select ordering, one activation
after native observation, registered observers and a held press.

Across four fresh shelf pairs, matched median savings were +0.63, +0.06,
+0.61 and −0.95 ms. Same-build median absolute matched differences were
2.52 to 3.85 ms for the control and 2.54 to 4.05 ms for the candidate.
All 240 scored moves supplied the required endpoint.

| Holdout order   | First apply saved ms | First swap saved ms | Next Down swap saved ms | Select dispatch saved ms |
| --------------- | -------------------: | ------------------: | ----------------------: | -----------------------: |
| Control first   |                 7.42 |                7.15 |                    3.03 |                     0.02 |
| Candidate first |                12.13 |               11.34 |                   −6.67 |                    −0.08 |
| Control first   |                10.15 |               10.56 |                    4.92 |                     0.24 |
| Candidate first |                −5.89 |               −5.60 |                   −4.70 |                     0.61 |
| Control first   |               −10.85 |               −9.19 |                    4.83 |                    −0.03 |
| Candidate first |                 8.09 |                7.90 |                    0.80 |                     0.10 |
| Control first   |                 3.26 |                3.01 |                   −1.85 |                    −0.08 |
| Candidate first |                −0.48 |               −0.41 |                    3.11 |                     0.00 |

Savings are control minus candidate. The reversals already appeared at
the first native apply. Select dispatch is the SDK key bridge delivery
following the Route 8 Down. The replay independently verified the selected
Detail and its Back path.

All 112 paced moves supplied the qualifying endpoint. The first Down
improved in five of eight pairs and by at least 4 ms in four. Its paired
median saving was 5.08 ms. The median absolute differences between
repeats of the same build were 4.05 ms on the control and 6.69 ms on the
candidate for that first key. Across all paced Down inputs, pooled
median/p95 shifted from 32.55/56.10 to 31.72/53.25 ms and worst from
57.92 to 58.23 ms. The following Down had no consistent displacement.
Select delivery differed by at most 0.62 ms. Four fresh unpaced launches
passed all 16 settled checks each.

The candidate reached Card 64, recorded one Card 64 activation in its
marked replay, and restored the 2520 px offset and bounds after Back.
The 24-trial reversal matrix, immediate Select, missed-focus recovery,
resize, image lifecycle and modal return also passed. The marked deep
replay supplied two of nine state-qualified swap endpoints. These
correctness passes did not establish a repeatable latency improvement.
The candidate was removed from the working tree.

## Completed-wrap experiment

The earlier shared width budget saved native calls on revisited wrapping
titles but introduced more expensive scrolling moves. The next candidate
reuses the completed native label layout after a title revisits the same
font, width, line limit, line height and text transform. A hit skips both
prefix search and the downstream width calls. The lighter font probe
measured 4.72 ms of native width calls on the median stationary wrapping
move. That is the measured opportunity on revisits.

The cache has a 128-entry limit, admits texts up to 256 UTF-16 units and
clears when its native font resources retire. The focused regression
required another 25 native width calls on the baseline after width-cache
eviction. It passes with completed-wrap reuse and checks width, line
count, height, transform, font identity, eviction and retirement.

| Launch order    | Artifact       | Moves | Median ms | p95 ms | Worst ms |
| --------------- | -------------- | ----: | --------: | -----: | -------: |
| Control first   | Control        |    30 |     29.50 |  38.77 |    40.59 |
| Control first   | Completed wrap |    30 |     29.55 |  37.43 |    37.92 |
| Candidate first | Completed wrap |    30 |     27.46 |  37.43 |    41.13 |
| Candidate first | Control        |    30 |     30.17 |  38.70 |    40.85 |

The first two exact shelf pairs saved +0.15 and +2.92 ms on matched
moves. Stationary wrapping swaps saved +0.85 and +3.85 ms, alongside
+1.70 and +4.69 ms from first apply to second submission. Scrolling
swaps lost 2.67 and 1.38 ms. Same-build median absolute matched
differences across all moves were 2.24 ms and 3.27 ms. All 120 paced
moves scored. One control attempt timed out before any inputs and
a verified reboot recovered its launch slot.

The last two fresh pairs had matched shelf savings of +1.60 and −0.04 ms.
Stationary wrapping swaps saved +2.68 and −1.36 ms, and scrolling swaps
saved −1.67 and +2.70 ms. Across all four pairs pooled median/p95 went
from 29.71/38.77 to 28.60/37.43 ms. Same-build median absolute matched
differences ranged from 2.18 to 3.42 ms on the control and from 2.63 to
3.59 ms on the candidate. All 240 scored moves had a qualifying endpoint.
One repeated control attempt encountered a held lease before any inputs.
A fresh attempt ran after the lease was free.

The separate font-marked launch aligned all 30 moves. Native width calls
fell from 177 to 89. For stationary wrapping, the measured native width
segment went from 4.72 to 0.00 ms, field preparation from 7.97 to 4.04 ms,
and first-apply-to-second-submit from 27.17 to 22.78 ms. For scrolling,
field preparation fell from 7.77 to 5.78 ms while first-apply-to-second-submit
went from 26.02 to 26.14 ms. Matched marked-minus-exact swap medians were
+0.70 and −0.37 ms against the two candidate launches. When the two
font-marked replays were matched individually, stationary wrapping saved
3.79 ms from the first apply to the second submission and 0.82 ms to the
completed swap. The matched scrolling swap lost 0.38 ms. The stage
medians represent different points in the per-move distributions.

The image-backed holdout lost 3.19 and 0.19 ms at its matched median.
The second Down was slower by 4.48 and 3.26 ms, and first Select dispatch
differed by no more than 0.04 ms. All 28 paced moves scored and the unpaced
candidate passed 16 of 16 settled checks. The candidate was removed after
the independent holdout and scrolling losses.

## Retained runtime correctness

- The exact nine-Down replay reached Card 64 before Select. Back restored
  Card 64, its `{1146, 0, 366, 188}` native bounds and the 2520 px offset.
- The marked nine-Down replay delivered all nine focus changes in order
  and recorded one Card 64 activation. The terminal states matched.
  Two moves supplied a state-qualified swap. The first took 108.22 ms and
  the final one took 2,996.79 ms. The final swap preceded Select, which
  was scheduled about five seconds after the last Down. The other seven
  endpoints remain unmeasured, which produced the strict trace failure.
  Rescoring with an explicit Select deadline reproduced the same endpoints.
- The rapid Down, reversal and paced matrix passed 24 of 24 trials.
  Three Down inputs with immediate Select opened Card 40 and Back
  restored it. The missed-focus probe passed after withholding one
  positive notification.
- The exact paced and unpaced holdouts passed Route 7 to Route 8,
  Detail and Back, removal and successor activation. The separate resize
  replay passed all 16 checks and kept the new 560 px viewport at Route 7,
  Route 8 and after Back. The preceding sample measured 720 px.
- The gallery passed load, missing-image error, unmount and reload.
  The settings modal restored focus on both Back and Select dismissal.

The independently executed baseline checks passed 631 renderer tests,
110 build tests, 29 navigation tests, both TypeScript configurations,
compatibility, independence and package checks. The six-lane seal
refused initial admission at 16.151 GiB available against 32.000 GiB.
After retiring only this run's reinstallable fixture dependencies it
still refused at 17.008 GiB available. The terminal attempt refused
at 14.149 GiB available against the same 32.000 GiB floor. Every admission
receipt is preserved alongside the independently executed checks.

## Retained package and terminal device state

All four candidate patches and their tested archives are retained as
local experiment evidence. The released renderer source on this branch
still matches signed `d4f751b`. A fresh repack is byte-for-byte identical
to the tested control archive. The commits on this branch preserve
benchmark tools, regression checks and evidence.

After the final leased run, the independent terminal check matched the
original developer channel's installed digest and byte count to the
rollback ZIP. The rollback channel was in the foreground, playback
reported `close`, and the shared device lease was absent.
