"""Run preregistered device measurements under the shared Roku lock."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import random
import re
import signal
from statistics import median
import subprocess
import sys
import time
import uuid

TOOLS = Path(__file__).resolve().parent
BUILDS = Path(os.environ.get("ROKU_DEV_BUILDS", TOOLS.parent / "builds"))
LOCKS = Path(os.environ.get("HEAVY_DIR", TOOLS.parent / "locks"))
RECOVERY_SECONDS = 180
LAUNCH_SECONDS = 360
MORE = 4
METRICS = ("firstOpen", "warmOpen", "back")
SESSION_GATES = {"maxFirstOpenSeconds": "firstOpen", "maxWarmOpenSeconds": "warmOpen",
                 "maxBackSeconds": "back"}
PAIRED_GATES = {"minFirstOpenGainSeconds": "firstOpen", "minBackGainSeconds": "back",
                "maxWarmRegressionSeconds": "warmOpen"}


class QueueError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise QueueError(message)


def read_json(file):
    return json.loads(Path(file).read_text())


def atomic(path, contents):
    temp = path.with_name("." + path.name + "-" + uuid.uuid4().hex)
    with temp.open("xb" if isinstance(contents, bytes) else "x") as handle:
        handle.write(contents)
        handle.flush()
        os.fsync(handle.fileno())
    temp.replace(path)


def digest(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fingerprint(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def valid_id(value):
    return isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]*", value)


def integer(value):
    return type(value) is int and value >= 1


def check_entry(item, entries, stack=False):
    label = item["id"]
    require(valid_id(label), f"Invalid entry ID {label!r}")
    require(item["type"] in ("measure", "journey"), f"{label}: unknown entry type")
    require(integer(item["trials"]), f"{label}: trials must be a positive integer")
    switches = item["switches"]
    require(isinstance(switches, list) and all(valid_id(s) for s in switches)
            and len(switches) == len(set(switches)), f"{label}: invalid switches")
    commits = item["commits"]
    require(isinstance(commits, dict) and commits and all(
        isinstance(v, str) and re.fullmatch(r"[0-9a-f]{7,40}", v) for v in commits.values()
    ), f"{label}: specify source commit IDs")
    if not stack:
        require(Path(item["zip"]).is_absolute() and re.fullmatch(r"[0-9a-f]{64}", item["sha256"]),
                f"{label}: specify an absolute ZIP and SHA-256")
    baseline = item.get("baseline")
    if baseline:
        require(baseline in entries and entries[baseline]["type"] == "measure"
                and not entries[baseline].get("baseline") and item["type"] == "measure",
                f"{label}: baseline must refer to an earlier unpaired measure entry")
    if switches:
        require(baseline, f"{label}: experiments require a paired baseline")
    threshold = item["threshold"]
    require(isinstance(threshold, dict) and threshold, f"{label}: missing threshold")
    if item["type"] == "journey":
        require(set(threshold) == {"passRate"} and all(
            isinstance(item[k], str) and item[k] for k in ("rnr", "app", "journeysFile")
        ) and isinstance(item["names"], list) and item["names"] and all(valid_id(n) for n in item["names"]),
                f"{label}: specify the journey names, files and passRate")
        for field in ("journeysSha256", "appConfigSha256"):
            if field in item:
                require(isinstance(item[field], str) and re.fullmatch(r"[0-9a-f]{64}", item[field]),
                        f"{label}: {field} must be a lowercase SHA-256 digest")
    else:
        require("journeysSha256" not in item and "appConfigSha256" not in item,
                f"{label}: config and journey hashes require a journey")
        gates = {"focusRate", *SESSION_GATES}
        if baseline:
            gates.update(PAIRED_GATES)
        require("focusRate" in threshold and set(threshold) <= gates, f"{label}: unknown or missing threshold")
    for key, value in threshold.items():
        require(type(value) in (float, int) and math.isfinite(value) and value >= 0
                and (key not in ("focusRate", "passRate") or value <= 1), f"{label}: invalid {key}")


def load_manifest(path):
    data = read_json(path)
    require(data["version"] == 1 and isinstance(data["entries"], list), "Expected queue manifest version 1")
    entries = {}
    for item in data["entries"]:
        require(item["id"] not in entries and item["id"] != "stage2", "Duplicate or reserved entry ID")
        check_entry(item, entries)
        entries[item["id"]] = item
    if data.get("stage2"):
        stack = dict(data["stage2"], id="stage2", type="measure", switches=[])
        require(all(Path(stack[k]).is_absolute() for k in ("player", "rnr"))
                and set(stack["commits"]) == {"player", "rnr"} and stack.get("baseline"),
                "Stage 2 needs both source directories, commits and a baseline")
        check_entry(stack, entries, stack=True)
    elif any(item["switches"] for item in entries.values()):
        raise QueueError("Performance switches require a preregistered stage2")
    return data, entries


def verify_launch_files(item):
    require(digest(item["zip"]) == item["sha256"], f"{item['id']}: ZIP digest changed")
    if item["type"] != "journey":
        return None
    # The lab resolves a relative --journeys path from its own checkout.
    path = Path(item["rnr"]) / item["journeysFile"]
    contents = path.read_bytes()
    checksum = hashlib.sha256(contents).hexdigest()
    if "journeysSha256" in item:
        require(checksum == item["journeysSha256"], f"{item['id']}: journey file digest changed")
    try:
        document = json.loads(contents.decode("utf-8"))
    except (UnicodeError, ValueError) as error:
        raise QueueError(f"{item['id']}: invalid journey JSON in {path}") from error
    require(isinstance(document, dict) and document.get("schema") == "react-native-roku-journeys/v1"
            and isinstance(document.get("journeys"), dict), f"{item['id']}: invalid journey document")
    for name in item["names"]:
        require(isinstance(document["journeys"].get(name), dict), f"{item['id']}: missing journey {name!r}")
    config = None
    if "appConfigSha256" in item:
        config = (Path(item["rnr"]) / item["app"] / "roku.config.json").read_bytes()
        require(hashlib.sha256(config).hexdigest() == item["appConfigSha256"],
                f"{item['id']}: app config digest changed")
        require(isinstance(json.loads(config), dict), f"{item['id']}: invalid Roku app config")
    return contents, checksum, config


def schedule(item):
    for pair in range(item["trials"]):
        roles = (["baseline", "candidate"] if pair % 2 == 0 else ["candidate", "baseline"]) if item.get("baseline") else ["candidate"]
        for role in roles:
            yield pair, role


def interval(values):
    if len(values) < 2:
        return None
    rng = random.Random(20261201)
    samples = sorted(median(rng.choices(values, k=len(values))) for _ in range(4000))
    return [samples[99], samples[3899]]


def score(item, rows):
    scheduled = list(schedule(item))
    found = {(r["pair"], r["role"]): r for r in rows}
    if set(found) != set(scheduled):
        return {"status": "pending", "done": len(found), "total": len(scheduled)}
    candidates = [found[p, "candidate"] for p in range(item["trials"])]
    if item["type"] == "journey":
        passed = sum(r["ok"] for r in candidates)
        return {"status": "pass" if passed / len(candidates) >= item["threshold"]["passRate"] else "fail",
                "passed": passed, "trials": len(candidates)}
    if any(not r["ok"] for r in rows):
        return {"status": "fail", "reason": "Incomplete launch or failed focus assertion"}
    focus = sum(r["sample"]["focus"] for r in candidates)
    rate = focus / (3 * len(candidates))
    values = {k: median(r["sample"][k] for r in candidates) for k in METRICS}
    gains = {}
    intervals = {}
    if item.get("baseline"):
        for k in METRICS:
            differences = [found[p, "baseline"]["sample"][k] - found[p, "candidate"]["sample"][k]
                           for p in range(item["trials"])]
            gains[k] = median(differences)
            intervals[k] = interval(differences)
    threshold = item["threshold"]
    passed = rate >= threshold["focusRate"]
    for gate, k in SESSION_GATES.items():
        if gate in threshold:
            passed &= values[k] <= threshold[gate]
    for gate, k in PAIRED_GATES.items():
        if gate in threshold:
            passed &= (-gains[k] <= threshold[gate] if gate.startswith("max") else gains[k] >= threshold[gate])
    return {"status": "pass" if passed else "fail", "medians": values, "pairedGains": gains,
            "intervals": intervals, "focus": f"{focus}/{3 * len(candidates)}"}


def token(item, entries):
    return fingerprint([item, entries.get(item.get("baseline"))])


def append_result(path, record):
    # Replace atomically so a killed process never leaves half a JSON line.
    previous = path.read_bytes() if path.exists() else b""
    atomic(path, previous.decode() + json.dumps(record, sort_keys=True) + "\n")


def write_summary(folder, entries, rows):
    lines = ["# Device queue", "", "Each paired gain is baseline minus candidate, in seconds. "
             "Brackets show the 95% bootstrap interval across matched launches.", "",
             "| Entry | Verdict | First open / warm open / Back (s) | Paired gains and intervals (s) | Focus / journeys |",
             "|---|---|---|---|---|"]
    for key, item in entries.items():
        current = [r for r in rows if r["id"] == key]
        verdict = score(item, current)
        times = " / ".join(f"{verdict['medians'][k]:.3f}" for k in METRICS) if "medians" in verdict else "—"
        deltas = []
        for k, gain in verdict.get("pairedGains", {}).items():
            ci = verdict["intervals"][k]
            bounds = f"[{ci[0]:+.3f}, {ci[1]:+.3f}]" if ci else "[one pair]"
            deltas.append(f"{k} {gain:+.3f} {bounds}")
        detail = verdict.get("focus", verdict.get("reason", ""))
        if "done" in verdict:
            detail = f"{verdict['done']}/{verdict['total']} launches"
        if "passed" in verdict:
            detail = f"{verdict['passed']}/{verdict['trials']} journeys"
        lines.append(f"| {key} | {verdict['status']} | {times} | {'; '.join(deltas) or '—'} | {detail} |")
    failures = [r for r in rows if not r["ok"]]
    if failures:
        lines += ["", "## Failed launches", ""]
        lines += [f"- {r['id']}, pair {r['pair'] + 1} {r['role']}: {r['error']}" for r in failures]
    atomic(folder / "SUMMARY.md", "\n".join(lines) + "\n")


def bounded(cmd, deadline, *, cwd=None, env=None, output=None, capture=False):
    remaining = deadline - time.monotonic()
    require(remaining > 0, "Time budget exhausted")
    p = subprocess.Popen(cmd, cwd=cwd, env=env, start_new_session=True, stdin=subprocess.DEVNULL,
                         stdout=subprocess.PIPE if capture else output, stderr=subprocess.DEVNULL if capture else output)
    try:
        data, _ = p.communicate(timeout=remaining)
    except BaseException:
        # Only signal the subprocess group created above. Nested helpers must finish before recovery.
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        p.wait()
        raise
    require(p.returncode == 0, f"{Path(cmd[0]).name} exited {p.returncode}")
    return data.decode().strip() if capture else None


class Roku:
    def __init__(self, folder):
        self.folder = folder
        self.dev = str(TOOLS / "roku-dev")
        self.paused = LOCKS / "roku.paused"
        self.best = Path((BUILDS / "best.txt").read_text().strip())
        self.lease_dir = Path(os.environ.get("ROKU_LEASE_DIR", Path.home() / ".roku-leases"))
        self.best_hash = digest(self.best)
        pointer = (self.lease_dir / "external-lock").read_text().splitlines()[0]
        held = os.environ.get("RNR_DEVICE_LOCK_HELD")
        require(held and Path(held).resolve() == Path(pointer).resolve() == (LOCKS / "roku.lock").resolve(),
                "Queue and lab must hold the same heavy --roku lock")

    def ready(self):
        require(not self.paused.exists(), f"Device paused at {self.paused}")
        require(not list(self.lease_dir.glob("*.lock")), f"A device lease is outstanding in {self.lease_dir}")
        require(Path((BUILDS / "best.txt").read_text().strip()) == self.best and digest(self.best) == self.best_hash,
                "Best build changed during the chunk")

    def restore(self, deadline):
        # A lab which cannot prove restoration retains its lease. No new commands may drive it.
        require(not list(self.lease_dir.glob("*.lock")), "Lab retained the device lease")
        bounded([self.dev, "install", str(self.best)], deadline)
        bounded([self.dev, "recover"], deadline)

    def run(self, item, deadline):
        folder = self.folder / "runs" / uuid.uuid4().hex
        folder.mkdir(parents=True)
        if item["type"] == "measure":
            output = folder / "measure.txt"
            with output.open("w") as log:
                bounded([self.dev, "measure", item["zip"]], deadline, output=log)
            result = re.search(r"^roku-dev: console (.+?); timeline ", output.read_text(), re.M)
            require(result, f"Missing console receipt in {output}")
            log = Path(result[1])
            samples = re.findall(r"^\d+\.\d+ RESULT trial=(\d+) (open|back)=([\d.]+)$", log.read_text(errors="replace"), re.M)
            values = {(int(trial), key): float(value) for trial, key, value in samples}
            require(len(samples) == 6 and set(values) == {(i, k) for i in range(3) for k in ("open", "back")},
                    f"Missing focus-checked trial in {log}")
            return {"firstOpen": values[0, "open"], "warmOpen": median([values[1, "open"], values[2, "open"]]),
                    "back": median(values[i, "back"] for i in range(3)), "focus": 3, "receipt": str(log)}
        # Supply the credential only to the lab subprocess. It never enters arguments or a log.
        password = bounded(["/usr/bin/security", "find-generic-password", "-s", "player-roku-dev",
                            "-a", "rokudev", "-w"], deadline, capture=True)
        dest = folder / "lab"
        cmd = ["pnpm", "lab:device", "--app=" + item["app"], "--zip=" + item["zip"],
               "--journeys=" + item["journeysFile"], "--rollback=" + str(self.best), "--output=" + str(dest)]
        cmd += ["--journey=" + name for name in item["names"]]
        with (folder / "lab.log").open("w") as log:
            bounded(cmd, deadline, cwd=item["rnr"], env=dict(os.environ, ROKU_DEV_PASSWORD=password), output=log)
        report = read_json(dest / "report.json")
        passed = {j["name"] for j in report["journeys"] if j["status"] == "passed"}
        require(report["status"] == "passed" and set(item["names"]) <= passed, f"Journey failed in {dest}")
        return {"receipt": str(dest / "report.json")}

    def build(self, stage, switches, deadline):
        root = BUILDS / "test-later" / ("stack-" + fingerprint([stage, switches])[:16])
        root.mkdir(parents=True, exist_ok=True)
        for name in ("player", "rnr"):
            head = bounded(["git", "rev-parse", "HEAD"], deadline, cwd=stage[name], capture=True)
            dirty = bounded(["git", "status", "--porcelain"], deadline, cwd=stage[name], capture=True)
            require(head.startswith(stage["commits"][name]) and not dirty, f"Stage 2 {name} source changed")
        bounded([self.dev, "build", "--experiments=" + ",".join(switches), "--out=" + str(root),
                 "--player=" + stage["player"], "--rnr=" + stage["rnr"]], deadline)
        archive = Path((root / "latest.txt").read_text().strip())
        sidecar = read_json(str(archive) + ".json")
        require(sorted(sidecar["experiments"]) == switches and all(
            sidecar[name].startswith(stage["commits"][name]) and not sidecar[name + "Dirty"] for name in ("player", "rnr")
        ), "Stage 2 sidecar differs from the preregistered sources or switches")
        return {"zip": str(archive), "sha256": digest(archive)}


def chunk(data, entries, folder, device, *, only=None, seconds=2700, now=time.monotonic):
    deadline = now() + seconds
    journal = folder / "results.jsonl"
    rows = [json.loads(line) for line in journal.read_text().splitlines()] if journal.exists() else []
    pending = folder / "in-flight.json"
    stackfile = folder / "stage2.json"
    if data.get("stage2"):
        stageplan = folder / "stage2-plan.json"
        if stageplan.exists():
            require(read_json(stageplan) == data["stage2"], "Stage 2 thresholds or sources changed after registration")
        else:
            atomic(stageplan, json.dumps(data["stage2"], indent=2))
    if stackfile.exists():
        saved = read_json(stackfile)
        require(data.get("stage2") and saved["plan"] == fingerprint(data["stage2"]), "Stage 2 plan changed after build")
        require(saved["candidates"] == {k: token(e, entries) for k, e in entries.items() if e["switches"]},
                "Stage 2 candidate roster changed after build")
        entries["stage2"] = saved["entry"]
    for r in rows:
        require(r["id"] in entries and r["plan"] == token(entries[r["id"]], entries),
                f"Preregistered plan changed for {r['id']}; use a fresh results directory")
    device.ready()
    if pending.exists():
        record = read_json(pending)
        require(record["plan"] == token(entries[record["id"]], entries), "Changed plan for interrupted launch")
        recover(device, deadline)
        if not any((r["id"], r["pair"], r["role"]) == (record["id"], record["pair"], record["role"]) for r in rows):
            record.update(ok=False, error="Interrupted launch; best recovered on resume")
            append_result(journal, record)
            rows.append(record)
        pending.unlink()
    selected = [k for k in entries if only is None or k in only]
    write_summary(folder, entries, rows)
    for key in selected:
        item = entries[key]
        finished = {(r["pair"], r["role"]) for r in rows if r["id"] == key}
        for pair, role in schedule(item):
            if (pair, role) in finished:
                continue
            if deadline - now() < LAUNCH_SECONDS + RECOVERY_SECONDS:
                return MORE
            device.ready()
            alias = entries[item["baseline"]] if role == "baseline" else item
            journey = verify_launch_files(alias)
            plan_dir = folder / "plans"
            plan_dir.mkdir(exist_ok=True)
            plan_hash = token(item, entries)
            plan_path = plan_dir / (plan_hash + ".json")
            if not plan_path.exists():
                atomic(plan_path, json.dumps({"entry": item, "baseline": entries.get(item.get("baseline"))}, indent=2))
            r = {"id": key, "role": role, "pair": pair, "plan": plan_hash,
                 "zip": alias["zip"], "sha256": alias["sha256"], "commits": alias["commits"],
                 "switches": alias["switches"], "started": time.time()}
            launch = alias
            if journey is not None:
                contents, checksum, config = journey
                # The runner reads these verified bytes, even if the source changes
                # between preflight and its later invocation of lab:device.
                snapshot = plan_dir / (checksum + ".journeys.json")
                atomic(snapshot, contents)
                launch = dict(alias, journeysFile=str(snapshot.resolve()))
                r.update(journeysFile=str(snapshot.resolve()), journeysSha256=checksum)
                if config is not None:
                    # With a prebuilt ZIP the lab reads its focus-observation mode from the app config.
                    app = plan_dir / alias["appConfigSha256"]
                    app.mkdir(exist_ok=True)
                    atomic(app / "roku.config.json", config)
                    launch["app"] = str(app.resolve())
                    r.update(appConfig=str((app / "roku.config.json").resolve()),
                             appConfigSha256=alias["appConfigSha256"])
            atomic(pending, json.dumps(r))
            interrupted = False
            try:
                r["sample"] = device.run(launch, min(now() + LAUNCH_SECONDS, deadline - RECOVERY_SECONDS))
                r["ok"] = True
            except (Exception, KeyboardInterrupt) as error:
                r.update(ok=False, error=f"{type(error).__name__}: {error}")
                interrupted = isinstance(error, KeyboardInterrupt)
            atomic(pending, json.dumps(r))
            recovery_error = None
            try:
                recover(device, min(deadline, now() + RECOVERY_SECONDS))
            except QueueError as error:
                recovery_error = error
                reason = r.get("error", "Launch completed")
                r.update(ok=False, error=f"{reason}. {error}")
            r["finished"] = time.time()
            append_result(journal, r)
            rows.append(r)
            write_summary(folder, entries, rows)
            if recovery_error:
                raise recovery_error
            pending.unlink()
            if interrupted:
                raise KeyboardInterrupt
    if only is None and data.get("stage2") and "stage2" not in entries:
        winners = sorted({switch for k, e in entries.items() if e["switches"] and
                          score(e, [r for r in rows if r["id"] == k])["status"] == "pass" for switch in e["switches"]})
        if not winners:
            summary = folder / "SUMMARY.md"
            atomic(summary, summary.read_text() + "\nStage 2 had no passing switches to combine.\n")
        if winners:
            if deadline - now() < LAUNCH_SECONDS:
                return MORE
            stage = data["stage2"]
            artifact = device.build(stage, winners, min(deadline, now() + LAUNCH_SECONDS))
            combined = dict(stage, **artifact, id="stage2", type="measure", switches=winners)
            check_entry(combined, entries)
            atomic(stackfile, json.dumps({"plan": fingerprint(stage), "entry": combined,
                                          "candidates": {k: token(e, entries) for k, e in entries.items() if e["switches"]}}, indent=2))
            return MORE
    return int(any(score(entries[k], [r for r in rows if r["id"] == k])["status"] == "fail" for k in selected))


def recover(device, deadline):
    try:
        device.restore(deadline)
    except BaseException as e:
        if not device.paused.exists():
            atomic(device.paused, f"Queue recovery failed at {time.ctime()}: {e}\n")
        raise QueueError(f"Device paused after recovery failure: {e}") from e


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--only", help="comma-separated entry IDs")
    parser.add_argument("--minutes", type=int, help="Run one bounded chunk (10 to 45 minutes)")
    parser.add_argument("--check", action="store_true", help="Validate ZIPs, journey names and optional journey digests offline")
    parser.add_argument("--output", type=Path, help="Directory for receipts (default: next to manifest)")
    parser.add_argument("--locked-chunk", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    data, entries = load_manifest(args.manifest)
    only = set(args.only.split(",")) if args.only else None
    require(not only or only <= entries.keys(), "Unknown --only entry")
    require(args.minutes is None or 10 <= args.minutes <= 45, "--minutes must be between 10 and 45")
    if args.check:
        for item in entries.values():
            verify_launch_files(item)
        print(f"Verified {len(entries)} preregistered entries")
        return 0
    if args.locked_chunk:
        folder = (args.output or args.manifest.parent).resolve()
        folder.mkdir(exist_ok=True, parents=True)
        def terminate(_signal, _frame):
            raise KeyboardInterrupt
        signal.signal(signal.SIGTERM, terminate)
        return chunk(data, entries, folder, Roku(folder), only=only, seconds=(args.minutes or 45) * 60)
    while True:
        rc = subprocess.call([str(TOOLS / "heavy"), "--roku", "queue-chunk", "--", sys.executable, "-I",
                              str(Path(__file__).resolve()), *sys.argv[1:], "--locked-chunk"])
        if rc != MORE:
            return rc
        if args.minutes:
            print("Chunk complete. Rerun the same command to resume.")
            return 0


if __name__ == "__main__":
    try:
        sys.exit(cli())
    except (QueueError, ValueError, KeyError, TypeError, OSError, subprocess.TimeoutExpired) as error:
        sys.exit(f"roku-dev queue: {error}")
