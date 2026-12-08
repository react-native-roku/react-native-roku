"""Summarize the catalog replay's original channel and SceneGraph inventories."""
import argparse
from collections import Counter
import json
from pathlib import Path
from xml.etree import ElementTree

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("journey", type=Path, nargs="+")
args = parser.parse_args()


def inventory(path, kind):
    root = ElementTree.parse(path).getroot()
    if root.findtext("channel-id") != "dev":
        raise ValueError(f"Unexpected channel in {path}")
    nodes = root.find(kind)
    return int(nodes.get("node-count")), nodes



def resident_memory(path):
    if not path.is_file():
        return {}
    memory = ElementTree.parse(path).find(".//plugin[id='dev']/memory")
    if memory is None:
        return {}
    return {field: int(value)
            for field in ("anon", "file", "shared", "swap")
            if (value := memory.findtext(field)) is not None and value.isdecimal()}


def summarize(path):
    replay = json.loads((path / "summary.json").read_text())
    samples = []
    for checkpoint in replay["checkpoints"]:
        round_number = checkpoint["completedRounds"]
        stem = f"round-{round_number}" + ("-idle" if "idleSampleMs" in checkpoint else "")
        total, nodes = inventory(path / f"{stem}-sgnodes-all.xml", "All_Nodes")
        unparented, roots = inventory(path / f"{stem}-sgnodes-roots.xml", "Root_Nodes")
        types = Counter(node.tag for node in nodes.iter() if node is not nodes)
        detached = [node for node in nodes if node.tag not in ("Default", "HelloRokuScene")]
        detached_types = Counter(node.tag for subtree in detached for node in subtree.iter())
        assert total == sum(types.values()) and unparented == len(roots)
        memory = resident_memory(path / f"{stem}-chanperf.xml")
        samples.append(dict(checkpoint, nativeTypes=dict(types), detachedTypes=dict(detached_types),
                            **({"residentMemoryByKindBytes": memory} if memory else {}),
                            detachedNames=dict(Counter(node.get("name") for node in detached
                                                       if node.get("name"))),
                            detachedReferenceCounts=dict(Counter(
                                f'{node.get("osref")}/{node.get("bscref")}' for node in detached))))
    return {"zipSha256": replay["zipSha256"], "loop": replay.get("resourceLoop"),
            "completedRounds": replay["completedRounds"], "inputs": replay["completedInputs"],
            "samples": samples}


print(json.dumps({str(path): summarize(path) for path in args.journey}, indent=2))
