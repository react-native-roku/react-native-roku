import { afterEach, describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { NativeInput } from "./NativeInput";

declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;

afterEach(() => vi.useRealTimers());
function target() {
  return {
    enabled: () => true,
    focus: vi.fn(),
    pressed: vi.fn(),
    activate: vi.fn(),
    longPress: vi.fn(),
  };
}
const warnings = developmentWarnings();

it("only batches a directional release when an observer can handle it or input is queued", () => {
  const input = new NativeInput();
  const render = vi.fn((work: () => void) => work());
  input.bindRenderer(render);
  const release = { key: "right", phase: "up" } as const;
  try {
    expect(input.dispatch(release)).toBe(false);
    const direct =
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" && __RNR_EXPERIMENT_DIRECT_COMMIT__;
    expect(render).toHaveBeenCalledTimes(direct ? 0 : 1);
    render.mockClear();
    const observer = vi.fn();
    input.subscribe(observer);
    input.dispatch(release);
    expect(render).toHaveBeenCalledOnce();
    expect(observer).toHaveBeenCalledWith({ eventType: "right", eventKeyAction: 1, repeat: false });
  } finally {
    input.dispose();
  }
});

it("keeps remote observers and Back ownership live when callbacks fail", async () => {
  const input = new NativeInput();
  const calls: string[] = [];
  try {
    input.subscribe(() => {
      calls.push("observer throws");
      throw new Error("remote observer threw");
    });
    input.subscribe(async () => {
      calls.push("observer rejects");
      throw new Error("remote observer rejected");
    });
    input.subscribe((event) => {
      calls.push(event.eventType);
    });
    input.addBackHandler(() => {
      calls.push("handled");
      return true;
    });
    input.addBackHandler(() => {
      calls.push("back throws");
      throw new Error("back observer threw");
    });
    expect(input.dispatch({ key: "back", phase: "down" })).toBe(true);
    await Promise.resolve();
    expect(calls).toEqual([
      "observer throws",
      "observer rejects",
      "back",
      "back throws",
      "handled",
    ]);
    expect(warnings.count("C07_REMOTE_OBSERVER")).toBe(1);
  } finally {
    input.dispose();
  }
});

it("keeps native focus, Select and settled notifications live through activity observer faults", async () => {
  const input = new NativeInput();
  const button = target();
  const activity: string[] = [];
  try {
    input.register("entry", button);
    input.subscribeActivity((kind) => {
      if (kind === "key") throw Error("activity observer threw");
    });
    input.subscribeActivity(async (kind) => {
      if (kind === "settled") throw Error("activity observer rejected");
    });
    input.subscribeActivity((kind) => activity.push(kind));
    input.observeFocus("entry", true);
    expect(() => input.dispatch({ key: "select", phase: "down" })).not.toThrow();
    input.dispatch({ key: "select", phase: "up" });
    await Promise.resolve();
    await Promise.resolve();
    expect(input.focusedID).toBe("entry");
    expect(button.activate).toHaveBeenCalledOnce();
    expect(activity).toEqual(["focus", "key", "key", "settled"]);
    expect(warnings.count("C07_REMOTE_OBSERVER")).toBe(1);
  } finally {
    input.dispose();
  }
});

describe("observed native focus and activation", () => {
  it("keeps keys in order while the first programmatic focus waits for placement", () => {
    const input = new NativeInput();
    const moves: string[] = [];
    input.register("initial", target());
    input.bindNavigation((key) => {
      moves.push(key);
      return true;
    });
    try {
      const release = input.holdDirections("preferred");
      input.dispatch({ key: "right", phase: "down" });
      input.dispatch({ key: "right", phase: "up" });
      expect(moves).toEqual([]);
      input.requestFocus("initial", "preferred", undefined, input.queuedDirectionCount);
      release();
      expect(moves).toEqual([]);
      input.observeFocus("initial", true);
      expect(moves).toEqual(["right"]);
    } finally {
      input.dispose();
    }
  });
  it("keeps queued directions through an SDK timer that fires before the observation deadline", async () => {
    vi.useFakeTimers();
    const realSchedule = globalThis.setTimeout;
    // The first timer starts the interval after the requesting turn; the
    // second is the observation deadline, which the SDK fires early here.
    const schedule = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementationOnce((callback, delay, ...args) => realSchedule(callback, delay, ...args))
      .mockImplementationOnce((callback, _delay, ...args) => realSchedule(callback, 1, ...args));
    const input = new NativeInput();
    const destinations: string[] = [];
    for (const id of ["first", "second", "third"]) input.register(id, target());
    input.bindNavigation(() => {
      const next = input.focusedID === "first" ? "second" : "third";
      destinations.push(next);
      input.requestFocus(next, "directional");
      return true;
    });
    try {
      input.observeFocus("first", true);
      input.dispatch({ key: "down", phase: "down" });
      input.dispatch({ key: "down", phase: "down" });
      await vi.advanceTimersByTimeAsync(1);
      expect(input.focusedID).toBe("first");
      expect(destinations).toEqual(["second"]);
      input.observeFocus("second", true);
      expect(destinations).toEqual(["second", "third"]);
      input.observeFocus("third", true);
      expect(input.focusedID).toBe("third");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      input.dispose();
      schedule.mockRestore();
    }
  });

  it("keeps queued directions when the turn that sends a request outlasts the observation interval", async () => {
    // Roku Ultra trace: the turn that requested card 43 rendered for 257 ms,
    // two Downs queued meanwhile, the observation timer fired first and the
    // gainFocus observation for card 43 arrived 9 ms later.
    vi.useFakeTimers();
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const input = new NativeInput();
    const destinations: string[] = [];
    const next: Record<string, string> = { first: "second", second: "third", third: "fourth" };
    for (const id of ["first", "second", "third", "fourth"]) input.register(id, target());
    input.bindNavigation(() => {
      const to = next[input.focusedID!]!;
      destinations.push(to);
      input.requestFocus(to, "directional");
      now += 257; // The renderer commits the move before the turn ends.
      return true;
    });
    try {
      input.observeFocus("first", true);
      input.dispatch({ key: "down", phase: "down" });
      input.dispatch({ key: "down", phase: "down" });
      input.dispatch({ key: "down", phase: "down" });
      await vi.advanceTimersByTimeAsync(250);
      input.observeFocus("second", true);
      expect(destinations).toEqual(["second", "third"]);
      input.observeFocus("third", true);
      input.observeFocus("fourth", true);
      expect(destinations).toEqual(["second", "third", "fourth"]);
      expect(input.focusedID).toBe("fourth");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      input.dispose();
      clock.mockRestore();
    }
  });

  it("replays queued directions when the requested focus is observed after the deadline", async () => {
    // Roku Ultra trace: a menu had just remounted, so the JavaScript thread was
    // busy. The first Down requested menu-watch, the second queued behind it,
    // and the gainFocus observation arrived 536 ms later, after the 250 ms
    // deadline had abandoned the request. The second Down was dropped.
    vi.useFakeTimers();
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const input = new NativeInput();
    const destinations: string[] = [];
    const next: Record<string, string> = { home: "watch", watch: "expo", expo: "autoplay" };
    for (const id of ["home", "watch", "expo", "autoplay"]) input.register(id, target());
    input.bindNavigation(() => {
      const to = next[input.focusedID!]!;
      destinations.push(to);
      input.requestFocus(to, "directional");
      return true;
    });
    try {
      input.observeFocus("home", true);
      input.dispatch({ key: "down", phase: "down" });
      input.dispatch({ key: "down", phase: "down" });
      // The thread stays busy after the requesting turn: the deadline passes.
      await vi.advanceTimersByTimeAsync(0);
      now += 536;
      await vi.advanceTimersByTimeAsync(250);
      expect(destinations).toEqual(["watch"]);
      // The observation that was waiting behind the timer arrives.
      input.observeFocus("watch", true);
      input.observeFocus("home", false);
      expect(destinations).toEqual(["watch", "expo"]);
      input.observeFocus("expo", true);
      expect(input.focusedID).toBe("expo");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      input.dispose();
      clock.mockRestore();
    }
  });

  it("drops directions queued for a request that expired and landed elsewhere", async () => {
    vi.useFakeTimers();
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const input = new NativeInput();
    const destinations: string[] = [];
    for (const id of ["home", "watch", "other"]) input.register(id, target());
    input.bindNavigation(() => {
      destinations.push("watch");
      input.requestFocus("watch", "directional");
      return true;
    });
    try {
      input.observeFocus("home", true);
      input.dispatch({ key: "down", phase: "down" });
      input.dispatch({ key: "down", phase: "down" });
      await vi.advanceTimersByTimeAsync(0);
      now += 536;
      await vi.advanceTimersByTimeAsync(250);
      // Native focus went somewhere else; the queued Down must not replay later.
      input.observeFocus("other", true);
      input.observeFocus("watch", true);
      expect(destinations).toEqual(["watch"]);
    } finally {
      input.dispose();
      clock.mockRestore();
    }
  });

  it("requires an observed owner and activates once after key release", () => {
    const input = new NativeInput(),
      button = target();
    input.register("button", button);
    expect(input.dispatch({ key: "select", phase: "down" })).toBe(false);
    input.observeFocus("button", true);
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "repeat" });
    input.dispatch({ key: "select", phase: "up" });
    input.dispatch({ key: "select", phase: "up" });
    expect(button.focus).toHaveBeenCalledExactlyOnceWith(true);
    expect(button.activate).toHaveBeenCalledTimes(1);
    expect(button.pressed.mock.calls).toEqual([[true], [false]]);
    input.dispose();
  });
  it("cancels a held key on observed focus loss and ignores late observations for retired targets", () => {
    const input = new NativeInput(),
      first = target(),
      second = target();
    const remove = input.register("first", first);
    input.register("second", second);
    input.observeFocus("first", true);
    input.dispatch({ key: "select", phase: "down" });
    input.observeFocus("second", true);
    input.dispatch({ key: "select", phase: "up" });
    expect(first.activate).not.toHaveBeenCalled();
    expect(second.activate).not.toHaveBeenCalled();
    expect(first.focus.mock.calls).toEqual([[true], [false]]);
    remove();
    input.observeFocus("first", true);
    expect(input.focusedID).toBe("second");
    input.dispose();
  });
  it("keeps a long press distinct from a short activation and clears its timer", async () => {
    vi.useFakeTimers();
    const input = new NativeInput(),
      button = target();
    input.register("button", button);
    input.observeFocus("button", true);
    input.dispatch({ key: "select", phase: "down" });
    await vi.advanceTimersByTimeAsync(500);
    input.dispatch({ key: "select", phase: "up" });
    expect(button.longPress).toHaveBeenCalledTimes(1);
    expect(button.activate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    input.dispose();
  });
  it("activates a physical tap when its release reaches JS after the long-press timer", () => {
    vi.useFakeTimers();
    const input = new NativeInput(),
      button = target();
    input.register("card", button);
    input.observeFocus("card", true);
    // The render thread received up at 65 ms. Neither its callback nor a
    // native confirmation can run in JS until the busy commit finishes.
    const confirm = vi.fn();
    input.dispatch({ key: "select", phase: "down", selectTiming: { elapsedMs: 0, confirm } });
    vi.advanceTimersByTime(550);
    input.dispatch({ key: "select", phase: "up", selectTiming: { elapsedMs: 65 } });
    expect(button.longPress).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledOnce();
    expect(button.activate).toHaveBeenCalledOnce();
    input.dispose();
  });

  it.each([true, false])(
    "recognizes a physical hold once with an early confirmation %s",
    (early) => {
      vi.useFakeTimers();
      const input = new NativeInput(),
        button = { ...target(), longPressDelay: 700 };
      input.register("card", button);
      input.observeFocus("card", true);
      let reply: ((duration: number) => void) | undefined;
      input.dispatch({
        key: "select",
        phase: "down",
        selectTiming: {
          elapsedMs: 0,
          confirm: (callback) => {
            reply = callback;
          },
        },
      });
      vi.advanceTimersByTime(700);
      if (early) {
        reply?.(705);
        expect(button.longPress).toHaveBeenCalledOnce();
      }
      input.dispatch({ key: "select", phase: "up", selectTiming: { elapsedMs: 750 } });
      reply?.(705);
      expect(button.longPress).toHaveBeenCalledOnce();
      expect(button.activate).not.toHaveBeenCalled();
      input.dispose();
    },
  );
  it("does not activate a target disabled while its key is held", () => {
    const input = new NativeInput(),
      button = target();
    let enabled = true;
    button.enabled = () => enabled;
    input.register("button", button);
    input.observeFocus("button", true);
    input.dispatch({ key: "select", phase: "down" });
    enabled = false;
    input.dispatch({ key: "select", phase: "up" });
    expect(button.activate).not.toHaveBeenCalled();
    expect(button.pressed.mock.calls).toEqual([[true], [false]]);
    input.dispose();
  });
  it("orders back handlers by ownership and releases all observers", () => {
    const input = new NativeInput(),
      events: unknown[] = [],
      called: string[] = [];
    input.subscribe((event) => events.push(event));
    input.addBackHandler(() => {
      called.push("outer");
      return true;
    });
    const remove = input.addBackHandler(() => {
      called.push("inner");
      return true;
    });
    expect(input.dispatch({ key: "back", phase: "down" })).toBe(true);
    expect(called).toEqual(["inner"]);
    remove();
    input.dispatch({ key: "back", phase: "down" });
    expect(called).toEqual(["inner", "outer"]);
    expect(events).toHaveLength(2);
    input.dispose();
    expect(input.observerCount).toBe(0);
    expect(input.targetCount).toBe(0);
  });
  it("ignores a release/repeat carried across a route and preserves an unrelated held owner", () => {
    const input = new NativeInput(),
      first = target(),
      second = target();
    const remove = input.register("first", first);
    input.register("second", second);
    input.observeFocus("second", true);
    input.dispatch({ key: "select", phase: "repeat" });
    input.dispatch({ key: "select", phase: "up" });
    expect(second.activate).not.toHaveBeenCalled();
    input.dispatch({ key: "select", phase: "down" });
    remove();
    input.dispatch({ key: "select", phase: "up" });
    expect(second.activate).toHaveBeenCalledTimes(1);
    input.dispose();
  });
  it("does not leave a long-press timer behind when press-in retires its target", () => {
    vi.useFakeTimers();
    const input = new NativeInput(),
      button = target();
    const remove = input.register("button", button);
    button.pressed.mockImplementation((pressed) => {
      if (pressed) remove();
    });
    input.observeFocus("button", true);
    input.dispatch({ key: "select", phase: "down" });
    expect(vi.getTimerCount()).toBe(0);
    input.dispose();
  });
});

it("keeps direction observers in the renderer batch before handing input to navigation", () => {
  const input = new NativeInput();
  const events: string[] = [];
  let batching = false;
  input.bindRenderer((work) => {
    batching = true;
    try {
      work();
    } finally {
      batching = false;
    }
  });
  input.register("left", { ...target(), tag: 7 });
  input.observeFocus("left", true);
  input.bindNavigation((key) => {
    expect(batching).toBe(true);
    events.push("navigation " + key);
    return true;
  });
  input.subscribe(({ eventType, eventKeyAction, tag }) => {
    expect(batching).toBe(true);
    expect(tag).toBe(7);
    events.push("observer " + eventType + " " + eventKeyAction);
    return eventType === "left";
  });
  try {
    expect(input.dispatch({ key: "left", phase: "down" })).toBe(true);
    expect(input.dispatch({ key: "right", phase: "down" })).toBe(true);
    expect(input.dispatch({ key: "right", phase: "up" })).toBe(false);
    expect(events).toEqual([
      "observer left 0",
      "observer right 0",
      "navigation right",
      "observer right 1",
    ]);
  } finally {
    input.dispose();
  }
});
