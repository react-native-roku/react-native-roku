"""Mark renderer and remote delivery boundaries in the frozen React holdout ZIP."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("marked", type=Path)
parser.add_argument("--input-detail", action="store_true")
args = parser.parse_args()
member = "source/compiled/index.js"
with ZipFile(args.source) as archive:
    js = archive.read(member).decode()


def append(anchor, mark):
    global js
    if js.count(anchor) != 1:
        raise ValueError(f"Expected one compiled anchor {anchor!r}")
    js = js.replace(anchor, anchor + "\n" + mark, 1)


append("onKeyEvent(event2) {", 'rnrHoldout("key.delivery", {key: event2.key, press: event2.press});')
append("const handled = application?.remote(intent) ?? false;",
       'rnrHoldout("key.return", {key: intent.key, inputPhase: intent.phase});')
append("const id = options.input?.navigationFocusID;", 'rnrHoldout("focus.search");')
append("requestFocus(id, view, isCurrent, origin) {", 'rnrHoldout("focus.request", {id, origin});')
append("function renderRootSync(root, lanes, shouldYieldForPrerendering) {", 'rnrHoldout("react.render");')
append("const generation2 = ++state.generation;", 'rnrHoldout("renderer.enter", {generation: generation2, reactCommit});')
append("options.afterCommit?.(tree);", 'rnrHoldout("renderer.publish", {generation: generation2});')
if args.input_detail:
    for anchor, label in (
        ("value: function dispatch(event2) {", "input.dispatch"),
        ("value: function dispatchDirection(event2) {", "input.direction"),
        ("value: function notifyObservers(event2, revision) {", "input.observers"),
        ("}, runSync(work) {", "react.sync.enter"),
        ("exports2.flushSyncFromReconciler = function(fn) {", "react.sync.batch"),
        ("this.batch(() => {\n        handled = this.notifyObservers(event2, revision);\n        if (!this.currentGesture(revision)) {\n          handled = true;\n          return;\n        }\n        const key = event2.key;", "input.afterObservers"),
    ):
        append(anchor, f'rnrHoldout("{label}");')
js = """function rnrHoldout(phase, fields = {}) {
  globalThis.roku?.perfetto?.instantEvent("rnr.holdout.start", {phase, ...fields});
}\n""" + js
with ZipFile(args.source) as source, ZipFile(args.marked, "x") as marked:
    for file in source.infolist():
        marked.writestr(file, js.encode() if file.filename == member else source.read(file))
with ZipFile(args.source) as source, ZipFile(args.marked) as marked:
    assert source.namelist() == marked.namelist()
    assert [name for name in source.namelist() if source.read(name) != marked.read(name)] == [member]
with args.marked.with_suffix(".zip.json").open("x") as receipt:
    json.dump({"exactZipSha256": sha256(args.source.read_bytes()).hexdigest(),
               "markedZipSha256": sha256(args.marked.read_bytes()).hexdigest(),
               "changed": [member]}, receipt, indent=2)
