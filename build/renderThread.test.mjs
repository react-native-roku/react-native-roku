import assert from "node:assert/strict";
import test from "node:test";
import { generatedChannel } from "./testing/generatedChannel.mjs";
import { renderThreadViolations } from "./testing/renderThread.mjs";

test("the generated runtime reserves blocking and Main/Task-only calls for Main and Task", (t) => {
  const files = generatedChannel(t, { focusEngine: true });
  assert.deepEqual(renderThreadViolations(files), []);
});

test("rejects forbidden operations inserted in generated SceneGraph init", (t) => {
  const files = generatedChannel(t);
  const path = "components/ConsumerScene.brs";
  files.set(
    path,
    files.get(path).replace(
      "sub init()",
      `sub init()
    fs = cReAtEoBjEcT("roFileSystem")
    request = CreateObject("roUrlTransfer")
    socket = CreateObject("roStreamSocket")
    port = CreateObject("roMessagePort")
    message = wait(0, port)
    m.port = port
    direct = m.port.WaitMessage(0)
    m.port.GetMessage()
    registry = CreateObject("roRegistrySection", "test")
    alias = registry
    alias.Write("k", "v")
    CreateObject("roRegistrySection", "test").Flush()
    unrelated = {}
    unrelated.Delete("k")
    ' CreateObject("roFileSystem") is mentioned in this comment.
    print "CreateObject(""roFileSystem"") is inside a string."
`,
    ),
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, line, use }) => {
      assert.equal(component, "consumerscene");
      assert.equal(path, "components/ConsumerScene.brs");
      assert.ok(line > 1);
      return use;
    }),
    [
      'CreateObject("rofilesystem")',
      'CreateObject("rourltransfer")',
      'CreateObject("rostreamsocket")',
      "wait()",
      "message port waitmessage()",
      "registry write()",
      "registry flush()",
    ],
  );
});

test("an inherited Task entry can own a helper until a render callback reaches it", () => {
  const path = "components/Worker.brs";
  const files = new Map([
    [
      "components/Worker.xml",
      `<component name="Worker" extends="Task">
         <script type="text/brightscript" uri="Worker.brs" />
       </component>`,
    ],
    [
      "components/MoreWork.xml",
      `<component name="MoreWork" extends="Worker">
         <interface><field id="changed" type="boolean" onChange="onChange" /></interface>
         <script type="text/brightscript"><![CDATA[
           sub onChange()
           end sub
         ]]></script>
       </component>`,
    ],
    [
      path,
      `sub init()
           m.top.functionName = "startWork"
         end sub
         sub startWork()
           doWork()
         end sub
         sub doWork()
           fs = CreateObject("roFileSystem")
         end sub`,
    ],
  ]);
  assert.deepEqual(renderThreadViolations(files), []);
  const child = files.get("components/MoreWork.xml");
  files.set(
    "components/MoreWork.xml",
    child.replace("sub onChange()", "sub onChange()\n doWork()"),
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [["morework", path, 'CreateObject("rofilesystem")']],
  );
  const script = files.get(path);
  files.set(path, script.replace("sub init()", "sub init()\n doWork()"));
  assert.deepEqual(
    renderThreadViolations(files).map(({ component }) => component),
    ["worker", "morework"],
  );
});

test("allows method-form message waits only in a Task entry", () => {
  const path = "components/Worker.brs";
  const files = new Map([
    [
      "components/Worker.xml",
      `<component name="Worker" extends="Task">
         <script type="text/brightscript" uri="Worker.brs" />
       </component>`,
    ],
    [
      path,
      `sub init()
           m.top.functionName = "startWork"
           unrelated = {}
           waitForMessage(unrelated)
         end sub
         sub startWork()
           waitForMessage(CreateObject("roMessagePort"))
         end sub
         sub waitForMessage(port as object)
           message = port.WaitMessage(0)
         end sub`,
    ],
  ]);
  assert.deepEqual(renderThreadViolations(files), []);
  files.set(path, files.get(path).replace('m.top.functionName = "startWork"', "startWork()"));
  assert.deepEqual(
    renderThreadViolations(files).map(({ use }) => use),
    ["message port waitmessage()"],
  );
});

test("follows forbidden object methods through local arguments and returns in the generated scene", (t) => {
  const files = generatedChannel(t);
  const path = "components/ConsumerScene.brs";
  const scene = files.get(path).replace(
    "sub init()",
    `sub init()
    section = auditSection()
    auditWrite(section)
    auditPort(CreateObject("roMessagePort")).WaitMessage(0)`,
  );
  files.set(
    path,
    scene +
      `
function auditSection() as object
    return CreateObject("roRegistrySection", "test")
end function
sub auditWrite(target as object)
    target.Write("k", "v")
end sub
function auditPort(port as object) as object
    return port
end function
`,
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [
      ["consumerscene", path, "message port waitmessage()"],
      ["consumerscene", path, "registry write()"],
    ],
  );
});

test("field observers and interface functions can execute on render", () => {
  const files = new Map([
    [
      "components/Worker.xml",
      `<component name="Worker" extends="Task">
         <interface><function name="performWork" /></interface>
         <script type="text/brightscript" uri="Worker.brs" />
       </component>`,
    ],
    [
      "components/Worker.brs",
      `sub init()
           m.top.functionName = "startWork"
           m.top.observeFieldScopedEx("state", "onState")
         end sub
         sub startWork()
           onState()
           performWork()
         end sub
         sub onState()
           fs = CreateObject("roFileSystem")
         end sub
         sub performWork()
           port = CreateObject("roMessagePort")
           message = wait(0, port)
         end sub`,
    ],
  ]);
  assert.deepEqual(
    renderThreadViolations(files).map(({ use }) => use),
    ['CreateObject("rofilesystem")', "wait()"],
  );
});

test("rejects a direct call cycle reachable from generated Scene init", (t) => {
  const files = generatedChannel(t);
  const path = "components/ConsumerScene.brs";
  const scene = files.get(path).replace("sub init()", "sub init()\n    auditRecurseA()");
  files.set(
    path,
    scene +
      "\nsub auditRecurseA()\n    auditRecurseB()\nend sub\n" +
      "sub auditRecurseB()\n    auditRecurseA()\nend sub\n",
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [["consumerscene", path, "recursive render call auditrecursea()"]],
  );
});

test("follows literal bracket aliases of registry sections and message ports in generated SceneGraph code", (t) => {
  const files = generatedChannel(t);
  const path = "components/ConsumerScene.brs";
  files.set(
    path,
    files.get(path).replace(
      "sub init()",
      `sub init()
    m["registry"] = CreateObject("roRegistrySection", "test")
    m.registry.Write("key", "value")
    m.ports = []
    m.ports[0] = CreateObject("roMessagePort")
    m["ports"][0].WaitMessage(0)
    unrelated = {}
    unrelated["registry"].Delete("key")`,
    ),
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [
      ["consumerscene", path, "registry write()"],
      ["consumerscene", path, "message port waitmessage()"],
    ],
  );
});

test("rejects render calls on Main or Task-only receivers assigned by a generated Task", (t) => {
  const files = generatedChannel(t);
  const path = "components/RNRFileTask.brs";
  const task = files.get(path);
  const taskEntry = /m\.top\.functionName = "([^"]+)"/.exec(task)[1];
  const wired = task.replace(
    `sub ${taskEntry}()`,
    `sub ${taskEntry}()\nm.auditFileSystem = CreateObject("roFileSystem")`,
  );
  assert.notEqual(wired, task);
  files.set(path, wired);
  assert.deepEqual(renderThreadViolations(files), []);
  files.set(
    path,
    wired.replace(
      "sub init()",
      `sub init()
    fs = m.auditFileSystem
    fs.Exists("cachefs:/fixture")
    device = CreateObject("roDeviceInfo")
    device.GetModel()`,
    ),
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [["rnrfiletask", path, "Main/Task-only receiver exists()"]],
  );
});

test("tracks forbidden registry and port aliases inside generated collection literals", (t) => {
  const files = generatedChannel(t);
  const path = "components/ConsumerScene.brs";
  files.set(
    path,
    files.get(path).replace(
      "sub init()",
      `sub init()
    m.resources = {
        "runtime.registry": CreateObject("roRegistrySection", "audit")
        ports: [invalid, CreateObject("roMessagePort")]
    }
    m.resources["runtime.registry"].Flush()
    m.resources.ports[1].WaitMessage(0)
    unrelated = { "runtime.registry": {} }
    unrelated["runtime.registry"].Delete("key")`,
    ),
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [
      ["consumerscene", path, "registry flush()"],
      ["consumerscene", path, "message port waitmessage()"],
    ],
  );
});

test("classifies constant string constructors and keys in generated native code", (t) => {
  const files = generatedChannel(t);
  const path = "components/RNRFileTask.brs";
  const task = files.get(path);
  const taskEntry = /m\.top\.functionName = "([^"]+)"/.exec(task)[1];
  const wired = task.replace(
    `sub ${taskEntry}()`,
    `sub ${taskEntry}()
    m.auditFiles = CreateObject(("ro" + "File") + "System")
    m.auditResources = { "runtime.registry": CreateObject("ro" + "RegistrySection", "audit") }`,
  );
  files.set(path, wired);
  assert.deepEqual(renderThreadViolations(files), []);
  files.set(
    path,
    wired.replace(
      "sub init()",
      `sub init()
    device = CreateObject("ro" + "DeviceInfo")
    device.GetModel()
    m.auditFiles.Exists("cachefs:/fixture")
    m.auditResources["runtime." + "registry"].Flush()`,
    ),
  );
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [
      ["rnrfiletask", path, "Main/Task-only receiver exists()"],
      ["rnrfiletask", path, "registry flush()"],
    ],
  );
});

test("finds a render observer when its callback name is passed through a native helper", (t) => {
  const files = generatedChannel(t);
  const path = "components/RNRFileTask.brs";
  const task = files.get(path);
  const taskEntry = /m\.top\.functionName = "([^"]+)"/.exec(task)[1];
  const runnable =
    task.replace(
      `sub ${taskEntry}()`,
      `sub ${taskEntry}()
    auditOnRequest()`,
    ) +
    `
sub auditObserve(callback as string)
    m.top.observeFieldScoped("request", callback)
end sub

sub auditOnRequest()
    fs = CreateObject("roFileSystem")
end sub
`;
  files.set(path, runnable);
  assert.deepEqual(renderThreadViolations(files), []);
  files.set(path, runnable.replace("sub init()", 'sub init()\n    auditObserve("auditOnRequest")'));
  assert.deepEqual(
    renderThreadViolations(files).map(({ component, path, use }) => [component, path, use]),
    [["rnrfiletask", path, 'CreateObject("rofilesystem")']],
  );
});
