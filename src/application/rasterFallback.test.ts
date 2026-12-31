import { createElement, useState, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { acquireForCommit } from "../graphics/acquireRaster";
import { TextRasterCache } from "../graphics/TextRasterCache";
import type { NativeGraphics } from "../graphics/surfaces";
import { BitmapLayer } from "../graphics/BitmapLayer";
import type { TextRasterProvider } from "../graphics/textRaster.types";
import { imageProbeTimeoutMs } from "../react-native/imageProbe";
import { developmentWarnings } from "../host/degrade.fixture";
import { Pressable, Text, View } from "../react-native/primitives";
import { RokuHostError } from "../scene/sceneGraph.types";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { recordedBitmapUri } from "../testing/recordedBitmap.fixture";
import { mountApplication } from "./mountApplication";

const warnings = developmentWarnings();
function mount(
  element: ReactNode,
  raster: TextRasterProvider,
  graphics: NativeGraphics = { effects: true, composedMasks: true },
) {
  const scene = new RecordingSceneGraph();
  const onError = vi.fn();
  const selected = vi.fn();
  const app = mountApplication(
    {
      scene,
      viewport: { width: 640, height: 360 },
      graphics,
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: (text) => text.length * 10 }),
      },
      textRaster: raster,
      onError,
    },
    {
      webRuntime: "host",
      createContent: () => ({
        element: createElement(
          View,
          {},
          element,
          createElement(
            Pressable,
            { nativeID: "open", hasTVPreferredFocus: true, onPress: selected },
            createElement(Text, {}, "Open"),
          ),
        ),
      }),
    },
  );
  const nodes = () => [...scene.nodes.values()];
  const stillUsable = async () => {
    await app.whenCommitted();
    expect(onError).not.toHaveBeenCalled();
    expect(nodes().some((n) => n.fields.id === "roku-error-reload")).toBe(false);
    app.input.observeFocus("open", true);
    app.remote({ key: "select", phase: "down" });
    app.remote({ key: "select", phase: "up" });
    expect(selected).toHaveBeenCalledOnce();
  };
  return { app, scene, nodes, stillUsable };
}

const headingStyle = { width: 200, height: 40, fontSize: 20, letterSpacing: 1 };
const timeout = () =>
  new RokuHostError("C04_RASTER_TIMEOUT", "Native text raster operation timed out");
const image = () => ({
  image: { uri: "fixture:/heading.png", width: 100, height: 32, inset: 0 },
  release: vi.fn(),
});

it("keeps a refused heading usable when the attached development console throws", async () => {
  const reject = vi.fn().mockRejectedValue(timeout());
  warnings.warn.mockImplementation(() => {
    throw Error("detached debug console");
  });
  const f = mount(createElement(Text, { style: headingStyle }, "Home heading"), {
    acquire: reject,
    dispose() {},
  });
  try {
    await vi.waitFor(() =>
      expect(
        f.nodes().some((node) => node.type === "label" && node.fields.text === "Home heading"),
      ).toBe(true),
    );
    expect(reject).toHaveBeenCalledTimes(2);
    await vi.waitFor(() =>
      expect(warnings.warn).toHaveBeenCalledExactlyOnceWith(
        "C04_TEXT_RASTER",
        expect.stringContaining("C04_RASTER_TIMEOUT"),
      ),
    );
    await f.stillUsable();
  } finally {
    await f.app.dispose();
  }
});

it("retries a refused heading once and keeps a successful bitmap and working input", async () => {
  const lease = image(),
    acquire = vi.fn().mockRejectedValueOnce(timeout()).mockResolvedValue(lease);
  const f = mount(createElement(Text, { style: headingStyle }, "Home"), { acquire, dispose() {} });
  try {
    await f.stillUsable();
    expect(acquire).toHaveBeenCalledTimes(2);
    expect(f.nodes().some((n) => recordedBitmapUri(n) === lease.image.uri)).toBe(true);
    expect(warnings.warn).not.toHaveBeenCalled();
  } finally {
    await f.app.dispose();
  }
  expect(lease.release).toHaveBeenCalledOnce();
});

it.each([false, true])(
  "draws readable text after two refusals, with one warning (mixed runs %s)",
  async (mixed) => {
    const refuse = vi
      .fn()
      .mockImplementationOnce(() => {
        throw Error("bitmap unavailable");
      })
      .mockRejectedValue(timeout());
    const f = mount(
      createElement(
        Text,
        { style: headingStyle },
        ...(mixed ? ["Ho", createElement(Text, {}, "me")] : ["Home"]),
      ),
      { acquire: refuse, acquireInline: refuse, dispose() {} },
    );
    try {
      await vi.waitFor(() =>
        expect(f.nodes().some((n) => n.type === "label" && n.fields.text === "Home")).toBe(true),
      );
      expect(refuse).toHaveBeenCalledTimes(2);
      await f.stillUsable();
      await vi.waitFor(() =>
        expect(warnings.all()).toEqual([expect.stringContaining("C04_TEXT_RASTER")]),
      );
    } finally {
      await f.app.dispose();
    }
  },
);

it("omits a refused graphic while preserving its layout and other controls", async () => {
  const pixels = vi.fn().mockRejectedValue(timeout());
  const f = mount(
    createElement(
      View,
      { nativeID: "graphic", style: { width: 72, height: 72 } },
      createElement(BitmapLayer, {
        identity: "icon",
        width: 72,
        height: 72,
        pixels: () => new Uint8Array(72 * 72 * 4),
      }),
    ),
    { acquire: vi.fn(), acquirePixels: pixels, dispose() {} },
  );
  try {
    await vi.waitFor(() => expect(pixels).toHaveBeenCalledTimes(2));
    await f.stillUsable();
    const box = f.nodes().find((n) => n.fields.id === "graphic");
    expect(box).toBeDefined();
    expect(box!.children).toHaveLength(0);
    expect(warnings.all()).toEqual([expect.stringContaining("C09_RASTER_PORT")]);
  } finally {
    await f.app.dispose();
  }
});

it("shows mask contents without rounded corners after both mask writes fail", async () => {
  const pixels = vi.fn().mockRejectedValue(timeout());
  const f = mount(
    createElement(
      View,
      { style: { overflow: "hidden", borderRadius: 10, width: 220, height: 70 } },
      createElement(Text, {}, "Still here"),
    ),
    { acquire: vi.fn(), acquirePixels: pixels, dispose() {} },
  );
  try {
    await vi.waitFor(() => {
      const mask = f.nodes().find((n) => n.type === "maskGroup");
      expect(mask?.children[0]?.fields.visible).toBe(true);
      expect(mask?.fields.maskUri).toBeFalsy();
      expect(f.nodes().some((n) => n.fields.text === "Still here")).toBe(true);
    });
    expect(pixels).toHaveBeenCalledTimes(2);
    await f.stillUsable();
    expect(warnings.all()).toEqual([expect.stringContaining("C03_ROUNDED_CLIP")]);
  } finally {
    await f.app.dispose();
  }
});

it("keeps mixed shadowed headings readable when the native raster format cannot draw their runs", async () => {
  const raster = new TextRasterCache({
    mask: vi.fn(),
    write: vi.fn(),
    delete: vi.fn(),
    dispose() {},
  });
  const draw = vi.spyOn(raster, acquireForCommit);
  const heading = (value: string) =>
    createElement(
      Text,
      {
        key: value,
        style: { ...headingStyle, textShadowColor: "black", textShadowRadius: 2 },
        numberOfLines: 1,
      },
      value,
      createElement(Text, { style: { color: "red" } }, " heading"),
    );
  const f = mount(createElement(View, {}, heading("Home"), heading("Library")), raster);
  try {
    await vi.waitFor(() =>
      expect(
        f
          .nodes()
          .filter((n) => n.type === "label")
          .map((n) => n.fields.text),
      ).toEqual(expect.arrayContaining(["Home heading", "Library heading"])),
    );
    expect(draw).toHaveBeenCalledTimes(4);
    expect(draw.mock.calls.every(([request]) => "runs" in request)).toBe(true);
    await vi.waitFor(() =>
      expect(warnings.all()).toEqual([expect.stringContaining("C04_TEXT_RASTER")]),
    );
    expect(raster.diagnostics().leased).toBe(0);
    await f.stillUsable();
  } finally {
    await f.app.dispose();
  }
});

it("preserves a pressable heading and its focus identity silently in production", async () => {
  vi.stubGlobal("__DEV__", false);
  const press = vi.fn();
  const refuse = vi.fn().mockRejectedValue(timeout());
  const f = mount(
    createElement(Text, { nativeID: "home-heading", style: headingStyle, onPress: press }, "Home"),
    { acquire: refuse, dispose() {} },
  );
  try {
    await vi.waitFor(() =>
      expect(f.nodes().some((n) => n.type === "label" && n.fields.text === "Home")).toBe(true),
    );
    await f.stillUsable();
    f.app.input.observeFocus("home-heading", true);
    f.app.remote({ key: "select", phase: "down" });
    f.app.remote({ key: "select", phase: "up" });
    expect(press).toHaveBeenCalledOnce();
    expect(refuse).toHaveBeenCalledTimes(2);
    expect(warnings.warn).not.toHaveBeenCalled();
  } finally {
    await f.app.dispose();
  }
});

it("does not restart an exhausted mixed heading when an unrelated sibling updates", async () => {
  const acquireInline = vi.fn().mockRejectedValue(timeout());
  let update!: (count: number) => void;
  function Screen() {
    const [count, setCount] = useState(0);
    update = setCount;
    return createElement(
      View,
      {},
      createElement(
        Text,
        { style: headingStyle },
        count < 2 ? "Home" : "New",
        createElement(Text, { style: { color: "red" } }, " heading"),
      ),
      createElement(Text, {}, String(count)),
    );
  }
  const f = mount(createElement(Screen), { acquire: vi.fn(), acquireInline, dispose() {} });
  try {
    await vi.waitFor(() =>
      expect(f.nodes().some((n) => n.fields.text === "Home heading")).toBe(true),
    );
    expect(acquireInline).toHaveBeenCalledTimes(2);
    update(1);
    await vi.waitFor(() => expect(f.nodes().some((n) => n.fields.text === "1")).toBe(true));
    await f.app.whenCommitted();
    expect(f.nodes().some((n) => n.fields.text === "Home heading")).toBe(true);
    expect(acquireInline).toHaveBeenCalledTimes(2);
    await vi.waitFor(() =>
      expect(warnings.all()).toEqual([expect.stringContaining("C04_TEXT_RASTER")]),
    );
    const lease = image();
    acquireInline.mockResolvedValue(lease);
    update(2);
    await vi.waitFor(() =>
      expect(f.nodes().some((n) => recordedBitmapUri(n) === lease.image.uri)).toBe(true),
    );
    expect(acquireInline).toHaveBeenCalledTimes(3);
    await f.stillUsable();
  } finally {
    await f.app.dispose();
  }
});

it("retries native display of a generated heading and shows readable text if both Poster decodes fail", async () => {
  const lease = image();
  const acquire = vi.fn().mockResolvedValue(lease);
  const f = mount(createElement(Text, { nativeID: "heading", style: headingStyle }, "Home"), {
    acquire,
    dispose() {},
  });
  const poster = () => f.nodes().find((n) => n.fields.id === "heading" && !!recordedBitmapUri(n));
  try {
    await f.app.whenCommitted();
    await vi.waitFor(() => expect(recordedBitmapUri(poster())).toBe(lease.image.uri));
    const first = poster()!;
    expect(recordedBitmapUri(first)).toBe(lease.image.uri);
    f.scene.emit(first, "loadStatus", "failed");
    await vi.waitFor(() => {
      expect(poster()).toBeDefined();
      expect(poster()!.id).not.toBe(first.id);
    });
    const second = poster()!;
    expect(recordedBitmapUri(second)).toBe(lease.image.uri);
    f.scene.emit(second, "loadStatus", "failed");
    await vi.waitFor(() =>
      expect(f.nodes().some((n) => n.type === "label" && n.fields.text === "Home")).toBe(true),
    );
    await vi.waitFor(() =>
      expect(warnings.all()).toEqual([expect.stringContaining("C04_TEXT_RASTER")]),
    );
    await f.stillUsable();
  } finally {
    await f.app.dispose();
  }
});

it.each([true, false])(
  "retries a stalled graphic and releases its lease (native loading event %s)",
  async (reportsLoading) => {
    vi.useFakeTimers();
    const lease = image(),
      acquirePixels = vi.fn().mockResolvedValue(lease);
    const f = mount(
      createElement(BitmapLayer, {
        identity: "tiles",
        width: 10,
        height: 10,
        pixels: () => new Uint8Array(400),
      }),
      { acquire: vi.fn(), acquirePixels, dispose() {} },
    );
    const poster = () => f.nodes().find((n) => recordedBitmapUri(n) === lease.image.uri);
    try {
      await vi.waitFor(() => expect(poster()).toBeDefined());
      const first = poster()!;
      if (reportsLoading) f.scene.emit(first, "loadStatus", "loading");
      await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
      await vi.waitFor(() => {
        expect(poster()).toBeDefined();
        expect(poster()!.id).not.toBe(first.id);
      });
      if (reportsLoading) f.scene.emit(poster()!, "loadStatus", "loading");
      await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
      await vi.waitFor(() => expect(poster()).toBeUndefined());
      expect(lease.release).toHaveBeenCalledTimes(1);
      expect(acquirePixels).toHaveBeenCalledTimes(1);
      expect(warnings.all()).toEqual([expect.stringContaining("C09_RASTER_PORT")]);
      await f.stillUsable();
    } finally {
      await f.app.dispose();
      vi.useRealTimers();
    }
  },
);

it("uncovers the same mounted controls after a mask never reports decoded dimensions on either load", async () => {
  vi.useFakeTimers();
  const lease = image(),
    acquirePixels = vi.fn().mockResolvedValue(lease),
    press = vi.fn();
  const f = mount(
    createElement(
      View,
      { style: { width: 220, height: 70, borderRadius: 10, overflow: "hidden" } },
      createElement(
        Pressable,
        { nativeID: "masked", hasTVPreferredFocus: true, onPress: press },
        createElement(Text, {}, "Inside"),
      ),
    ),
    { acquire: vi.fn(), acquirePixels, dispose() {} },
  );
  const mask = () => f.nodes().find((n) => n.type === "maskGroup");
  try {
    await vi.waitFor(() => expect(mask()?.fields.maskUri).toBe(lease.image.uri));
    const masked = f.nodes().find((n) => n.fields.id === "masked")!;
    expect(mask()?.children[0]?.fields.visible).toBe(false);
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
    const submissions = () =>
      f.scene.operations
        .filter((op) => op.node === mask()?.id && op.operation === "set" && op.field === "maskUri")
        .map((op) => op.value);
    await vi.waitFor(() =>
      expect(submissions().filter((uri) => uri === lease.image.uri)).toHaveLength(2),
    );
    expect(submissions()).toContain(null);
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
    await vi.waitFor(() => expect(mask()?.children[0]?.fields.visible).toBe(true));
    expect(mask()?.fields.maskUri).toBeFalsy();
    expect(f.nodes().find((n) => n.fields.id === "masked")).toBe(masked);
    expect(warnings.all()).toEqual([expect.stringContaining("C03_ROUNDED_CLIP")]);
    await f.app.whenCommitted();
    expect(f.nodes().some((node) => node.fields.id === "roku-error-reload")).toBe(false);
    f.app.input.observeFocus("masked", true);
    f.app.remote({ key: "select", phase: "down" });
    f.app.remote({ key: "select", phase: "up" });
    expect(press).toHaveBeenCalledOnce();
  } finally {
    await f.app.dispose();
    vi.useRealTimers();
  }
});

it("keeps a generated pressable heading when its second native display succeeds", async () => {
  vi.useFakeTimers();
  const lease = image(),
    press = vi.fn();
  const f = mount(
    createElement(Text, { style: headingStyle, onPress: press, nativeID: "heading" }, "Home"),
    { acquire: vi.fn().mockResolvedValue(lease), dispose() {} },
  );
  const poster = () => f.nodes().find((n) => n.fields.id === "heading" && !!recordedBitmapUri(n));
  try {
    await vi.waitFor(() => expect(recordedBitmapUri(poster())).toBe(lease.image.uri));
    const first = poster()!;
    f.scene.emit(first, "loadStatus", "failed");
    await vi.waitFor(() => {
      expect(poster()).toBeDefined();
      expect(poster()!.id).not.toBe(first.id);
    });
    f.scene.emit(poster()!, "loadStatus", "loading");
    f.scene.emit(poster()!, "loadStatus", "ready");
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs * 2);
    expect(recordedBitmapUri(poster())).toBe(lease.image.uri);
    expect(warnings.warn).not.toHaveBeenCalled();
    await f.app.whenCommitted();
    f.app.input.observeFocus("heading", true);
    f.app.remote({ key: "select", phase: "down" });
    f.app.remote({ key: "select", phase: "up" });
    expect(press).toHaveBeenCalledOnce();
    expect(f.nodes().some((n) => n.fields.id === "roku-error-reload")).toBe(false);
  } finally {
    await f.app.dispose();
    vi.useRealTimers();
  }
});

it("retries packaged corner masks and reveals their children only after all four fresh decoder acknowledgements", async () => {
  vi.useFakeTimers();
  const uris = ["pkg:/tl.png", "pkg:/tr.png", "pkg:/br.png", "pkg:/bl.png"] as const;
  const f = mount(
    createElement(
      View,
      { style: { width: 240, height: 100, borderRadius: 8, overflow: "hidden" } },
      createElement(Text, {}, "Content"),
    ),
    { acquire: vi.fn(), dispose() {} },
    { effects: true, cornerMasks: uris },
  );
  const masks = () => f.nodes().filter((n) => n.type === "maskGroup");
  const tell = (node: ReturnType<typeof masks>[number]) => {
    f.scene.emit(node, "maskBitmapWidth", 64);
    f.scene.emit(node, "maskBitmapHeight", 64);
  };
  try {
    await f.app.whenCommitted();
    expect(masks()).toHaveLength(4);
    const child = f.nodes().find((n) => n.fields.text === "Content")!;
    for (const node of masks().slice(0, 3)) tell(node);
    expect(child.parent!.fields.visible).toBe(false);
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
    await vi.waitFor(() =>
      expect(
        f.scene.operations.filter(
          (op) =>
            op.operation === "set" &&
            op.field === "maskUri" &&
            uris.includes(op.value as (typeof uris)[number]),
        ),
      ).toHaveLength(8),
    );
    tell(masks()[3]!);
    await f.app.whenCommitted();
    expect(child.parent!.fields.visible).toBe(false);
    for (const node of masks().slice(0, 3)) tell(node);
    await vi.waitFor(() => expect(child.parent!.fields.visible).toBe(true));
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
    expect(warnings.warn).not.toHaveBeenCalled();
    expect(
      masks()
        .map((node) => node.fields.maskUri)
        .sort(),
    ).toEqual([...uris].sort());
    await f.stillUsable();
  } finally {
    await f.app.dispose();
    vi.useRealTimers();
  }
});

it("gives a replacement mixed heading its own display deadline after the first bitmap was ready", async () => {
  vi.useFakeTimers();
  let changeTitle!: (value: string) => void;
  const Heading = () => {
    const [title, setTitle] = useState("First");
    changeTitle = setTitle;
    return createElement(
      Text,
      { style: headingStyle, nativeID: "heading" },
      createElement(Text, {}, title),
      " heading",
    );
  };
  const acquireInline = vi.fn(async (request: { runs: readonly { text: string }[] }) => ({
    image: {
      uri: "fixture:/" + request.runs.map((run) => run.text).join("") + ".png",
      width: 100,
      height: 32,
      inset: 0,
    },
    release: vi.fn(),
  }));
  const f = mount(createElement(Heading), { acquire: vi.fn(), acquireInline, dispose() {} });
  const poster = () => f.nodes().find((n) => n.fields.id === "heading" && !!recordedBitmapUri(n));
  try {
    await vi.waitFor(() => expect(recordedBitmapUri(poster())).toBe("fixture:/First heading.png"));
    f.scene.emit(poster()!, "loadStatus", "ready");
    changeTitle("Second");
    await vi.waitFor(() => expect(recordedBitmapUri(poster())).toBe("fixture:/Second heading.png"));
    const id = poster()!.id;
    await f.app.whenCommitted();
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs + 10);
    await vi.waitFor(() => {
      expect(poster()).toBeDefined();
      expect(poster()!.id).not.toBe(id);
    });
    await f.app.whenCommitted();
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs + 10);
    await vi.waitFor(() =>
      expect(f.nodes().some((n) => n.fields.text === "Second heading")).toBe(true),
    );
    await vi.waitFor(() =>
      expect(warnings.all()).toEqual([expect.stringContaining("C04_TEXT_RASTER")]),
    );
    await f.stillUsable();
  } finally {
    await f.app.dispose();
    vi.useRealTimers();
  }
});

it.each([true, false])(
  "keeps revealed children usable through a resized mask (new width observed %s)",
  async (ready) => {
    vi.useFakeTimers();
    let resize!: (width: number) => void;
    const press = vi.fn();
    function Card() {
      const [width, setWidth] = useState(220);
      resize = setWidth;
      return createElement(
        View,
        { style: { width, height: 70, borderRadius: 10, overflow: "hidden" } },
        createElement(
          Pressable,
          { nativeID: "masked", onPress: press },
          createElement(Text, {}, "Continue"),
        ),
      );
    }
    const acquirePixels = vi.fn(async (request: { width: number }) => ({
      image: { uri: "fixture:/mask-" + request.width, width: request.width, height: 70, inset: 0 },
      release: vi.fn(),
    }));
    const f = mount(createElement(Card), { acquire: vi.fn(), acquirePixels, dispose() {} });
    const mask = () => f.nodes().find((n) => n.type === "maskGroup")!;
    const visibleNode = () => f.nodes().find((n) => n.fields.id === "masked");
    try {
      await vi.waitFor(() => expect(mask()?.fields.maskUri).toBe("fixture:/mask-220"));
      f.scene.emit(mask(), "maskBitmapWidth", 220);
      f.scene.emit(mask(), "maskBitmapHeight", 70);
      await vi.waitFor(() => expect(mask().children[0].fields.visible).toBe(true));
      const owner = visibleNode();
      resize(300);
      await vi.waitFor(() => expect(mask().fields.maskUri).toBe("fixture:/mask-300"));
      expect(mask().children[0].fields.visible).toBe(true);
      await f.app.whenCommitted();
      const submissions = () =>
        f.scene.operations.filter(
          (op) =>
            op.node === mask().id && op.field === "maskUri" && op.value === "fixture:/mask-300",
        );
      if (ready) {
        f.scene.emit(mask(), "maskBitmapWidth", 300);
        await f.app.whenCommitted();
        await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs * 2 + 10);
        expect(submissions()).toHaveLength(1);
        expect(mask().fields.maskUri).toBe("fixture:/mask-300");
        expect(warnings.all()).toEqual([]);
      } else {
        // A late positive observation from the retired 220px bitmap
        // cannot acknowledge the replacement that the decoder never displayed.
        f.scene.emit(mask(), "maskBitmapWidth", 220);
        await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs + 10);
        await vi.waitFor(() => expect(submissions()).toHaveLength(2));
        expect(mask().children[0].fields.visible).toBe(true);
        await f.app.whenCommitted();
        await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs + 10);
        await vi.waitFor(() => expect(mask().fields.maskUri).toBeFalsy());
        expect(warnings.all()).toEqual([expect.stringContaining("C03_ROUNDED_CLIP")]);
      }
      expect(visibleNode()).toBe(owner);
      f.app.input.observeFocus("masked", true);
      f.app.remote({ key: "select", phase: "down" });
      f.app.remote({ key: "select", phase: "up" });
      expect(press).toHaveBeenCalledOnce();
      expect(f.nodes().find((n) => n.fields.id === "roku-error-reload")).toBeUndefined();
    } finally {
      await f.app.dispose();
      vi.useRealTimers();
    }
  },
);
