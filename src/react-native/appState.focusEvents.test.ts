import { expect, it, vi } from "vitest";
import { AppState, bindNativeEnvironment } from "./environment";
import { NativeSystemState } from "./NativeSystemState";

it("emits focus and blur only for observed host focus changes", () => {
  const system = new NativeSystemState({ appState: "active" });
  const unbind = bindNativeEnvironment({ system, viewport: { width: 800, height: 600 } });
  const focus = vi.fn(),
    blur = vi.fn(),
    change = vi.fn();
  const focused = AppState.addEventListener("focus", focus);
  const blurred = AppState.addEventListener("blur", blur);
  const changed = AppState.addEventListener("change", change);
  try {
    system.publish({ appState: "background" });
    system.publish({ appState: "active" });
    expect(change.mock.calls).toEqual([["background"], ["active"]]);
    expect(focus).not.toHaveBeenCalled();
    expect(blur).not.toHaveBeenCalled();

    system.publish({ appFocused: false });
    system.publish({ appFocused: false });
    system.publish({ appFocused: true });
    expect(blur).toHaveBeenCalledExactlyOnceWith();
    expect(focus).toHaveBeenCalledExactlyOnceWith();
    expect(change).toHaveBeenCalledTimes(2);
    blurred.remove();
    system.publish({ appFocused: false });
    expect(blur).toHaveBeenCalledOnce();
  } finally {
    focused.remove();
    blurred.remove();
    changed.remove();
    unbind();
  }
});
