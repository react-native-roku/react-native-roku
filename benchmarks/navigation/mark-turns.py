"""Record shelf focus-turn boundaries without timing individual sibling renders."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("renderer", choices=("react", "solid"))
parser.add_argument("--font", action="store_true", help="separately time native width and height calls")
parser.add_argument("--retained", action="store_true", help="time retained layout validation")
parser.add_argument("--fiber", action="store_true", help="separately time React render internals")
args = parser.parse_args()
if (args.font or args.retained or args.fiber) and args.renderer != "react":
    parser.error("The detailed probes apply to the React shelf")
member = "source/compiled/index.js"
with ZipFile(args.source) as source:
    js = source.read(member).decode()


def replace(anchor, code):
    global js
    if js.count(anchor) != 1:
        raise ValueError(f"Expected one compiled anchor: {anchor!r}")
    js = js.replace(anchor, code, 1)


def before(anchor, code):
    replace(anchor, code + "\n" + anchor)


def after(anchor, code):
    replace(anchor, anchor + "\n" + code)


def stamp(key):
    return f"if (rnrTurn) rnrTurn.{key} = performance.now();"


before("callback(value);\n          }", """if (typeof value === "string" && /^shelf-\\d+$/.test(value)) {
              rnrTurn = {id: value, delivery: performance.now(), detach: 0, attach: 0};
              globalThis.roku?.perfetto?.instantEvent("rnr.shelf.delivery", {id: value});
            }""")
after("callback(value);\n          }", stamp("deliveryReturn"))
before("const txFlowIdToEnd = txFlowId;", """if (rnrTurn) {
        rnrTurn.submit = performance.now();
        const times = rnrTurnKeys.map(key => rnrTurn[key] == null ? "" :
          Math.round((rnrTurn[key] - rnrTurn.delivery) * 1000)).join(",");
        globalThis.roku?.perfetto?.instantEvent("rnr.shelf.turn", {
          id: rnrTurn.id, times, detach: rnrTurn.detach, attach: rnrTurn.attach,
          font: rnrTurn.font?.map((value, i) => i % 2 ? Math.round(value * 1000) : value).join(",") ?? ""
        });
        rnrTurn = undefined;
      }""")
before("setActive(index);", stamp("appSchedule"))
after("setActive(index);", stamp("appScheduled"))

if args.renderer == "react":
    after("value: function observeFocus(id, focused2) {",
          "if (rnrTurn && focused2 && rnrTurn.id === id) rnrTurn.observe = performance.now();")
    before("target.focus(true);", stamp("callback"))
    after("target.focus(true);", stamp("callbackEnd"))
    after("function renderRootSync(root, lanes, shouldYieldForPrerendering) {", stamp("render"))
    after("prepareForCommit: () => {", stamp("mutation"))
    before("const generation2 = ++state.generation;", stamp("renderer"))
    before("const prepared = options.prepareFields?.(tree, reactCommit, settledChanges) ?? /* @__PURE__ */ new Map();",
           stamp("prepare"))
    after("const prepared = options.prepareFields?.(tree, reactCommit, settledChanges) ?? /* @__PURE__ */ new Map();",
          stamp("prepared"))
    after("const apply = (fields) => {", stamp("fields"))
    before("options.afterCommit?.(tree);", stamp("publish"))
    after("options.afterCommit?.(tree);", stamp("published"))
    before("commitLayoutEffectOnFiber(root, finishedWork.alternate, finishedWork);", stamp("effects"))
    after("commitLayoutEffectOnFiber(root, finishedWork.alternate, finishedWork);", stamp("effectsEnd"))
    after("var refCleanup = ref(create);", "if (rnrTurn) rnrTurn.attach++;")
    before('"function" === typeof refCleanup ? refCleanup() : ref(null);',
           "if (rnrTurn) rnrTurn.detach++;")
    if "function attachPressableRef" in js:
        after("const cleanup = ref(handle);", "if (rnrTurn) rnrTurn.attach++;")
        replace('return typeof cleanup === "function" ? cleanup : () => {\n        ref(null);\n      };',
                '''return () => {
        if (rnrTurn) rnrTurn.detach++;
        if (typeof cleanup === "function") cleanup();
        else ref(null);
      };''')

if args.fiber:
    font_payload = 'font: rnrTurn.font?.map((value, i) => i % 2 ? Math.round(value * 1000) : value).join(",") ?? ""'
    replace(font_payload, font_payload + ''',
          fiber: rnrTurn.fiber?.map((value, i) => i % 2 ? Math.round(value * 1000) : value).join(",") ?? ""''')

    def span(anchor, index):
        before(anchor, "const rnrStarted = rnrTurn?.fiber && performance.now();")
        after(anchor, f"""if (rnrStarted !== undefined) {{
          rnrTurn.fiber[{index}]++;
          rnrTurn.fiber[{index + 1}] += performance.now() - rnrStarted;
        }}""")

    after("function renderRootSync(root, lanes, shouldYieldForPrerendering) {",
          "if (rnrTurn) rnrTurn.fiber = [0, 0, 0, 0, 0, 0];")
    span("nextRenderLanes = Component(props, secondArg);", 0)
    span("children2 = Component(props, secondArg);", 0)
    span("workInProgress2.child = null === current3 ? mountChildFibers(workInProgress2, null, nextChildren, renderLanes2) : reconcileChildFibers(workInProgress2, current3.child, nextChildren, renderLanes2);", 2)
    span("var next = completeWork(completedWork.alternate, completedWork, entangledRenderLanes);", 4)

if args.retained:
    before("const settled = retainedLayout();", stamp("reuseStart"))
    after("const settled = retainedLayout();", stamp("reuseEnd"))

if args.font:
    for index, expr in enumerate(("api.getOneLineWidth(ref, text, 2147483647)", "api.getOneLineHeight(ref)")):
        replace(expr, f"rnrFont({index * 2}, () => {expr})")
    js = """function rnrFont(index, measure) {
      if (!rnrTurn) return measure();
      const font = rnrTurn.font ??= [0, 0, 0, 0];
      const start = performance.now();
      const measured = measure();
      font[index]++;
      font[index + 1] += performance.now() - start;
      return measured;
    }\n""" + js

time_keys = (
    "observe", "callback", "appSchedule", "appScheduled", "callbackEnd", "render",
    "mutation", "renderer", "prepare", "prepared", "fields", "publish", "published",
    "effects", "effectsEnd", "deliveryReturn", "submit",
) + (("reuseStart", "reuseEnd") if args.retained else ())
js = f"let rnrTurn; const rnrTurnKeys = {json.dumps(time_keys)};\n" + js
with ZipFile(args.source) as source, ZipFile(args.output, "x") as marked:
    for info in source.infolist():
        marked.writestr(info, js.encode() if info.filename == member else source.read(info))
with ZipFile(args.source) as source, ZipFile(args.output) as marked:
    assert source.namelist() == marked.namelist()
    assert [name for name in source.namelist() if source.read(name) != marked.read(name)] == [member]
with args.output.with_suffix(".zip.json").open("x") as receipt:
    json.dump({
        "exactZipSha256": sha256(args.source.read_bytes()).hexdigest(),
        "markedZipSha256": sha256(args.output.read_bytes()).hexdigest(),
        "changed": [member],
        "timeKeys": time_keys,
        "fontProbe": args.font,
        **({"fiberProbe": True} if args.fiber else {}),
    }, receipt, indent=2)
