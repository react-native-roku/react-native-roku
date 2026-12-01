import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("device_queue", Path(__file__).with_name("roku_queue.py"))
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)


class FakeRoku:
    def __init__(self, root):
        self.root = root
        self.paused = root / "roku.paused"
        self.calls = []
        self.stop_recovery = False
        self.failure = None
        self.clock = 0
        self.winners = []

    def ready(self):
        q.require(not self.paused.exists(), "Device paused")

    def run(self, item, deadline):
        assert deadline > self.clock
        self.calls.append(item["id"])
        self.clock += 130
        if item["id"] == self.failure:
            raise q.QueueError("Back missed original card")
        if item["type"] == "journey":
            return {"receipt": "synthetic-report.json"}
        gain = 0 if item["id"] == "baseline" else (0.25 if item["id"] == "slow" else 1.5)
        return {"firstOpen": 11 - gain, "warmOpen": 1.7, "back": 1.8, "focus": 3}

    def restore(self, deadline):
        assert deadline > self.clock
        self.calls.append("restore")
        self.clock += 20
        if self.stop_recovery:
            raise q.QueueError("Synthetic Home failure")

    def build(self, stage, switches, deadline):
        assert deadline > self.clock
        self.winners = switches
        path = self.root / "stack.zip"
        path.write_bytes(b"".join(s.encode() for s in switches))
        return {"zip": str(path), "sha256": q.digest(path)}


class QueueTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.run_dir = self.root / "receipts"
        self.run_dir.mkdir()
        self.device = FakeRoku(self.root)
        self.doc = {"version": 1, "entries": [self.entry("baseline")]}
        self.plan = self.root / "queue.json"

    def entry(self, name, *, trials=1, perf=False, journey=False):
        artifact = self.root / (name + ".zip")
        artifact.write_bytes(name.encode())
        entry = dict(id=name, type="measure", zip=str(artifact), sha256=q.digest(artifact),
                     commits={"rnr": "123cdef", "player": "aaabbcc"}, trials=trials, switches=[], threshold={"focusRate": 1})
        if perf:
            entry.update(baseline="baseline", switches=[name], threshold={
                "focusRate": 1, "minFirstOpenGainSeconds": 1, "maxWarmRegressionSeconds": 0.15})
        if journey:
            script = self.root / (name + ".journeys.json")
            script.write_text(json.dumps({"schema": "react-native-roku-journeys/v1",
                                         "journeys": {"browse": {"start": "home", "steps": [{"key": "Right", "expect": "tile"}]}}}))
            entry.update(type="journey", rnr=str(self.root), app=str(self.root), journeysFile=str(script),
                         names=["browse"], threshold={"passRate": 1})
        return entry

    def add_stage(self):
        self.doc["stage2"] = dict(baseline="baseline", rnr=str(self.root), player=str(self.root),
                                  commits=self.doc["entries"][0]["commits"], trials=2,
                                  threshold={"focusRate": 1, "minFirstOpenGainSeconds": 1})

    def read(self):
        self.plan.write_text(json.dumps(self.doc))
        return q.load_manifest(self.plan)

    def run_chunk(self, **kwargs):
        data, entries = self.read()
        return q.chunk(data, entries, self.run_dir, self.device, now=lambda: self.device.clock, **kwargs)

    def rows(self):
        return [json.loads(line) for line in (self.run_dir / "results.jsonl").read_text().splitlines()]

    def test_paired_order_resume_and_stack_of_all_winners(self):
        for name in ("fast", "also-fast", "slow"):
            self.doc["entries"].append(self.entry(name, trials=2, perf=True))
        self.add_stage()
        self.assertEqual(self.run_chunk(), q.MORE)
        self.assertEqual(self.device.winners, ["also-fast", "fast"])
        self.assertEqual(self.device.calls[::2], ["baseline"] + ["baseline", "fast", "fast", "baseline"]
                         + ["baseline", "also-fast", "also-fast", "baseline"] + ["baseline", "slow", "slow", "baseline"])
        self.assertEqual(set(self.device.calls[1::2]), {"restore"})
        self.assertEqual(self.run_chunk(), 1)  # slow lost, stack passed
        self.assertEqual(self.device.calls[-8::2], ["baseline", "stage2", "stage2", "baseline"])
        calls = list(self.device.calls)
        self.assertEqual(self.run_chunk(), 1)
        self.assertEqual(self.device.calls, calls)
        summary = (self.run_dir / "SUMMARY.md").read_text()
        self.assertIn("| stage2 | pass |", summary)
        self.assertIn("firstOpen +1.500 [+1.500, +1.500]", summary)
        self.assertIn("| slow | fail |", summary)
        self.assertIn("6/6", summary)

    def test_focus_failure_retained_without_retry(self):
        self.device.failure = "baseline"
        self.assertEqual(self.run_chunk(), 1)
        self.assertEqual(self.run_chunk(), 1)
        self.assertEqual(self.device.calls, ["baseline", "restore"])
        self.assertIn("Back missed original card", self.rows()[0]["error"])

    def test_journey_and_chunk_deadline(self):
        self.doc["entries"].append(self.entry("journey", trials=4, journey=True))
        self.assertEqual(self.run_chunk(seconds=600), q.MORE)
        self.assertEqual(self.device.calls, ["baseline", "restore"])
        self.assertEqual(self.run_chunk(), 0)
        self.assertEqual(self.device.calls[2::2], ["journey"] * 4)

    def test_journey_pin_and_named_definition_checked_in_offline_preflight(self):
        item = self.entry("tour", journey=True)
        self.doc["entries"] = [item]
        path = Path(item["journeysFile"])
        item["journeysFile"] = path.name
        item["journeysSha256"] = q.digest(path)
        with patch.object(sys, "argv", ["roku_queue.py", str(self.plan), "--check"]):
            self.read()
            self.assertEqual(q.cli(), 0)
            path.write_text(path.read_text() + " ")
            with self.assertRaisesRegex(q.QueueError, "journey file digest changed"):
                q.cli()
            item.pop("journeysSha256")
            item["names"] = ["missing"]
            self.read()
            with self.assertRaisesRegex(q.QueueError, "missing journey"):
                q.cli()
        item["journeysSha256"] = "bad"
        with self.assertRaisesRegex(q.QueueError, "lowercase SHA-256"):
            self.read()
        self.assertEqual(self.device.calls, [])

    def test_pinned_journey_changed_after_preflight_never_launches(self):
        item = self.entry("tour", journey=True)
        self.doc["entries"] = [item]
        path = Path(item["journeysFile"])
        item["journeysSha256"] = q.digest(path)
        data, entries = self.read()
        q.verify_launch_files(item)
        path.write_text(path.read_text() + " ")
        with self.assertRaisesRegex(q.QueueError, "journey file digest changed"):
            q.chunk(data, entries, self.run_dir, self.device, now=lambda: self.device.clock)
        self.assertEqual(self.device.calls, [])
        self.assertFalse((self.run_dir / "in-flight.json").exists())
        item.pop("journeysSha256")
        path.write_text(json.dumps({"schema": "react-native-roku-journeys/v1", "journeys": {"another": {}}}))
        data, entries = self.read()
        with self.assertRaisesRegex(q.QueueError, "missing journey"):
            q.chunk(data, entries, self.run_dir, self.device, now=lambda: self.device.clock)
        self.assertEqual(self.device.calls, [])

    def test_legacy_unpinned_journey_runs_the_verified_bytes_and_retains_its_plan(self):
        item = self.entry("tour", journey=True)
        self.doc["entries"] = [item]
        source = Path(item["journeysFile"])
        contents = source.read_bytes()
        original = q.token(item, {item["id"]: item})
        def run(launch, deadline):
            source.write_text("{}")
            snapshot = Path(launch["journeysFile"])
            self.assertNotEqual(snapshot, source)
            self.assertEqual(snapshot.read_bytes(), contents)
            return {"receipt": "synthetic"}
        with patch.object(self.device, "run", run):
            self.assertEqual(self.run_chunk(), 0)
        row = self.rows()[0]
        self.assertEqual(row["plan"], original)
        self.assertEqual(row["journeysSha256"], q.digest(row["journeysFile"]))

    def test_pinned_app_config_preserves_the_archived_focus_mode(self):
        item = self.entry("spatial", journey=True)
        config = self.root / "roku.config.json"
        original = b'{"name":"catalog","labFocus":"spatial-navigation"}'
        config.write_bytes(original)
        item["appConfigSha256"] = q.digest(config)
        self.doc["entries"] = [item]
        config.write_text('{"labFocus":"native"}')
        with self.assertRaisesRegex(q.QueueError, "app config digest changed"):
            self.run_chunk()
        self.assertEqual(self.device.calls, [])
        config.write_bytes(original)
        def run(launch, deadline):
            config.write_text("{}")
            self.assertEqual((Path(launch["app"]) / "roku.config.json").read_bytes(), original)
            return {"receipt": "synthetic"}
        with patch.object(self.device, "run", run):
            self.assertEqual(self.run_chunk(), 0)
        row = self.rows()[0]
        self.assertEqual(q.digest(row["appConfig"]), item["appConfigSha256"])

    def test_explicit_selection_does_not_build_or_run_others(self):
        self.doc["entries"].append(self.entry("fast", perf=True))
        self.add_stage()
        self.assertEqual(self.run_chunk(only={"baseline"}), 0)
        self.assertFalse(self.device.winners)
        self.assertEqual(self.device.calls, ["baseline", "restore"])

    def test_paused_on_failed_recovery_and_interrupted_trial_fails(self):
        self.device.stop_recovery = True
        with self.assertRaisesRegex(q.QueueError, "paused after recovery"):
            self.run_chunk()
        self.assertTrue(self.device.paused.exists())
        self.assertTrue((self.run_dir / "in-flight.json").exists())
        self.assertIn("Synthetic Home failure", self.rows()[0]["error"])
        self.assertIn("sample", self.rows()[0])
        with self.assertRaisesRegex(q.QueueError, "Device paused"):
            self.run_chunk()
        self.assertEqual(self.device.calls, ["baseline", "restore"])
        # The human recovered the device. A resume performs protected cleanup before anything else.
        self.device.paused.unlink()
        self.device.stop_recovery = False
        self.assertEqual(self.run_chunk(), 1)
        self.assertIn("recovery failure", self.rows()[0]["error"])
        self.assertEqual(self.device.calls, ["baseline", "restore", "restore"])

    def test_cannot_reuse_changed_threshold_or_zip(self):
        self.assertEqual(self.run_chunk(), 0)
        self.doc["entries"][0]["threshold"]["maxBackSeconds"] = 20
        with self.assertRaisesRegex(q.QueueError, "plan changed"):
            self.run_chunk()
        self.doc["entries"][0]["threshold"].pop("maxBackSeconds")
        next_entry = self.entry("new")
        self.doc["entries"].append(next_entry)
        Path(next_entry["zip"]).write_bytes(b"changed after preregistration")
        with self.assertRaisesRegex(q.QueueError, "ZIP digest changed"):
            self.run_chunk()
        self.assertEqual(self.device.calls, ["baseline", "restore"])

    def test_unknown_or_unpaired_threshold_fails_before_scheduling(self):
        self.doc["entries"][0]["threshold"]["minFirstOpenGainSeconds"] = 1
        with self.assertRaisesRegex(q.QueueError, "threshold"):
            self.run_chunk()
        self.assertEqual(self.device.calls, [])

    def test_automatic_stage_requires_registered_sources(self):
        self.doc["entries"].append(self.entry("fast", perf=True))
        with self.assertRaisesRegex(q.QueueError, "preregistered stage2"):
            self.read()
        self.add_stage()
        self.assertEqual(self.run_chunk(only={"baseline"}), 0)
        self.doc["stage2"]["threshold"]["minFirstOpenGainSeconds"] = 0.25
        with self.assertRaisesRegex(q.QueueError, "Stage 2 thresholds"):
            self.run_chunk()

    def test_real_measure_receipt_parser_uses_all_six_focus_events(self):
        installed = self.root / "installed.zip"
        installed.write_bytes(b"fake")
        console = self.root / "measure.log"
        console.write_text("".join(f"150.333 RESULT trial={i} {key}={val}\n"
                                   for i in range(3) for key, val in [("open", 9 if i == 0 else 2), ("back", 1.5)]))
        helper = self.root / "roku-dev"
        helper.write_text(f"#!/bin/sh\necho 'roku-dev: console {console}; timeline {console}.timeline'\n")
        helper.chmod(0o755)
        device = q.Roku.__new__(q.Roku)
        device.folder, device.dev = self.run_dir, str(helper)
        item = {"zip": str(installed), "type": "measure"}
        got = device.run(item, q.time.monotonic() + 3)
        self.assertEqual([got[k] for k in q.METRICS], [9, 2, 1.5])
        console.write_text(console.read_text().split(" trial=2 back")[0])
        with self.assertRaisesRegex(q.QueueError, "Missing focus-checked trial"):
            device.run(item, q.time.monotonic() + 3)

    def test_deadline_terminates_process_group(self):
        with self.assertRaises(subprocess.TimeoutExpired):
            q.bounded([sys.executable, "-I", "-c", "import time; time.sleep(2)"], q.time.monotonic() + .02)

    def test_check_mode_needs_no_device_lock_network_or_credentials(self):
        self.read()
        with patch.object(sys, "argv", ["roku_queue.py", str(self.plan), "--check"]), patch.dict(os.environ, {}, clear=True):
            self.assertEqual(q.cli(), 0)
        self.assertFalse((self.run_dir / "results.jsonl").exists())


if __name__ == "__main__":
    unittest.main()
