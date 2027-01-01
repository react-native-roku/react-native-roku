import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRenderPulse } from "../scene/renderPulse";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createDirectReconciler } from "./reconciler";
import { DirectScene } from "./scene";

function fixture() {
  const port = new RecordingSceneGraph();
  const frame = port.create("rectangle");
  const writes: { colour: string; batch: number }[] = [];
  const report = vi.fn();
  const pulse = createRenderPulse((colour) => {
    port.batch(() => {
      port.set(frame, "color", colour);
      writes.push({ colour, batch: port.hostCommits });
    });
  }, report);
  const root = createDirectReconciler(
    new DirectScene(Object.assign(port, { requestMaskRepaint: pulse.afterMaskReveal }), {
      viewport: { width: 1920, height: 1080 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 20 }) },
    }),
  );
  const mask = (key: string, ready: boolean, composedMask: boolean) =>
    h(
      "maskGroup",
      { key, layout: { composedMask } },
      h("group", { layout: { maskReadiness: ready } }),
    );
  return {
    pulse,
    writes,
    report,
    render(outer: boolean, inner: boolean, { visible = true, covered = false } = {}) {
      root.render(
        h(
          "group",
          { fields: { visible }, layout: { style: { display: covered ? "none" : "flex" } } },
          mask("outer", outer, true),
          mask("inner", inner, true),
          mask("corner", inner, false),
        ),
      );
    },
    close() {
      pulse.close();
      root.unmount();
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("keeps a composed mask active and preserves each child's visibility across reveal", () => {
  const port = new RecordingSceneGraph();
  const root = createDirectReconciler(
    new DirectScene(port, {
      viewport: { width: 300, height: 200 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 20 }) },
    }),
  );
  const render = (ready: boolean, secondVisible: boolean) =>
    root.render(
      h(
        "maskGroup",
        { layout: { composedMask: true } },
        h(
          "group",
          {
            layout: {
              decoration: "background",
              paintWrapper: true,
              layoutOnlyMaskGate: true,
              maskReadiness: ready,
            },
          },
          h("group", { fields: { id: "first" } }),
          h("group", { fields: { id: "second", visible: secondVisible } }),
        ),
      ),
    );
  try {
    render(false, false);
    const [mask] = port.root.children;
    const [first, second] = mask.children;
    expect(mask.type).toBe("maskGroup");
    expect(mask.fields.visible).not.toBe(false);
    expect(first.fields).toMatchObject({ id: "first", visible: false });
    expect(second.fields).toMatchObject({ id: "second", visible: false });
    render(true, false);
    expect(mask.children).toEqual([first, second]);
    expect(first.fields.visible).toBe(true);
    expect(second.fields.visible).toBe(false);
    render(true, true);
    expect(second.fields.visible).toBe(true);
  } finally {
    root.unmount();
  }
});

it("coalesces reveals and restores the colour 100 ms later in another native batch", () => {
  const f = fixture();
  try {
    f.render(false, false);
    f.render(true, false);
    vi.advanceTimersByTime(17);
    f.render(true, true);
    vi.advanceTimersByTime(14);
    expect(f.writes).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(f.writes.map(({ colour }) => colour)).toEqual(["0x00000001"]);
    vi.advanceTimersByTime(99);
    expect(f.writes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(f.writes.map(({ colour }) => colour)).toEqual(["0x00000001", "0x00000000"]);
    expect(f.writes[1]!.batch).toBeGreaterThan(f.writes[0]!.batch);
    expect(f.pulse.maskRepaintPulses).toBe(1);

    f.render(false, true);
    f.render(true, true);
    vi.advanceTimersByTime(132);
    expect(f.pulse.maskRepaintPulses).toBe(2);
    expect(f.report).not.toHaveBeenCalled();
  } finally {
    f.close();
  }
});

it.each([{ visible: false }, { covered: true }])(
  "skips a hidden screen and pulses when its retained masks become visible (%j)",
  (hide) => {
    const f = fixture();
    try {
      f.render(false, false);
      f.render(true, true);
      vi.advanceTimersByTime(10);
      f.render(true, true, hide);
      vi.advanceTimersByTime(150);
      expect(f.writes).toHaveLength(0);

      f.render(true, true);
      vi.advanceTimersByTime(132);
      expect(f.pulse.maskRepaintPulses).toBe(1);

      f.render(true, true, hide);
      vi.advanceTimersByTime(150);
      expect(f.pulse.maskRepaintPulses).toBe(1);
      f.render(true, true);
      vi.advanceTimersByTime(132);
      expect(f.pulse.maskRepaintPulses).toBe(2);
    } finally {
      f.close();
    }
  },
);

it("pulses once more about a second after a coalesced reveal wave", () => {
  const f = fixture();
  try {
    f.render(true, false);
    vi.advanceTimersByTime(15);
    f.render(true, true);
    vi.advanceTimersByTime(1016);
    expect(f.pulse.maskRepaintPulses).toBe(1);
    expect(f.writes).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(f.pulse.maskRepaintPulses).toBe(2);
    expect(f.writes.at(-1)?.colour).toBe("0x00000001");
    vi.advanceTimersByTime(100);
    expect(f.writes.at(-1)?.colour).toBe("0x00000000");
    expect(f.writes[3]!.batch).toBeGreaterThan(f.writes[2]!.batch);
    vi.advanceTimersByTime(1_000);
    expect(f.writes).toHaveLength(4);
  } finally {
    f.close();
  }
});

it.each([{ visible: false }, { covered: true }])(
  "rechecks visibility before issuing the follow-up pulse (%j)",
  (hide) => {
    const f = fixture();
    try {
      f.render(true, true);
      vi.advanceTimersByTime(132);
      f.render(true, true, hide);
      vi.advanceTimersByTime(1_000);
      expect(f.pulse.maskRepaintPulses).toBe(1);
      expect(f.writes).toHaveLength(2);
    } finally {
      f.close();
    }
  },
);

it("serializes a due follow-up with another wave and retires timers on close", () => {
  const f = fixture();
  f.render(true, false);
  vi.advanceTimersByTime(960);
  f.render(true, true);
  vi.advanceTimersByTime(72);
  expect(f.pulse.maskRepaintPulses).toBe(2);
  expect(f.writes.map(({ colour }) => colour)).toEqual(["0x00000001", "0x00000000", "0x00000001"]);
  vi.advanceTimersByTime(60);
  expect(f.pulse.maskRepaintPulses).toBe(3);
  expect(f.writes.map(({ colour }) => colour).slice(3)).toEqual(["0x00000000", "0x00000001"]);
  expect(f.writes[4]!.batch).toBeGreaterThan(f.writes[3]!.batch);
  vi.advanceTimersByTime(100);
  f.close();
  vi.advanceTimersByTime(1_000);
  expect(f.writes).toHaveLength(6);
});

it("shares the trailing repaint across nearby waves and bounds postponement", () => {
  const f = fixture();
  try {
    let lastVisible = true;
    for (let i = 0; i < 4; i++) {
      f.pulse.afterMaskReveal(() => i === 0 || lastVisible || i === 3);
      vi.advanceTimersByTime(132);
    }
    expect(f.pulse.maskRepaintPulses).toBe(4);
    lastVisible = false;
    // Waves at 32, 164 and 296 share a repaint even if only the first survives.
    vi.advanceTimersByTime(1295 - 528);
    expect(f.pulse.maskRepaintPulses).toBe(4);
    vi.advanceTimersByTime(1);
    expect(f.pulse.maskRepaintPulses).toBe(5);
    vi.advanceTimersByTime(132);
    expect(f.pulse.maskRepaintPulses).toBe(6);
    vi.runAllTimers();
    expect(f.writes).toHaveLength(12);
  } finally {
    f.close();
  }
});

it("joins a later batch once and leaves the normal restore and follow-up in place", () => {
  const f = fixture();
  try {
    f.render(true, false);
    vi.advanceTimersByTime(15);
    f.pulse.joinBatch();
    expect(f.writes).toHaveLength(0);
    vi.advanceTimersByTime(1);
    f.pulse.joinBatch();
    f.pulse.joinBatch();
    expect(f.writes).toHaveLength(1);
    vi.advanceTimersByTime(99);
    expect(f.writes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(f.writes.at(-1)?.colour).toBe("0x00000000");
    vi.runAllTimers();
    expect(f.writes).toHaveLength(4);
  } finally {
    f.close();
  }
});

it("never consumes a new reveal in its own batch or postpones the first deadline", () => {
  const f = fixture();
  try {
    f.render(true, false);
    vi.advanceTimersByTime(20);
    f.render(true, true);
    f.pulse.joinBatch();
    expect(f.writes).toHaveLength(0);
    vi.advanceTimersByTime(12);
    expect(f.writes).toHaveLength(1);
  } finally {
    f.close();
  }
});
