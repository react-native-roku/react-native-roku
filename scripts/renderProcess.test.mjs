import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createRenderLauncher } from "./renderProcess.mjs";

function fixture(t, body) {
  const root = mkdtempSync(join(tmpdir(), "rnr-render-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const harness = join(root, "harness.mjs");
  writeFileSync(harness, body);
  return (launch) => {
    const result = launch(root, { harness, application: harness }, 5_000);
    assert.equal(result.status, 0, String(result.error ?? result.stderr));
    return JSON.parse(result.stdout);
  };
}

const permissionProbe = `
  const limits = Object.fromEntries(
    ["fs.read", "fs.write", "child", "addons", "worker"].map(
      name => [name, process.permission.has(name, import.meta.filename)]
    )
  );
`;
const expectedLimits = {
  "fs.read": true,
  "fs.write": false,
  child: false,
  addons: false,
  worker: false,
};

test("the default host render keeps the Node permission boundary", (t) => {
  const run = fixture(t, permissionProbe + "console.log(JSON.stringify(limits));");
  assert.deepEqual(run(createRenderLauncher()), expectedLimits);
});

test("offline rendering fails closed without macOS sandbox-exec or denies live loopback TCP", async (t) => {
  if (process.platform !== "darwin") {
    assert.throws(() => createRenderLauncher(true), /requires macOS sandbox-exec/);
    return;
  }
  let offline;
  try {
    offline = createRenderLauncher(true);
  } catch (error) {
    // macOS forbids applying a second sandbox in a scan whose parent is already sandboxed.
    assert.match(
      String(error),
      /Cannot enable --offline-render: .*sandbox_apply: Operation not permitted/s,
    );
    t.diagnostic("macOS refused nested sandboxing before the render launched");
    return;
  }
  const server = createServer((socket) => socket.destroy());
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const run = fixture(
    t,
    permissionProbe +
      `
    import { connect } from "node:net";
    const address = { host: "127.0.0.1", port: ${server.address().port} };
    const connection = await new Promise(resolve => {
      const socket = connect(address);
      socket.once("connect", () => { socket.destroy(); resolve("connected"); });
      socket.once("error", error => resolve(error.code));
    });
    console.log(JSON.stringify({ limits, connection }));
  `,
  );
  assert.deepEqual(run(createRenderLauncher()), {
    limits: expectedLimits,
    connection: "connected",
  });
  assert.deepEqual(run(offline), { limits: expectedLimits, connection: "EPERM" });
  t.diagnostic(
    "Loopback control connected. The offline render returned EPERM and kept all Node permissions.",
  );
});
