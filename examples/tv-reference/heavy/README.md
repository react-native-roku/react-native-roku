# Heavy TV Reference profile

This separate TV Reference entry loads six Home collections and opens a
title while keeping Home mounted underneath. Home and detail each release
six data waves on a fixed seed. Catalog titles and synopses are unique.
All posters and avatars come from the existing local TV Reference assets.

```sh
pnpm lab:device --app=examples/tv-reference/heavy --journey=heavy-open-back --dry-run
```

Run the journey under both engines from the same commit. It checks
`profile:0`, the first Home card, the detail Play action, and return to
the same Home card. Keep the settled Home and detail screenshots and the
native node inventory alongside focus and settled timing. The twelve
`RNR_TV_HEAVY_WAVE` lines identify the app releases on the device clock.

The six Home rows have 64 cards. The title checkpoint retains those
cards and adds 24 related cards in two rows. These targets and the native
node, mask, Label, and Poster counts come from the settled D3 direct
app-UI trees. The host suite counts the fixture's native nodes and guards
a 20% band around the two-TV targets. The normal TV Reference entry
remains available for renderer comparisons.
