# Catalog navigation replay

Generate an independent app from the selected archive using the public
initializer. Set its entry to `src/Catalog.tsx`, build the SDK ZIP, and retain
the package and ZIP SHA-256 hashes. The published example supplies the scene
and image. The replay checks the current installed ZIP by MD5 and byte count.

Use a leased Roku with a verified rollback ZIP. Install the catalog ZIP and
save the authenticated installer checksum and byte count as a text receipt.
Start the app fresh and wait for Card 1 to receive native focus.

```sh
ROKU_BENCHMARK_HOST=your-roku-host node benchmarks/catalog/replay.mjs \
  /absolute/catalog.zip /absolute/installer-receipt.txt /absolute/new-output 1
```

The route checks grid edges, a disabled card, mounted-window size, a scrolled
Detail → Back return, and modal focus isolation. It records the target card's
native bounds before and after restoration. Increase the final argument for
a mixed-navigation soak. A soak records the settled scene, mounted cards,
observable tree nodes, all-node and unparented SceneGraph counts, channel
resident bytes when reported, and host observation timings every 25 rounds
and at the end. Keep listener lifetime assertions in the host regression
tests. Record a fresh preflight
and restore the known development channel before releasing the lease.

The reported interval is host command to first matching tree observation.
Use it to diagnose navigation and restoration. Device-clock render and swap
timing use separate Perfetto traces.

## Preferred focus after row remount

Set `ROKU_CATALOG_VERIFY_FOCUS_RETENTION=1` and request two rounds.
The first round verifies Detail → Back and the eventual retirement of the
restored card outside the window. In the second round, the runner waits
with Card 16 selected until the former preferred Card 32 remounts.
Card 16 must remain focused through that idle interval, and the next
Down must select Card 20. Use the packed initializer's catalog to exercise
the application's preferred-focus lifetime.

## Focused row removal

Copy `Removal.tsx` into the independent app and build it as the entry.
Hold Select on the first focused route to remove it. Check that the next
row receives focus and the quick-selection count stays zero after release.
A fresh Select increments it once. This exercises key release across a
virtualized row's retirement and an application-owned focus handoff.

## Six shelves

Build `Shelves.tsx` in the same isolated consumer. Start at New routes, Route
1, and send Right, Right, Down, Right, Down, Down, Down, Down, Down, Left,
Up. The route checks six shelves with 12 cards each, along with the bottom
edge and vertical alignment between rows. Verify that High passes, Route 3
has native focus and that one Select increments Opened to 1.

## Isolate native resource growth

Use the same catalog ZIP for four fresh launches under the shared device lease.
Set `ROKU_CATALOG_RESOURCE_LOOP` to `idle`, `focus`, `eviction` or `detail`, set
`ROKU_CATALOG_SAMPLE_PERIOD_MS=12000` and `ROKU_CATALOG_IDLE_SAMPLE_MS=30000`, and
run the navigation lab's `catalog` replay with `--rounds 4`. Each launch samples
the settled tree, development-channel RSS and both SceneGraph inventories once
before the loop and once per period. Each ends at the first card and adds a
30-second idle checkpoint. The eviction loop verifies both ends of the window.
The detail loop verifies the restored card's bounds on each Back.

Run `python3 benchmarks/catalog/resource-inventory.py RUN/journey ...` to count
native node classes and detached subtrees in the retained XML.
The same report includes anonymous, file-backed, shared and swap bytes
when the development channel reports them. For the ordinary
mixed soak, omit the loop selector, use `--rounds 18`, and set
`ROKU_CATALOG_CHECKPOINT_EVERY=3` and `ROKU_CATALOG_MIDPOINT_IDLE_ROUND=9` with
the 30-second idle sample. Keep live-tree counts, detached native inventories
and process RSS as separate observations.

For several consecutive equal-sized blocks in one launch, set
`ROKU_CATALOG_IDLE_EVERY_ROUNDS=9` in place of the midpoint option.
With `--rounds 72`, the same 24-input route repeats eight blocks of
216 inputs and captures eight 30-second idle checkpoints. Compare
SceneGraph counts and RSS only after confirming the same settled scene
at each checkpoint.

The optional `mark-resource.py EXACT.zip MARKED.zip` probe reports the live
SDK handle map and retired-handle observations from the marked channel. Replay
that ZIP with `ROKU_CATALOG_RESOURCE_DIAGNOSTICS=1` to retain its console and
Hermes heap samples beside the native inventories.

After a leased `catalog --heap-snapshot` diagnostic, run
`node --max-old-space-size=3072 benchmarks/catalog/heap-reachability.mjs HEAP_RUN`.
The scorer follows the Hermes graph from its reported GC roots, omitting
weak edges and inspector shortcuts. It checks the adapter's strong map
and counts SDK wrappers whose HostObjects appear only under Hermes weak
roots. Match those types against the corresponding detached SceneGraph
subtrees. Compare RSS using the unmarked soak outside the inspector.

## Capture a walkthrough

Set `ROKU_CATALOG_SCREENSHOTS=1` on the leased navigation lab run to capture
the initial grid, scrolled grid, detail, dialog and restored selection on
the first round. The lab supplies the installer password for these captures.
Check each image for private content before sharing. Use a separate run with
screenshots off for timing comparisons.
