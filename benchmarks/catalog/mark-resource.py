"""Create a disposable catalog ZIP that reports SDK handle lifetimes."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser()
parser.add_argument("source", type=Path)
parser.add_argument("marked", type=Path)
args = parser.parse_args()
member = "source/compiled/index.js"
with ZipFile(args.source) as archive:
    js = archive.read(member).decode()


def replace(old, new):
    global js
    assert js.count(old) == 1, old
    js = js.replace(old, new)


replace("this.nativeNodes.set(ref, node);", """this.nativeNodes.set(ref, node);
        if (!rnrResourceLive) {
          rnrResourceLive = this.nativeNodes;
          void getAppMemoryMonitor().then(monitor => {
            setInterval(() => {
              try {
                const weakAvailable = typeof WeakRef === "function";
                const last = rnrRetired.filter(ref => ref.deref() !== undefined);
                rnrRetired = last;
                console.log("RNR_RESOURCES " + JSON.stringify({
                  live: rnrResourceLive.size,
                  retired: rnrRetiredCount,
                  retiredTracked: last.length,
                  weakAvailable,
                  hermes: monitor.getTSHeapInfo()
                }, (_key, value) => typeof value === "bigint" ? String(value) : value));
              } catch (error) {
                console.log("RNR_RESOURCES_ERROR " + String(error));
              }
            }, 12000);
          });
        }""")
replace("if (retired.has(native))\n            this.nativeNodes.delete(ref);",
        """if (retired.has(native)) {
            this.nativeNodes.delete(ref);
            rnrRetiredCount++;
            if (typeof WeakRef === "function") {
              if (rnrRetired.length >= 4096) rnrRetired.shift();
              rnrRetired.push(new WeakRef(native.r));
            }
          }""")
js = "let rnrResourceLive, rnrRetired = [], rnrRetiredCount = 0;\n" + js
with ZipFile(args.source) as source, ZipFile(args.marked, "x") as marked:
    for info in source.infolist():
        marked.writestr(info, js.encode() if info.filename == member else source.read(info))
with ZipFile(args.source) as source, ZipFile(args.marked) as marked:
    assert source.namelist() == marked.namelist()
    assert [name for name in source.namelist() if source.read(name) != marked.read(name)] == [member]
with args.marked.with_suffix(".zip.json").open("x") as receipt:
    json.dump({"exactZipSha256": sha256(args.source.read_bytes()).hexdigest(),
               "markedZipSha256": sha256(args.marked.read_bytes()).hexdigest(),
               "changed": [member]}, receipt, indent=2)
