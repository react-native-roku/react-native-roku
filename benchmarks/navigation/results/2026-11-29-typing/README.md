# Typing through the keyboard dialog on a Roku Ultra, 2026-11-29

The `settings-typing` journey (`benchmarks/consumers/replay.mjs`) runs on the
settings fixture ([`Settings.tsx`](../../../consumers/Settings.tsx)):

1. Select on "Edit profile" opens the modal, focused on Done.
2. Up focuses the name `TextInput`; Select opens Roku's `StandardKeyboardDialog`.
3. Five Backspace keys remove "Guest", and ECP literal keys type "Ana".
4. Down moves from the keys to the dialog's buttons until OK is focused; Select
   enters the text.
5. The field and the screen behind the modal show "Ana" (`onChangeText`), and
   focus is back on the field. Down and Select on Done close the modal, and
   focus returns to "Edit profile".

Device: Roku Ultra 4850X, firmware 16.0.4. Runtime: the `maturity/next`
snapshot at commit `d537dcf` (unreleased). It passed; the times from the start
of the replay:

| Step                         |     Time |
| ---------------------------- | -------: |
| Modal open                   |   991 ms |
| Keyboard dialog open         | 1,502 ms |
| "Ana" in the dialog          | 1,797 ms |
| Text entered, dialog closed  | 3,701 ms |
| Modal closed, focus restored | 3,913 ms |

The time to "entered" includes four Down presses with 400 ms pauses to find OK.
The device client (`build/device.mjs`) now accepts Backspace and `Lit_` with one
character, so journeys can type; other keys stay refused.
