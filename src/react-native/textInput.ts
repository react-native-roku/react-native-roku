import {
  createElement,
  forwardRef,
  useEffect,
  useInsertionEffect,
  useMemo,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Text, resolveTextInputAlignment, type NativeTextProps } from "./primitives";
import { degraded } from "../host/degrade";
import { aliasNativeViewHandle, findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { RokuHostError } from "../scene/sceneGraph.types";
import { useNativeHost } from "./nativeHostContext";
import type { TextEntrySession } from "../services/DeviceServices";
import { MAX_TEXT_ENTRY_LENGTH } from "../services/textEntryRequest";
import { graphemeBoundaries } from "../layout/textSegmentation";
import { AppState } from "./environment";
import { prepareKeyboardFocus, trackKeyboardSession } from "./keyboard";
import { warnOnce } from "../host/degrade";
import { warnIgnoredProps } from "./ignoredProps";

declare const __DEV__: boolean;

export interface NativeTextInputProps extends NativeTextProps {
  readonly value?: string;
  readonly defaultValue?: string;
  readonly editable?: boolean;
  readonly readOnly?: boolean;
  readonly showSoftInputOnFocus?: boolean;
  readonly inputMode?: "none" | "text" | "decimal" | "numeric" | "tel" | "search" | "email" | "url";
  readonly onEndEditing?: (event: { nativeEvent: { text: string } }) => void;
  readonly placeholder?: string;
  readonly placeholderTextColor?: string | number;
  readonly textAlign?: "left" | "right" | "center" | "start" | "end";
  readonly secureTextEntry?: boolean;
  readonly multiline?: boolean;
  readonly allowFontScaling?: boolean;
  readonly onChangeText?: (text: string) => void;
  readonly onSelectionChange?: (event: {
    nativeEvent: { selection: { start: number; end: number } };
  }) => void;
  readonly keyboardType?: string;
  readonly maxLength?: number;
  readonly onFocus?: (event: unknown) => void;
  readonly onBlur?: (event: unknown) => void;
  readonly onSubmitEditing?: (event: { nativeEvent: { text: string } }) => void;
  /** Gives the input remote focus when it mounts (Select opens the keyboard). */
  readonly autoFocus?: boolean;
  readonly onChange?: (event: {
    nativeEvent: { text: string; eventCount: number; target: number | null };
  }) => void;
}
export interface NativeTextInputHandle extends NativeViewHandle {
  focus(): void;
  blur(): void;
  clear(): void;
  isFocused(): boolean;
}

// Inputs that are mounted, for `TextInput.State`.
const mountedInputs = new Set<NativeTextInputHandle>();

const warnTextInputObserver = () =>
  warnOnce(
    "text-input-observer",
    "C07_TEXT_INPUT_CALLBACK",
    "A TextInput callback failed. The current editor and other notifications can still continue.",
  );

const warnEditorCleanup = () =>
  warnOnce(
    "text-input-cleanup",
    "C07_TEXT_ENTRY",
    "TextInput stopped using a keyboard session after a cleanup failure. Check the keyboard port.",
  );

// Like React Native, only a string controls the editor. Never log the draft.
function inputText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value != null)
    degraded("C04_INPUT_TEXT", "Ignoring a non-string TextInput value. Pass text as a string.");
}

function isEditable(input: NativeTextInputProps) {
  return input.readOnly !== undefined ? !input.readOnly : input.editable !== false;
}

function allowsKeyboard(input: NativeTextInputProps) {
  return isEditable(input) && input.showSoftInputOnFocus !== false && input.inputMode !== "none";
}

function keyboardTitle(input: NativeTextInputProps): string {
  const title =
    inputText(input["aria-label"]) ??
    inputText(input.accessibilityLabel) ??
    inputText(input.placeholder) ??
    "Enter text";
  // validateTextEntryRequest limits just the dialog title to 256 UTF-16 units.
  if (title.length <= 256) return title;
  degraded(
    "C07_TEXT_ENTRY",
    "Shortening the keyboard title to fit Roku. The field keeps its full label.",
    "C07_TEXT_ENTRY:title",
  );
  let end = 0;
  for (const boundary of graphemeBoundaries(title.slice(0, 260))) {
    if (boundary > 255) break;
    end = boundary;
  }
  return title.slice(0, end) + "…";
}

function textInputLimit(maxLength: unknown): number {
  const value = typeof maxLength === "string" ? Number(maxLength) : maxLength;
  return typeof value !== "number" || Number.isNaN(value)
    ? MAX_TEXT_ENTRY_LENGTH
    : Math.min(MAX_TEXT_ENTRY_LENGTH, Math.max(0, Math.trunc(value)));
}

function keyboardDraft(text: string, limit: number): string {
  if (limit === MAX_TEXT_ENTRY_LENGTH && text.length > limit)
    warnOnce(
      "text-input-draft-limit",
      "C07_TEXT_ENTRY_MAX_LENGTH",
      "Roku can edit up to 4096 UTF-16 units. Split longer text into smaller fields.",
    );
  // A port slices its reply at the limit it opened with. That can be shorter
  // than the present one, so look at the last unit of a short text as well.
  const end = Math.min(text.length, limit);
  const last = text.charCodeAt(end - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end);
}

function warnKeyboardProps(input: NativeTextInputProps, opening: boolean) {
  const props = input as NativeTextInputProps & Record<string, unknown>;
  // React Native gives the newer controls precedence and treats a single-line
  // newline request as the normal submit-and-close behavior.
  warnIgnoredProps("TextInput", {
    submitBehavior:
      props.multiline || props.submitBehavior !== "newline" ? props.submitBehavior : null,
    blurOnSubmit: props.submitBehavior == null ? props.blurOnSubmit : null,
    enterKeyHint: props.enterKeyHint,
    returnKeyType: props.enterKeyHint ? null : props.returnKeyType,
    selection: props.selection,
    selectTextOnFocus: opening && props.selectTextOnFocus,
  });
}

function notifyTextInput<Args extends unknown[]>(
  callback: ((...args: Args) => void) | undefined,
  ...args: Args
): void {
  if (!callback) return;
  try {
    const result: unknown = callback(...args);
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnTextInputObserver);
  } catch {
    warnTextInputObserver();
  }
}

/** Text-backed input with an optional, explicitly admitted platform dialog. */
const TextInputComponent = forwardRef<NativeTextInputHandle, NativeTextInputProps>((props, ref) => {
  if (
    typeof __DEV__ !== "undefined" &&
    __DEV__ &&
    props.multiline &&
    "onContentSizeChange" in props
  )
    warnIgnoredProps("TextInput", { onContentSizeChange: props.onContentSizeChange });
  const host = useNativeHost();
  const label = useRef<NativeViewHandle>(null);
  const changeCount = useRef(0);
  /** React Native's onChange, sent with every onChangeText. */
  const emitChange = (text: string) => {
    // Count the editor's changes even before an onChange listener is attached.
    const eventCount = ++changeCount.current;
    // The first callback can synchronously remove or replace the label.
    // Both notifications describe the same edit on the original target.
    const { onChange, onChangeText } = current.current;
    const target = onChange ? findNodeHandle(label.current) : null;
    notifyTextInput(onChangeText, text);
    if (onChange) notifyTextInput(onChange, { nativeEvent: { text, eventCount, target } });
  };
  const [text, setText] = useState(() => inputText(props.defaultValue) ?? "");
  const [editCount, setEditCount] = useState(0);
  const controlled = inputText(props.value);
  const value = controlled ?? text;
  const editable = isEditable(props);
  const latestValue = useRef(value);
  const mounted = useRef(true);
  const current = useRef(props);
  const session = useRef<TextEntrySession | undefined>(undefined);
  const editorSecure = useRef(false);
  // A suspended replacement cannot supply the visible field's draft or callbacks.
  useInsertionEffect(() => {
    latestValue.current = value;
    current.current = props;
    if (typeof __DEV__ !== "undefined" && __DEV__ && session.current)
      warnKeyboardProps(props, false);
  });
  const requestEpoch = useRef(0);
  const editorText = useRef("");
  const textRelease = useRef<(() => void)[]>([]);
  const keyboardRelease = useRef<(() => void) | undefined>(undefined);
  // A failed remover must not drop an accepted result or interrupt a React
  // commit. Explicit blur still reports a synchronous port error to its caller.
  const releaseEditor = (pending?: TextEntrySession, imperative = false) => {
    const releases = textRelease.current;
    textRelease.current = [];
    keyboardRelease.current?.();
    keyboardRelease.current = undefined;
    if (pending) releases.push(() => pending.close());
    let failure: { error: unknown } | undefined;
    for (const release of releases) {
      try {
        void Promise.resolve(release()).catch(warnEditorCleanup);
      } catch (error) {
        failure ??= { error };
      }
    }
    if (!failure) return;
    if (imperative) throw failure.error;
    warnEditorCleanup();
  };
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestEpoch.current++;
      const pending = session.current;
      session.current = undefined;
      editorText.current = "";
      releaseEditor(pending);
    };
  }, []);
  const blur = (imperative = false) => {
    const pending = session.current;
    if (!pending) return;
    const epoch = ++requestEpoch.current;
    const finalText = editorText.current;
    session.current = undefined;
    editorText.current = "";
    releaseEditor(pending, imperative);
    notifyTextInput(current.current.onEndEditing, { nativeEvent: { text: finalText } });
    if (mounted.current && requestEpoch.current === epoch)
      notifyTextInput(current.current.onBlur, { nativeEvent: {} });
  };
  const updateEditor = (next: string) => {
    const pending = session.current;
    if (!pending) return;
    // A ref callback can run before the layout effect retires the old dialog.
    if (editorSecure.current !== !!current.current.secureTextEntry) return;
    const previous = editorText.current;
    try {
      if (!pending.setText)
        throw new RokuHostError(
          "C07_TEXT_ENTRY",
          "The keyboard port cannot update an active editor",
        );
      const admitted = keyboardDraft(next, textInputLimit(current.current.maxLength));
      editorText.current = admitted;
      // A port can publish a selection synchronously, then report a closed editor.
      if (pending.setText(admitted) === false && session.current === pending) {
        editorText.current = previous;
        blur();
      }
    } catch (error) {
      // An uncertain update cannot later submit the preceding draft.
      if (session.current === pending) {
        editorText.current = previous;
        blur();
      }
      throw error;
    }
  };
  useLayoutEffect(() => {
    if (!session.current) return;
    if (editorSecure.current !== !!props.secureTextEntry) {
      // setText can replace the draft, but cannot change how the dialog displays it.
      warnOnce(
        "text-input-secure-mode",
        "C07_TEXT_ENTRY",
        "TextInput ended editing because secureTextEntry changed. Focus it again to continue.",
      );
      blur();
    } else if (!editable) blur();
  }, [editable, props.secureTextEntry]);
  useLayoutEffect(() => {
    if (controlled === undefined) return;
    try {
      updateEditor(controlled);
    } catch {
      degraded(
        "C07_TEXT_ENTRY",
        "The keyboard could not update its draft. TextInput ended editing and kept the controlled value.",
        "C07_TEXT_ENTRY:controlled",
      );
    }
  }, [controlled, editCount]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") blur();
    });
    return subscription.remove;
  }, []);
  // One handle for the mounted lifetime: the ref receives it, and a remote
  // Select on the input opens the keyboard through it.
  const handle = useMemo(
    () =>
      aliasNativeViewHandle(
        {
          get nativeID() {
            return label.current?.nativeID ?? "";
          },
          measure: (callback) => label.current?.measure(callback),
          measureInWindow: (callback) => label.current?.measureInWindow(callback),
          measureLayout: (relative, success, failure) =>
            label.current?.measureLayout(relative, success, failure),
          requestTVFocus: () => label.current?.requestTVFocus(),
          setNativeProps(values) {
            if (!mounted.current || !host.active) {
              degraded("RETIRED_VIEW", "Ignoring setNativeProps after the input unmounted.");
              return;
            }
            const { text, ...rest } = values;
            const next = inputText(text);
            if (next !== undefined) {
              updateEditor(next);
              host.runSync(() => setText(next));
            }
            if (Object.keys(rest).length) label.current?.setNativeProps(rest);
          },
          clear() {
            if (!mounted.current || !host.active) return;
            updateEditor("");
            host.runSync(() => setText(""));
          },
          focus() {
            if (
              !mounted.current ||
              !host.active ||
              !allowsKeyboard(current.current) ||
              session.current ||
              AppState.currentState === "background" ||
              AppState.currentState === "inactive"
            )
              return;
            const port = host.textEntry;
            if (!port) {
              degraded(
                "C07_TEXT_ENTRY",
                "The Roku host has no keyboard port; TextInput remains visible without opening an editor.",
                "C07_TEXT_ENTRY:no-keyboard",
              );
              return;
            }
            const ownsRequest = prepareKeyboardFocus();
            if (!ownsRequest() || !mounted.current || !host.active || session.current) return;
            host.cancelInput();
            // Press-out/cancel callbacks may have admitted a newer editor.
            if (!ownsRequest() || !mounted.current || !host.active || session.current) return;
            // Blur and press-out handlers may have changed the field and its draft.
            const input = current.current;
            if (!allowsKeyboard(input)) return;
            const secure = !!input.secureTextEntry;
            const epoch = ++requestEpoch.current;
            const domain =
              input.inputMode === undefined
                ? input.keyboardType
                : ((
                    {
                      email: "email-address",
                      decimal: "decimal-pad",
                      numeric: "numeric",
                      tel: "phone-pad",
                    } as Record<string, string>
                  )[input.inputMode] ?? "default");
            const limit = textInputLimit(input.maxLength);
            if (input.maxLength != null && (input.maxLength !== limit || limit === 0))
              warnOnce(
                "text-input-native-limit",
                "C07_TEXT_ENTRY_MAX_LENGTH",
                "Roku's keyboard accepts limits from 1 to 4096. TextInput applies its supported limit to the submitted text.",
              );
            const draft = keyboardDraft(latestValue.current, limit);
            const pending = port.open({
              title: keyboardTitle(input),
              text: draft,
              secure,
              domain: secure
                ? "password"
                : domain === "email-address"
                  ? "email"
                  : ["number-pad", "numeric", "decimal-pad", "phone-pad"].includes(domain ?? "")
                    ? "numeric"
                    : "generic",
              maxLength: Math.max(1, limit),
            });
            if (
              !ownsRequest() ||
              !mounted.current ||
              !host.active ||
              secure !== !!current.current.secureTextEntry
            ) {
              void pending.result.catch(() => {});
              pending.close();
              return;
            }
            editorSecure.current = secure;
            session.current = pending;
            editorText.current = draft;
            if (typeof __DEV__ !== "undefined" && __DEV__) warnKeyboardProps(input, true);
            const currentRequest = () =>
              mounted.current && host.active && requestEpoch.current === epoch;
            void pending.result
              .then((result) => {
                if (!currentRequest() || session.current !== pending) return;
                const next =
                  result == null
                    ? undefined
                    : keyboardDraft(result, textInputLimit(current.current.maxLength));
                const finalText = next ?? editorText.current;
                const changed = next !== editorText.current;
                session.current = undefined;
                editorText.current = "";
                releaseEditor();
                if (!currentRequest()) return;
                host.runSync(() => {
                  if (next !== undefined) {
                    setText(next);
                    if (typeof current.current.value !== "string") latestValue.current = next;
                    if (changed) emitChange(next);
                    if (!currentRequest()) return;
                    notifyTextInput(current.current.onSubmitEditing, {
                      nativeEvent: { text: next },
                    });
                  }
                  if (currentRequest())
                    notifyTextInput(current.current.onEndEditing, {
                      nativeEvent: { text: finalText },
                    });
                  if (currentRequest())
                    notifyTextInput(current.current.onBlur, { nativeEvent: {} });
                });
              })
              .catch(() => {
                if (!currentRequest()) return;
                if (session.current === pending) {
                  try {
                    blur();
                  } catch {
                    // blur retires the session before invoking the provider or callbacks.
                  }
                }
                warnOnce(
                  "text-entry-result",
                  "RNR_TEXT_ENTRY_RESULT",
                  "The TextInput editing session could not finish; the field remains editable.",
                );
              });
            const untrack = trackKeyboardSession(
              pending,
              () => {
                if (session.current === pending) blur();
              },
              () => mounted.current && host.active,
            );
            // A keyboardDidShow listener can dismiss this editor and even
            // reopen the same field before trackKeyboardSession returns.
            if (!currentRequest() || session.current !== pending) {
              untrack();
              return;
            }
            keyboardRelease.current = untrack;
            try {
              notifyTextInput(current.current.onFocus, { nativeEvent: {} });
              if (!currentRequest() || session.current !== pending) return;
              const retain = (remove: (() => void) | undefined) => {
                // A synchronous replay may retire this input before subscribe
                // returns its remover. Never attach it to a successor.
                if (!currentRequest() || session.current !== pending) {
                  remove?.();
                  return false;
                }
                if (remove) textRelease.current.push(remove);
                return true;
              };
              const removeText = pending.subscribeText?.((text) => {
                if (!currentRequest() || session.current !== pending) return;
                const next = keyboardDraft(text, textInputLimit(current.current.maxLength));
                if (next === editorText.current) return;
                editorText.current = next;
                host.runSync(() => {
                  setText(next);
                  setEditCount((count) => count + 1);
                  if (typeof current.current.value !== "string") latestValue.current = next;
                  emitChange(next);
                });
              });
              if (!retain(removeText)) return;
              let lastSelection: { start: number; end: number } | undefined;
              retain(
                pending.subscribeSelection?.(({ start, end }) => {
                  if (!currentRequest() || session.current !== pending) return;
                  if (
                    !Number.isSafeInteger(start) ||
                    !Number.isSafeInteger(end) ||
                    start < 0 ||
                    end < start ||
                    end > editorText.current.length ||
                    (lastSelection?.start === start && lastSelection.end === end)
                  )
                    return;
                  lastSelection = { start, end };
                  if (current.current.onSelectionChange)
                    host.runSync(() =>
                      notifyTextInput(current.current.onSelectionChange, {
                        nativeEvent: { selection: { start, end } },
                      }),
                    );
                }),
              );
            } catch (error) {
              if (session.current === pending) {
                try {
                  blur();
                } catch {
                  /* Retain the original focus/subscription failure. */
                }
              }
              throw error;
            }
          },
          blur: () => blur(true),
          isFocused: () => mounted.current && session.current !== undefined,
        },
        () => label.current,
      ),
    [host],
  );
  useImperativeHandle(ref, () => handle, [handle]);
  useEffect(() => {
    mountedInputs.add(handle);
    return () => {
      mountedInputs.delete(handle);
    };
  }, [handle]);
  // A root without remote input (some tests and custom hosts) keeps the
  // input reachable only through its ref.
  const remote = editable && host.input !== undefined;
  // As on react-native-tvos, autoFocus gives the input remote focus when it
  // mounts; Select then opens the keyboard.
  useEffect(() => {
    if (!props.autoFocus || !editable) return;
    let canceled = false;
    void host.whenCommitted().then(
      () => {
        if (!canceled) label.current?.requestTVFocus();
      },
      () => undefined,
    );
    return () => {
      canceled = true;
    };
  }, []);
  const display = value || inputText(props.placeholder) || "";
  const alignment = props.textAlign && resolveTextInputAlignment(props.textAlign, props.style);
  return createElement(
    Text,
    {
      ...props,
      ref: label,
      // The keyboard session owns the public focus and blur events.
      onFocus: undefined,
      onBlur: undefined,
      // An editable input is a remote focus target; Select opens the keyboard.
      focusable: remote && props.focusable !== false ? undefined : false,
      onPress: remote
        ? (event) => {
            notifyTextInput(props.onPress, event);
            handle.focus();
          }
        : undefined,
      accessibilityRole: props.accessibilityRole ?? (props.role ? undefined : "text"),
      numberOfLines: props.multiline ? 0 : 1,
      style: [
        props.style,
        alignment && { textAlign: alignment },
        !value && props.placeholderTextColor != null
          ? { color: props.placeholderTextColor }
          : undefined,
      ],
    },
    props.secureTextEntry && value ? "•".repeat(value.length) : display,
  );
});
TextInputComponent.displayName = "RokuTextInput";

/** React Native's static helpers. An input is focused while its keyboard
 * dialog is open; navigation libraries use these to close the keyboard first. */
export const TextInput = Object.assign(TextInputComponent, {
  State: Object.freeze({
    currentlyFocusedInput: (): NativeTextInputHandle | null =>
      [...mountedInputs].find((input) => input.isFocused()) ?? null,
    focusTextInput: (input?: NativeTextInputHandle | null): void => input?.focus(),
    blurTextInput: (input?: NativeTextInputHandle | null): void => input?.blur(),
  }),
});
