"""Align the small shelf turn probe with the same move's SDK trace flows."""
import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
from statistics import median

from burst import check, read_csv, read_json, start
from catalog import offset_for
from warm import measure, timed_moves

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("journey", type=Path)
parser.add_argument("markers", type=Path)
parser.add_argument("probe_receipt", type=Path)
parser.add_argument("--exact", type=Path, help="unmarked journey for probe overhead")
args = parser.parse_args()
timing = measure(args.journey)
attribution = read_csv(args.journey / "attribution.csv")
moves = timed_moves(timing["samples"], attribution)
replay = read_json(args.journey / "replay/summary.json")
receipt = read_json(args.probe_receipt)
check(timing["sha256"] == receipt["markedZipSha256"], "marked artifact differs from probe receipt")
time_keys = receipt["timeKeys"]
markers = defaultdict(dict)
deliveries = {}
with args.markers.open() as source:
    for row in csv.DictReader(source):
        key = row["key"].removeprefix("debug.")
        ts = int(row["ts"])
        if row["name"] == "rnr.shelf.delivery":
            if key == "id":
                deliveries[ts] = row["display_value"]
        elif key == "times":
            times = row["display_value"].split(",")
            check(len(times) == len(time_keys), "truncated marker payload")
            markers[ts].update({name: int(value) / 1000 for name, value in zip(time_keys, times)
                                if value})
        elif key in ("font", "fiber"):
            values = row["display_value"]
            markers[ts][key] = [int(value) for value in values.split(",")] if values else None
        else:
            markers[ts][key] = row["display_value"] if key == "id" else int(float(row["display_value"]))

baseline = None
if args.exact:
    exact = measure(args.exact)
    check(exact["sha256"] == receipt["exactZipSha256"], "exact artifact differs from probe receipt")
    baseline = exact["samples"]
offset = 0
for move in replay["warmup"]:
    offset = offset_for(move["to"], offset)
results = []
missing = []
for index, (sample, (zero, limit, applies, _, frame)) in enumerate(zip(timing["samples"], moves)):
    next_offset = offset_for(sample["to"], offset)
    group = ("scrolling" if next_offset != offset else
             "stationaryShort" if sample["to"] % 3 == 0 else "stationaryWrapping")
    offset = next_offset
    marks = [(ts, mark) for ts, mark in markers.items() if zero <= ts < limit and
             mark.get("id") == f'shelf-{sample["to"]}']
    move = {key: sample[key] for key in ("from", "to", "key")}
    if len(marks) != 1:
        missing.append(dict(move, markerCount=len(marks)))
        continue
    ts, p = marks[0]
    delivery_hits = [t for t, identity in deliveries.items() if zero <= t <= ts and identity == p["id"]]
    if len(delivery_hits) != 1 or "submit" not in p:
        missing.append(dict(move, deliveryMarkerCount=len(delivery_hits), submitMarker="submit" in p))
        continue
    delivery, = delivery_hits
    p["delivery"] = 0
    submit = [start(row) for row in attribution if row["name"] == "transaction.commit"
              and row["track"] == "ts_event_dev" and zero <= start(row) < limit][-1]
    apply1, apply2 = (bounds[1] for bounds in applies)
    # The JS clock's origin is local to the channel. Align its submit sample
    # to the trace emission in the same turn, a few instructions later.
    device = {key: ts + round((value - p["submit"]) * 1e6) for key, value in p.items()
              if key not in ("id", "detach", "attach", "font", "fiber")}
    clock_delta = (device["delivery"] - delivery) / 1e6
    check(applies[0][0] <= delivery <= ts <= submit <= apply2 <= frame[0] <= frame[1],
          f'invalid native ordering for {move}')
    js_aligned = abs(clock_delta) < 0.5
    if not js_aligned:
        missing.append(dict(move, jsAlignmentDeltaMs=clock_delta))
    phases = {
        "keyToFirstApply": (apply1 - zero) / 1e6,
        "applyToDelivery": (delivery - apply1) / 1e6,
        "deliveryToSubmission": (submit - delivery) / 1e6,
        "clockAlignmentDelta": clock_delta,
        "applyToSubmission": (submit - apply1) / 1e6,
        "submissionToApply": (apply2 - submit) / 1e6,
        "applyToEligibleRender": (frame[0] - apply2) / 1e6,
        "renderToSwap": (frame[1] - frame[0]) / 1e6,
        "keyToSwap": (frame[1] - zero) / 1e6,
    }
    if js_aligned and all(key in p for key in ("appScheduled", "appSchedule", "deliveryReturn")):
        phases["appSchedule"] = p["appScheduled"] - p["appSchedule"]
        phases["callbackReturnToSubmit"] = (submit - device["deliveryReturn"]) / 1e6
    if js_aligned and "renderer" in p:
        chain = ("delivery", "observe", "callback", "callbackEnd", "render",
                 "mutation", "renderer", "prepare", "prepared", "fields",
                 "publish", "published", "effects", "effectsEnd", "deliveryReturn", "submit")
        if any(key not in p for key in chain):
            missing.append(dict(move, missingBoundaries=[key for key in chain if key not in p]))
            continue
        check(all(p[a] <= p[b] for a, b in zip(chain, chain[1:])), f'unordered React turn for {move}')
        for name, begin, finish in [
            ("callback", "observe", "callbackEnd"),
            ("scheduledToRender", "callbackEnd", "render"),
            ("renderAndReconcile", "render", "mutation"),
            ("mutation", "mutation", "renderer"),
            ("prepareFields", "prepare", "prepared"),
            ("nativeWrites", "fields", "publish"),
            ("publish", "publish", "published"),
            ("layoutEffects", "effects", "effectsEnd"),
            ("rendererToDeliveryReturn", "renderer", "deliveryReturn"),
        ]:
            phases[name] = p[finish] - p[begin]
    if js_aligned and "reuseStart" in p and "reuseEnd" in p:
        phases["retainedLayoutValidation"] = p["reuseEnd"] - p["reuseStart"]
    if js_aligned and receipt.get("fontProbe"):
        width_calls, width_time, height_calls, height_time = p.get("font") or [0, 0, 0, 0]
        phases["nativeFontWidth"] = width_time / 1000
        phases["nativeFontHeight"] = height_time / 1000
        move["nativeFontWidthCalls"] = width_calls
        move["nativeFontHeightCalls"] = height_calls
    if js_aligned and receipt.get("fiberProbe"):
        buckets = p.get("fiber")
        check(buckets is not None and len(buckets) == 6, f"missing fiber markers for {move}")
        summed = 0
        for slot, name in enumerate(("componentExecution", "childReconciliation", "fiberCompletion")):
            move[name + "Calls"] = buckets[slot * 2]
            duration = buckets[slot * 2 + 1] / 1000
            phases[name] = duration
            summed += duration
        elapsed = phases["renderAndReconcile"]
        check(summed <= elapsed + 0.01, f"overlapping fiber spans for {move}")
        phases["otherReactRender"] = elapsed - summed
    if baseline:
        check({key: move[key] for key in ("from", "to", "key")} == {key: baseline[index][key] for key in ("from", "to", "key")}, "unmatched exact move")
        phases["markedMinusExactSwap"] = phases["keyToSwap"] - baseline[index]["keyToPostApplySwapMs"]
    results.append(dict(move, group=group, attach=p["attach"], detach=p["detach"], phases=phases))

groups = {}
for group in ("all", "stationaryShort", "stationaryWrapping", "scrolling"):
    rows = [r["phases"] for r in results if group == "all" or group == r["group"]]
    if rows:
        durations = defaultdict(list)
        for row in rows:
            for key, duration in row.items():
                durations[key].append(duration)
        groups[group] = {"count": len(rows),
                         "phaseCounts": {key: len(values) for key, values in durations.items()},
                         "medianMs": {key: median(values) for key, values in durations.items()}}
print(json.dumps({"moves": results, "missing": missing, "groups": groups,
                  "firstVisibleHighlight": "UNMEASURED"}, indent=2))
