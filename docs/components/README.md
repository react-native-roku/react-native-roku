# Roku component reference

These pages describe the 0.88.4 candidate. Try an example in the
[starter app](../getting-started.md#test-a-specific-archive). Put a
self-contained screen in `src/App.tsx`, set `entry` to `src/App.tsx` in
`roku.config.json` and run `pnpm typecheck`. For a component with required
props, pass those from a parent screen.

In the preview use the arrow keys, Enter and Escape for directions,
Select and Back. Repeat the sequence on a Roku to check actual device
behavior. See the [matrix](../compatibility-matrix.md) for individual
props and [examples](../examples.md) for complete screens.

## Remote controls

- [Pressable](Pressable.md) distinguishes focus, a tap and a hold.
- [Button](Button.md) gives a short action a focus ring.
- [TVFocusGuideView](TVFocusGuideView.md) remembers a viewer’s place in a row.
- [TouchableOpacity](TouchableOpacity.md) dims a control while it has focus.
- [TouchableHighlight](TouchableHighlight.md) puts an underlay behind one focused child.
- [TouchableWithoutFeedback](TouchableWithoutFeedback.md) lets the child draw its own focus state.
- [TouchableNativeFeedback](TouchableNativeFeedback.md) uses opacity in place of an Android ripple.

## Forms and dialogs

- [TextInput](TextInput.md) opens a keyboard dialog on Select.
- [Switch](Switch.md) changes a controlled setting with Select.
- [Modal](Modal.md) contains focus and handles Back in a dialog.
- [KeyboardAvoidingView](KeyboardAvoidingView.md) keeps shared form layout without shifting for the keyboard.
- [InputAccessoryView](InputAccessoryView.md) leaves keyboard accessories out of the TV layout.
