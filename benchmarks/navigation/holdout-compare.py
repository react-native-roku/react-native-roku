"""Compare fresh holdout launches using separately attributed required applies."""
import argparse
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
from statistics import median
from zipfile import ZipFile

from burst import check, read_json
from compare import describe
from holdout_timing import measure_holdout

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("manifest", type=Path)
args = parser.parse_args()
spec = read_json(args.manifest)
path = lambda p: args.manifest.parent / p
roles = ("control", "candidate")
blocks = spec["blocks"]
check({tuple(block["order"]) for block in blocks} == {roles, roles[::-1]}, "need both launch orders")
metric = "keyToPostApplySwapMs"
expected_routes = [f"route-{index}" for index in range(2, 9)]
launches = {role: [] for role in roles}
paired = []
used = set()
proofs = {}
for role in roles:
    proof = spec["attribution"][role]
    exact, marked = (path(proof[key]) for key in ("exactZip", "markedZip"))
    with ZipFile(exact) as a, ZipFile(marked) as b:
        check(a.namelist() == b.namelist(), f"unmatched ZIP members for {role}")
        edits = [name for name in a.namelist() if a.read(name) != b.read(name)]
        check(len(edits) == 1 and edits[0].endswith(".brs"), f"expected only the field probe for {role}")
    marked_journey = path(proof["journey"])
    scores = measure_holdout(marked_journey, marked=True)
    check(sha256(marked.read_bytes()).hexdigest() == scores["sha256"], f"unmatched marked ZIP for {role}")
    on_disk = marked_journey / "holdout-timing.json"
    check(read_json(on_disk) == scores, f"retained field attribution differs for {role}")
    proofs[role] = (sha256(exact.read_bytes()).hexdigest(), on_disk)

for block in blocks:
    samples = {}
    for role in block["order"]:
        launch = path(block[role]).resolve()
        check(launch not in used, "a launch was reused")
        used.add(launch)
        identity = read_json(launch / "identity.json")
        archive, proof = proofs[role]
        raw = measure_holdout(launch / "journey", attribution=proof)
        check(identity["sha256"] == raw["sha256"] == archive, f"artifact changed for {role}")
        check([row["route"] for row in raw["samples"]] == expected_routes, "holdout moves changed")
        row_times = [row[metric] for row in raw["samples"]]
        samples[role] = row_times
        launches[role].append({
            "path": block[role], "zipSha256": archive,
            "statisticsMs": describe(row_times), "samples": raw["samples"],
            "failedInputs": 0, "missingEndpoints": 0,
        })
    paired.append({
        "order": block["order"],
        "pairedSavingsMs": describe([a - b for a, b in zip(*(samples[role] for role in roles))]),
    })

noise = {}
for role in roles:
    rows = launches[role]
    medians = [item["statisticsMs"]["median"] for item in rows]
    noise[role] = {
        "launchMedianRangeMs": max(medians) - min(medians),
        "medianAbsoluteMatchedDifferenceMs": [
            median(abs(a[metric] - b[metric]) for a, b in zip(left["samples"], right["samples"]))
            for left, right in combinations(rows, 2)
        ],
    }
print(json.dumps({
    "launches": launches, "paired": paired, "sameBuild": noise,
    "excludedAttempts": spec.get("excludedAttempts", []),
    "firstVisibleHighlight": "UNMEASURED",
}, indent=2))
