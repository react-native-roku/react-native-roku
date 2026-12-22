import { createElement } from "react";
import { expect, it, vi } from "vitest";
import UnmaskedReveal from "../../examples/tv-reference/unmasked-reveal/Entry";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { mountApplication } from "./mountApplication";

class RevealPort extends RecordingSceneGraph {
  readonly revealBatches: string[][] = [];

  override batch(work: () => void) {
    const start = this.operations.length;
    super.batch(work);
    const revealed = this.operations.slice(start).flatMap(({ field, value, node }) => {
      const id = this.nodes.get(node)?.fields.id;
      return field === "opacity" &&
        value === 1 &&
        typeof id === "string" &&
        id.startsWith("burst:poster:")
        ? [id]
        : [];
    });
    if (revealed.length) this.revealBatches.push(revealed);
  }
}

it("waits for eight native poster decodes and reveals them in one unmasked batch", async () => {
  const scene = new RevealPort();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const app = mountApplication(
    {
      scene,
      viewport: { width: 1920, height: 1080 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 30, width: (value) => value.length * 8 }),
      },
    },
    { webRuntime: "host", createContent: () => ({ element: createElement(UnmaskedReveal) }) },
  );
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  try {
    const ids = Array.from({ length: 8 }, (_, i) => `burst:poster:${i + 1}`);
    await app.whenCommitted();
    expect(ids.every((id) => node(id) === undefined)).toBe(true);
    scene.emit(node("burst:start")!, "focusedChild", "burst:start");
    expect(app.inputSnapshot().focusedID).toBe("burst:start");
    app.select();
    await app.whenCommitted();
    expect(ids.map((id) => node(id)?.fields.opacity)).toEqual(Array(8).fill(0));
    expect([...scene.nodes.values()].some(({ type }) => type === "maskGroup")).toBe(false);
    const posters = ids.map((id) => node(id)!.children.find(({ type }) => type === "poster")!);
    expect(new Set(posters.map(({ fields }) => fields.uri)).size).toBe(8);
    const decode = (index: number) => {
      const poster = posters[index];
      scene.emit(poster, "bitmapWidth", 335);
      scene.emit(poster, "bitmapHeight", 224);
      scene.emit(poster, "loadStatus", "ready");
    };
    for (let i = 0; i < 7; i++) decode(i);
    await app.whenCommitted();
    expect(scene.revealBatches).toEqual([]);
    expect(node("burst:ready")).toBeUndefined();

    decode(7);
    expect(log).toHaveBeenCalledExactlyOnceWith("RNR_TV_UNMASKED_REVEAL 8");
    // The preferred focus request can follow the reveal as a separate native batch.
    await vi.waitFor(() => {
      expect(scene.revealBatches).toEqual([ids]);
      expect(
        scene.operations.some(
          ({ node: ref, field, value }) =>
            ref === node("burst:ready")?.id && field === "gainFocus" && value === true,
        ),
      ).toBe(true);
    });
  } finally {
    await app.dispose();
    log.mockRestore();
  }
});
