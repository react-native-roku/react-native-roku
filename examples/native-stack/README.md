# Native stack and a scrolling shelf

[App.tsx](App.tsx) uses React Navigation to push an item from a horizontal
shelf. Both the cards and **Back to shelf** change color with remote focus.
Use [journeys.json](journeys.json) to see which control should receive each
key.

This is a navigation fixture. Its [template](package.template.json) has
only an Expo start script and pairs Expo 57 and react-native-tvos 0.86 with
a 0.88 renderer candidate. For a new Roku project, follow
[version matching](../../docs/getting-started.md#installing-with-expos-react-version)
and [React Navigation setup](../../docs/getting-started.md#react-navigation)
in a matching starter. Copy the screen into the configured component entry
and enable `inputLaunch` in `roku.config.json` to test links while running.

## Check three ways into the item screen

1. **Push from the shelf.** Start at `card-0` and press Right four times.
   Select `card-4`. Expect focus on `close-4`. Press remote Back and check
   that card 4 is still visible and focused. Right should reach card 5.
   Repeat using Select on **Back to shelf** to test `navigation.goBack()`
   separately from remote Back.
2. **Launch directly.** With the channel closed, use the launch parameter
   `contentId=shelf://item/4`. Check for Item 4, then Select **Back to
   shelf**. The linking config supplies `Shelf` below `Item` when building
   the initial navigation state. There is no previously focused card to
   restore in this case.
3. **Send a link while running.** With the shelf visible, deliver
   `url=shelf://item/2`. Check for Item 2 and press remote Back. Check which
   control has focus when the shelf returns.

If the push works but a link fails, check the scheme (`shelf://`) and path
(`item/:id`). A bare `contentId=4` does not supply a URL. If only the running
case fails, check `inputLaunch` in the configuration used for the installed
build. If Select works but remote Back exits, check the navigator's Back
handler. Validate these interactions on the target device with your
installed bindings.
