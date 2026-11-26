"""Device-clock flows for the separate first/second Down diagnostic."""

import argparse
import json
from math import inf
from pathlib import Path

from burst import check, start
from deep.events import Run, elapsed


def relative(zero, boundaries):
    return {name: elapsed(zero, timestamp) for name, timestamp in boundaries.items()}


def measure_startup(path):
    run = Run(path)
    replay = run.replay
    check(replay["pass"] and replay["workload"] == "holdout-startup", "missing startup replay")
    expected = ["up", "down", "down"] if replay["warmWithUp"] else ["down", "down"]
    if replay.get("warmWithRewind"):
        normalized = ["rev" if key == "rewind" else key for key in run.key_names]
        check(normalized == run.command_names == ["rev", "down", "down"],
              "startup rewind schedule differs")
    else:
        check(run.keys_match and run.key_names == expected, "startup key schedule differs")
    check(all(step["pass"] for step in replay["steps"]), "startup native state failed")
    destinations = ["route-1", "route-2", "route-3"]
    if replay["warmWithUp"] or replay.get("warmWithRewind"):
        destinations.insert(0, "route-1")
    check([step["id"] for step in replay["steps"]] == destinations, "startup destinations differ")
    check(replay["launchToReadyObservationMs"] > 0, "invalid host readiness timestamp")
    host_steps = [step for step in replay["steps"] if step["key"]]
    first_key = start(run.keys[0])
    prior_transactions = [d for d in run.native if d["commit"] < first_key]
    prior_apply = max((d["apply"] for d in prior_transactions), default=None)
    results = []
    for index, (key, step) in enumerate(zip(run.keys, host_steps)):
        zero = start(key)
        limit = start(run.keys[index + 1]) if index + 1 < len(run.keys) else inf
        bridge = run.key_transfer(key)
        check(all(value is not None for value in bridge.values()) and bridge["end"] < limit,
              f"unmatched program delivery for {step['key']}")
        row = {"key": step["key"], "destination": step["id"],
               "hostReadyToCommandMs": step["readyToCommandMs"], "bridgeMs": relative(zero, bridge)}
        observed = step.get("launchToObservationMs")
        if observed is not None:
            check(observed >= replay["launchToReadyObservationMs"] + step["readyToCommandMs"],
                  "host observed the route before sending the key")
            row["hostLaunchToObservationMs"] = observed
        if step["key"] == "Rev":
            row["linkedNativeApplyCount"] = sum(bridge["receive"] <= d["start"] <= bridge["end"]
                                                for d in run.native)
        if step["key"] == "Down":
            transactions = [d for d in run.native if zero <= d["commit"] < limit]
            submitted = [d for d in transactions if bridge["receive"] <= d["start"] <= bridge["end"]]
            check(len(submitted) == 1, "ambiguous focus apply")
            request = submitted[0]
            earlier = transactions[:transactions.index(request)]
            last = transactions[-1]
            row.update({
                "deviceFocusMs": relative(zero, {name: request[name] for name in
                                                 ("start", "commit", "applyStart", "apply")}),
                "programReceiveToFocusSubmitMs": elapsed(bridge["receive"], request["commit"]),
                "focusTransactionStartToCommitMs": elapsed(request["start"], request["commit"]),
                "appliesBeforeKeyLinkedFocus": [
                    relative(zero, {name: d[name] for name in ("start", "commit", "apply")})
                    for d in earlier
                ],
                "nativeApplies": len(transactions),
                "lastApplyMs": elapsed(zero, last["apply"]),
                "lastApplyDiagnosticSwapMs": elapsed(zero, last["swap"])
                if last["swap"] is not None and last["swap"] < limit else None,
            })
        results.append(row)
    return {
        "fixtureSha256": replay["sha256"], "requestedDelayMs": replay["requestedDelayMs"],
        **({"readinessPollMs": replay["readinessPollMs"]} if "readinessPollMs" in replay else {}),
        "warmWithUp": replay["warmWithUp"],
        **({"warmWithRewind": True} if replay.get("warmWithRewind") else {}),
        "hostLaunchToReadyObservationMs": replay["launchToReadyObservationMs"],
        "priorSubmissionsDuringCapture": len(prior_transactions),
        "lastPriorApplyToFirstKeyMs": elapsed(prior_apply, first_key),
        "steps": results,
        "endpoint": "Startup diagnostic. The last-apply swap has no separate field attribution.",
        "firstVisibleHighlight": "UNMEASURED",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    print(json.dumps(measure_startup(args.run), indent=2))
