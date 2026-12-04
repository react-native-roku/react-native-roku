# Unmasked reveal probe

Select **Load and reveal posters**. The eight local images decode while
their own opacity is zero. The last native load callback issues a single
React update that shows all eight posters. The labels below them remain
visible, so a blank picture has an identifiable slot.

```sh
pnpm lab:device --app=examples/tv-reference/unmasked-reveal --journey=unmasked-reveal --dry-run
```

Run the same journey on planned and direct builds from the same commit.
Keep the baseline, +500 ms and +2 s captures. The two post-reveal frames
should show all eight full poster regions and focus on **Eight posters
ready**. Preserve the `RNR_TV_UNMASKED_REVEAL 8` console marker. This
screen uses square views and no masks.
