import { developmentWarnings } from "../host/degrade.fixture";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createSecureTextSockets } from "./SdkSecureTextSocket";

const endpoint = "wss://player.test/transport";
const protocol = "player.v1";
const task = "RNRSecureTextSocketTask";

function bridge(signal?: AbortSignal) {
  const scene = new RecordingSceneGraph();
  const owner = createSecureTextSockets(scene, task);
  const onMessage = vi.fn(),
    onClose = vi.fn();
  const pending = owner.connect({ url: endpoint, protocol, onMessage, onClose, signal });
  const node = scene.root.children[0];
  const emit = (event: object) => scene.emit(node, "event", JSON.stringify(event));
  return { scene, owner, pending, emit, node, onMessage, onClose };
}

describe("native secure text socket", () => {
  it("exposes only a verified connection, fences sends and retires the native task", async () => {
    const { scene, node, pending, emit, onMessage, onClose } = bridge();
    expect(node.type).toBe(task);
    expect(JSON.parse(String(node.fields.command))).toEqual({
      type: "open",
      url: endpoint,
      protocol,
    });
    emit({ type: "text", text: "early" });
    expect(onMessage).not.toHaveBeenCalled();
    emit({ type: "open", url: endpoint, protocol });
    const socket = await pending;
    const sending = socket.send("synthetic");
    expect(JSON.parse(String(node.fields.command))).toEqual({ type: "send", text: "synthetic" });
    await expect(socket.send("overlap")).rejects.toThrow("previous frame");
    emit({ type: "sent" });
    await sending;
    expect(node.fields.command).toBe("");
    emit({ type: "text", text: "reply" });
    expect(onMessage).toHaveBeenCalledExactlyOnceWith("reply");
    const closing = socket.close();
    await expect(socket.send("late")).rejects.toThrow("closed");
    emit({ type: "text", text: "late reply" });
    emit({ type: "closed" });
    await closing;
    expect(scene.root.children).toHaveLength(0);
    expect(scene.listenerCount).toBe(0);
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    { url: "wss://redirect.test/transport", protocol },
    { url: endpoint, protocol: "unexpected.v1" },
  ])("closes a mismatched handshake %j without dispatching data", async (opened) => {
    const { scene, node, pending, emit, onMessage } = bridge();
    emit({ type: "open", ...opened });
    await expect(pending).rejects.toThrow("did not match");
    expect(JSON.parse(String(node.fields.command))).toEqual({ type: "close" });
    emit({ type: "text", text: "ignore" });
    emit({ type: "closed" });
    expect(onMessage).not.toHaveBeenCalled();
    expect(scene.root.children).toHaveLength(0);
  });

  it("rejects invalid endpoint forms and multiple subprotocols before creating native tasks", async () => {
    const scene = new RecordingSceneGraph();
    const { connect } = createSecureTextSockets(scene, task);
    const callbacks = { onMessage() {}, onClose() {} };
    for (const url of [
      "ws://player.test/",
      "wss://user@player.test/",
      endpoint + "?id=x",
      endpoint + "#x",
    ]) {
      await expect(connect({ ...callbacks, url, protocol })).rejects.toThrow(
        "absolute WSS endpoint",
      );
    }
    await expect(connect({ ...callbacks, url: endpoint, protocol: "one, two" })).rejects.toThrow(
      "subprotocol",
    );
    expect(scene.operations).toEqual([]);
  });

  it("cancels pending connection and send work, then releases listeners", async () => {
    const controller = new AbortController();
    const first = bridge(controller.signal);
    controller.abort(Error("route changed"));
    await expect(first.pending).rejects.toThrow("route changed");
    first.emit({ type: "closed" });
    expect(first.scene.listenerCount).toBe(0);

    const { pending, emit, owner, scene } = bridge();
    emit({ type: "open", url: endpoint, protocol });
    const socket = await pending;
    await expect(socket.send("é".repeat(131073))).rejects.toThrow("send limit");
    const sending = socket.send("queued");
    const disposal = owner.dispose();
    await expect(sending).rejects.toThrow("closed");
    emit({ type: "sent" });
    emit({ type: "closed" });
    await disposal;
    expect(scene.listenerCount).toBe(0);
  });
});

const warnings = developmentWarnings();

it("retires native work and the close observer after a cleanup step throws", async () => {
  const { scene, node, pending, emit, onClose } = bridge();
  emit({ type: "open", url: endpoint, protocol });
  const socket = await pending;
  const set = scene.set.bind(scene);
  vi.spyOn(scene, "set").mockImplementation((ref, field, value) => {
    if (field === "command" && value === "") throw Error("native field write failed");
    return set(ref, field, value);
  });
  onClose.mockImplementation(async () => {
    throw Error("close observer rejected");
  });
  const closing = socket.close();
  expect(() => emit({ type: "closed" })).not.toThrow();
  await closing;
  expect(onClose).toHaveBeenCalledOnce();
  expect(node.fields.control).toBe("STOP");
  expect(scene.root.children).toHaveLength(0);
  expect(scene.listenerCount).toBe(0);
  expect(warnings.count("C22_SECURE_SOCKET")).toBe(2);
});

it("closes when a message observer rejects without leaking that rejection", async () => {
  const { scene, node, pending, emit, onMessage, onClose } = bridge();
  emit({ type: "open", url: endpoint, protocol });
  await pending;
  onMessage.mockImplementation(async () => {
    throw Error("message handler rejected");
  });
  emit({ type: "text", text: "sample" });
  await Promise.resolve();
  expect(JSON.parse(String(node.fields.command))).toEqual({ type: "close" });
  emit({ type: "closed" });
  expect(scene.root.children).toHaveLength(0);
  expect(onClose).toHaveBeenCalledOnce();
});

it("preserves an explicit null abort reason before admission and during the native handshake", async () => {
  const preAborted = new AbortController();
  preAborted.abort(null);
  const unavailable = bridge(preAborted.signal);
  await expect(unavailable.pending).rejects.toBeNull();
  expect(unavailable.scene.operations).toEqual([]);

  const running = new AbortController();
  const connection = bridge(running.signal);
  expect(connection.node.fields.control).toBe("RUN");
  const rejected = expect(connection.pending).rejects.toBeNull();
  running.abort(null);
  connection.emit({ type: "closed" });
  await rejected;
  expect(connection.scene.root.children).toHaveLength(0);
  expect(connection.scene.listenerCount).toBe(0);
});
