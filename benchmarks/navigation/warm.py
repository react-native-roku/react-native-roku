"""Match SDK transaction flows to completed renders for paced catalog moves."""

from collections import defaultdict

from burst import check, end, epochs, frames, read_csv, read_json, start, trace_clean, update
from catalog import expected, native_snapshot, offset_for, verify_snapshot


def timed_moves(samples, rows):
    commits = [r for r in rows if r["name"] == "transaction.commit" and r["track"] == "ts_event_dev"]
    updates = defaultdict(list)
    completions = defaultdict(list)
    for row in rows:
        if row["name"] == "transaction.update":
            updates[row["flow_from"]].append(row)
        elif row["name"] == "transaction.end":
            completions[row["flow_from"]].append(row)
    pairs = frames(rows)
    movements = []
    for sample in samples:
        zero = round(sample["deviceKeyMs"] * 1e6)
        deadline = zero + 200_000_000
        submits = [row for row in commits if zero <= start(row) < deadline]
        check(len(submits) == 2, "paced move does not match the two-apply field attribution")
        applies = []
        for submit in submits:
            update_rows = updates[submit["id"]]
            check(len(update_rows) == 1, "ambiguous SDK update")
            native_update = update_rows[0]
            tails = completions[native_update["id"]]
            check(len(tails) == 1 and tails[0]["apply_id"] == native_update["apply_id"]
                  and native_update["apply_id"] != "[NULL]", "ambiguous SDK apply completion")
            a, b = start(native_update), end(tails[0])
            check(start(submit) <= a <= b < deadline, "SDK apply outside the move window")
            applies.append((a, b))
        check(applies[0][1] <= applies[1][0], "SDK applies overlap or arrive out of order")
        first = next((s for r, s in pairs if zero <= r <= s < deadline), None)
        after = next(((r, s) for r, s in pairs if applies[1][1] <= r <= s < deadline), None)
        check(first is not None and after is not None, "missing first or post-apply frame")
        check(abs((first - zero) / 1e6 - sample["keyToSwapCompleteMs"]) < 0.001,
              "independent first swap scorers disagree")
        movements.append((zero, deadline, applies, first, after))
    return movements


def measure(path, marked=False):
    trace_clean(path / "trace-stats.csv")
    rows = read_csv(path / "attribution.csv")
    summary = read_json(path / "device-summary.json")
    replay = read_json(path / "replay/summary.json")
    samples = summary["samples"]
    check(replay["pass"] and replay["cohort"] == "trace" and not summary["missingTailMoves"]
          and len(samples) == len(replay["schedule"]) > 0, "incomplete paced replay")
    moves = timed_moves(samples, rows)
    offset = 0
    for step in replay["warmup"]:
        offset = offset_for(step["to"], offset)
    if marked:
        seed = native_snapshot(read_json(path / "replay/step-01.json")["before"]["xml"])
        check(verify_snapshot(seed, samples[0]["from"], offset), "initial state mismatch")
        state = dict(seed, lines=expected(samples[0]["from"], offset)["lines"], wrap=True)
        groups = epochs(rows, read_json(path / "native-probe.json"), (moves[0][0], moves[-1][1]))
        check(any(b <= moves[0][0] for _, b, _ in groups), "field observers absent during warmup")

    commits = [r for r in rows if r["name"] == "transaction.commit" and r["track"] == "ts_event_dev"]
    data = []
    for sample, (zero, deadline, applies, first, after) in zip(samples, moves):
        offset = offset_for(sample["to"], offset)
        if marked:
            relevant = [(a, b, fields) for a, b, fields in groups if zero <= a < deadline]
            check([(a, b) for a, b, _ in relevant] == applies, "missing or additional marked apply")
            target = dict(expected(sample["to"], offset), wrap=True)
            observed_focus = []
            for index, (_, _, fields) in enumerate(relevant):
                for field in fields:
                    update(state, field)
                    if field["kind"] == "focus":
                        observed_focus.append(field["index"])
                if index == 0:
                    check(any(state.get(k) != v for k, v in target.items()),
                          "first apply already carries the complete state")
            check(observed_focus == [sample["to"]] and all(state.get(k) == v for k, v in target.items()),
                  "second apply failed to carry the required state")
        first_apply = applies[0][1]
        second_submit = start([row for row in commits if zero <= start(row) < deadline][1])
        data.append(dict(sample,
                         keyToFirstApplyMs=(first_apply - zero) / 1e6,
                         firstApplyToSecondSubmitMs=(second_submit - first_apply) / 1e6,
                         keyToPostApplySwapMs=(after[1] - zero) / 1e6,
                         keyToPostApplyRenderMs=(after[0] - zero) / 1e6,
                         keyToSecondApplyEndMs=(applies[1][1] - zero) / 1e6,
                         firstSwapBeforeSecondApply=first < applies[1][0]))
    return {"sha256": replay["artifact"]["sha256"], "samples": data,
            "attribution": "native fields and SDK flow" if marked else "SDK flow with two linked applies",
            "firstVisibleHighlight": "UNMEASURED"}
