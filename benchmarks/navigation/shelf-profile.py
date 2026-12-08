"""Attribute Hermes CPU samples to exact SDK shelf focus-to-submit windows."""

import argparse
from bisect import bisect_left
from collections import Counter
from hashlib import sha256
from itertools import accumulate
import json
from pathlib import Path

from burst import check, read_csv, read_json, start
from compare import describe
from warm import measure, timed_moves


def stack(nodes, parents, identifier):
    names = []
    while identifier is not None:
        names.append(nodes[identifier]["callFrame"]["functionName"])
        identifier = parents.get(identifier)
    return names


def analyze(run, exact):
    profile_path = run / "focus.cpuprofile"
    profile = read_json(profile_path)
    captured = read_json(run / "profile-finished.json")
    started = read_json(run / "profile-start.json")
    check(captured["sampleCount"] == len(profile["samples"]) == len(profile["timeDeltas"]),
          "CPU profile count differs from capture receipt")
    check(captured["bytes"] == profile_path.stat().st_size, "CPU profile byte count differs")
    nodes = {node["id"]: node for node in profile["nodes"]}
    parents = {child: node["id"] for node in profile["nodes"] for child in node.get("children", ())}
    stamps = [time * 1000 for time in accumulate(profile["timeDeltas"],
                                                   initial=profile["startTime"])][1:]
    stacks = {identifier: stack(nodes, parents, identifier) for identifier in set(profile["samples"])}
    journey = run / "journey"
    fields = measure(journey)
    identity = read_json(run / "identity.json")
    check(identity["sha256"] == fields["sha256"], "Profiled replay does not match the installed ZIP")
    rows = read_csv(journey / "attribution.csv")
    submits = [start(row) for row in rows
               if row["name"] == "transaction.commit" and row["track"] == "ts_event_dev"]
    moves = []
    counts = Counter()
    leafs = {name: Counter() for name in ("render", "pressable", "prepare", "other")}
    for field, (key, limit, applies, _, _) in zip(fields["samples"], timed_moves(fields["samples"], rows)):
        first_apply = applies[0][1]
        second_submit = [time for time in submits if key <= time < limit][1]
        check(stamps[0] <= first_apply < second_submit <= stamps[-1],
              "SDK focus window falls outside the Hermes sampling clock")
        ids = profile["samples"][bisect_left(stamps, first_apply):bisect_left(stamps, second_submit)]
        observed = Counter()
        for identifier in ids:
            frames = stacks[identifier]
            if "renderRootSync" in frames:
                phase = "render"
                if "Pressable" in frames:
                    observed["pressable"] += 1
                    leafs["pressable"][frames[0]] += 1
            elif "prepareFields" in frames:
                phase = "prepare"
            elif frames == ["[root]"]:
                phase = "rootOnly"
            else:
                phase = "other"
            if phase in leafs:
                leafs[phase][frames[0]] += 1
            observed[phase] += 1
        check(observed["render"] > 0, f"Missing aligned React render samples at card {field['to']}")
        counts.update(observed)
        moves.append({**{name: field[name] for name in ("key", "from", "to")},
                      "applyToSubmitMs": (second_submit - first_apply) / 1e6,
                      "sampleCounts": dict(observed), "samples": len(ids)})
    result = {
        "exactZipSha256": fields["sha256"],
        "profileSha256": sha256(profile_path.read_bytes()).hexdigest(),
        "requestedSamplingHz": started["samplingHz"],
        "samplingIntervalApplied": started["samplingIntervalApplied"],
        "profileSampleCount": len(stamps),
        "profileDurationMs": captured["durationMs"],
        "moveCount": len(moves),
        "focusWindowSampleCount": sum(move["samples"] for move in moves),
        "sampleCounts": dict(counts),
        "topLeafSamples": {phase: items.most_common(15) for phase, items in leafs.items()},
        "moves": moves,
    }
    if exact:
        baseline = measure(exact)
        check(baseline["sha256"] == fields["sha256"] and len(baseline["samples"]) == len(moves),
              "Unprofiled run differs from the profiled fixture")
        deltas = []
        for a, b in zip(fields["samples"], baseline["samples"]):
            check(all(a[name] == b[name] for name in ("key", "from", "to")), "Unmatched profile move")
            deltas.append(a["keyToPostApplySwapMs"] - b["keyToPostApplySwapMs"])
        result["profiledMinusExactSwapMs"] = describe(deltas)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--exact", type=Path, help="matching unprofiled journey for overhead")
    args = parser.parse_args()
    print(json.dumps(analyze(args.run, args.exact), indent=2))
