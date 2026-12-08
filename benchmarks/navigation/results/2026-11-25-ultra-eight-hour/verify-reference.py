"""Re-extract the frozen reference launches from the retained raw Perfetto traces."""

import argparse
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
from subprocess import check_output
import sys

HERE = Path(__file__).resolve().parent
NAVIGATION = HERE.parents[1]
sys.path.insert(0, str(NAVIGATION))


def load_solid_verifier(source):
    spec = importlib.util.spec_from_file_location("solid_report", source)
    verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(verifier)
    verifier.HERE = NAVIGATION
    return verifier


def verify_reference(history, processor, source):
    verifier = load_solid_verifier(source)
    frozen = verifier.read_json(HERE / "frozen-inputs.json")
    for asset in frozen["artifacts"].values():
        path = history / asset["file"]
        assert verifier.digest(path) == asset["sha256"], f"archive changed: {path.name}"
        assert path.stat().st_size == asset["bytes"], f"archive length changed: {path.name}"

    prior = history / "ultra-navigation-parity"
    route = verifier.frozen_route()
    result = {
        "sourceToolSha256": verifier.digest(source),
        "traceProcessorSha256": verifier.digest(processor),
        "shelf": [],
        "holdout": [],
    }
    for launch in sorted(prior.glob("exact-shelf-reference-0*/journey")):
        replay = verifier.read_json(launch / "replay/summary.json")
        renderer = replay["mode"]
        artifact = frozen["artifacts"]["shelf" + renderer.capitalize()]["sha256"]
        configuration = verifier.configuration(replay, renderer, artifact, route)
        verifier.verify_settled(launch, route)
        result["shelf"].append({
            "launch": launch.parent.name, "traceSha256": verifier.verify_trace(launch, processor),
            "zipSha256": artifact, **configuration,
        })

    for launch in sorted(prior.glob("exact-holdout-reference-0*/journey")):
        trace = launch / "device.perfetto-trace"
        for query, table in (("trace-quality.sql", "trace-stats.csv"),
                             ("attribution.sql", "attribution.csv")):
            regenerated = check_output([str(processor), "-q", str(NAVIGATION / query), str(trace)])
            assert sha256(regenerated).hexdigest() == verifier.digest(launch / table), (launch, table)
        replay = verifier.read_json(launch / "replay/summary.json")
        renderer = launch.parent.name.rsplit("-", 1)[-1]
        artifact = frozen["artifacts"]["holdout" + renderer.capitalize()]["sha256"]
        assert replay["pass"] and replay["timed"] and replay["sha256"] == artifact
        result["holdout"].append({
            "launch": launch.parent.name, "traceSha256": verifier.digest(trace), "zipSha256": artifact,
        })
    assert len(result["shelf"]) == len(result["holdout"]) == 4, "missing retained raw launches"
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original_local", type=Path)
    parser.add_argument("trace_processor", type=lambda path: Path(path).resolve())
    parser.add_argument("solid_verifier", type=Path)
    args = parser.parse_args()
    print(json.dumps(verify_reference(args.original_local, args.trace_processor, args.solid_verifier), indent=2))
