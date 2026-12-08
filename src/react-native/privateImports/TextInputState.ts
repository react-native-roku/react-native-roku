/**
 * `react-native/Libraries/Components/TextInput/TextInputState`: which input has
 * focus. It answers from this package's TextInput, which is focused while its
 * keyboard dialog is open. Libraries such as @expo/ui and keyboard-aware lists
 * read it to close the keyboard before they move on.
 */
import { TextInput } from "../textInput";
import type { NativeTextInputHandle } from "../textInput";

const State = TextInput.State;

/** The focused input, or null. */
export const currentlyFocusedInput = (): NativeTextInputHandle | null =>
  State.currentlyFocusedInput();

/** React Native's older name for the same thing. */
export const currentlyFocusedField = currentlyFocusedInput;

export const focusTextInput = (input?: NativeTextInputHandle | null): void =>
  State.focusTextInput(input);

export const blurTextInput = (input?: NativeTextInputHandle | null): void =>
  State.blurTextInput(input);

/** Every mounted TextInput registers itself; there is nothing more for a caller to register. */
export const registerInput = (_input: unknown): void => undefined;

export const unregisterInput = (_input: unknown): void => undefined;

/** True for this package's TextInput handles, and for anything with the TextInput methods. */
export const isTextInput = (input: unknown): input is NativeTextInputHandle =>
  typeof input === "object" &&
  input !== null &&
  typeof (input as { focus?: unknown }).focus === "function" &&
  typeof (input as { blur?: unknown }).blur === "function" &&
  typeof (input as { isFocused?: unknown }).isFocused === "function";

const TextInputState = Object.freeze({
  currentlyFocusedInput,
  currentlyFocusedField,
  focusTextInput,
  blurTextInput,
  registerInput,
  unregisterInput,
  isTextInput,
});
export default TextInputState;
