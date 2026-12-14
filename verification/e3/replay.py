"""Collect E3 results from prebuilt local inputs. A required mismatch keeps the process red."""
import argparse
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
V1 = REPO / "conformance"
DRAFT = REPO / "proposals" / "e3.1"
ADAPTER = REPO / "adapters" / "typescript"
BUNDLE = REPO / "typescript" / "dist" / "engine.mjs"
PUBLICATION = HERE.parent / "publication"
PIN = json.loads((PUBLICATION / "pin.json").read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_coverage(name, data):
    """The protocol runners validate replies. Also require all scheduled work to have run."""
    if name in ("v1-control", "v1-adapter", "proposal-v1-adapter"):
        supplemental = name == "proposal-v1-adapter"
        expected = (17, 285) if supplemental else (32, 761)
        counts = (len(data["cases"]), sum(case["requests"] for case in data["cases"]))
        if counts != expected or data["summary"]["failed"]:
            return f"required {expected}, observed {counts} scenarios and requests"
        if name == "v1-control" and data["summary"]["detected"] != 13:
            return "missing frozen fault detections"
    if name == "proposal-control":
        counts = {p["profile"]: (p["scenarios"], p["requests"], p["failed"]) for p in data["profiles"]}
        if counts != {"v1": (17, 285, 0), "dense-all": (17, 285, 0)} or data["caught"] != 21:
            return "proposal calibration incomplete"


def collect(dest):
    for key, path in (("source", REPO / "typescript/engine.ts"),
                      ("lock", REPO / "typescript/package-lock.json"), ("engine", BUNDLE)):
        if sha(path) != PIN[key]:
            raise SystemExit(f"E3.2a pin mismatch for {path.name}. Verify the checkout and rebuild.")
    record = {**PIN, "adapter": {}, "runs": {}}
    for path in sorted(ADAPTER.glob("*.ts")):
        record["adapter"][path.name] = sha(path)
    failures = []

    def run(name, *args, optional=False):
        proc = subprocess.run(args, cwd=REPO, capture_output=True, timeout=240)
        (dest / (name + ".json")).write_bytes(proc.stdout)
        if proc.stderr:
            (dest / (name + ".stderr")).write_bytes(proc.stderr)
        result = {"exit": proc.returncode, "sha256": hashlib.sha256(proc.stdout).hexdigest()}
        try:
            data = json.loads(proc.stdout)
        except (ValueError, UnicodeError):
            result["error"] = "missing or invalid JSON report"
            failures.append(name)
            record["runs"][name] = result
            print(name, result["error"], "exit", proc.returncode, flush=True)
            return
        if isinstance(data, dict) and "summary" in data:
            result["summary"] = data["summary"]
            result["mismatches"] = [
                case for case in data["cases"] if case.get("ok") is False or case.get("result") == "fail"
            ]
        record["runs"][name] = result
        summary = result.get("summary", {})
        declined = (optional and proc.returncode == 2 and summary.get("result") == "unsupported"
                    and summary.get("profile") == "dense-all" and summary.get("requests") == 1)
        if proc.returncode == 0:
            error = check_coverage(name, data)
            if error:
                result["error"] = error
                failures.append(name)
                print(name, error, flush=True)
                return
        print(name, "unsupported" if declined else f"exit {proc.returncode}", flush=True)
        if proc.returncode != 0 and not declined:
            failures.append(name)

    node = "node"
    adapter = ADAPTER / "main.ts"
    run("manifest", node, V1 / "verify.mjs")
    run("proposal-manifest", node, DRAFT / "verify.mjs", "--snapshot", REPO)
    if failures:
        raise SystemExit("Input manifests failed. No implementation tests ran.")
    run("v1-control", node, V1 / "run.mjs", "--self-test")
    run("proposal-control", node, DRAFT / "run.mjs", "--self-test")
    run("engine-probe", node, HERE.parent / "backend-probe.mjs")
    run("v1-adapter", node, V1 / "run.mjs", "--node", adapter)
    run("proposal-v1-adapter", node, DRAFT / "run.mjs", "v1", "--node", adapter)
    run("proposal-dense-adapter", node, DRAFT / "run.mjs", "dense-all", "--node", adapter, optional=True)
    for kind, entry in (("control", V1 / "control.mjs"), ("adapter", adapter)):
        for script in ("spot", "open_stream"):
            run(f"{script}-{kind}", sys.executable, "-B", HERE / (script + ".py"), node, entry)
    run("stored-bytes", sys.executable, "-B", HERE / "store_check.py", node, adapter)
    run("publication-cuts", sys.executable, "-B", PUBLICATION / "cuts.py")
    record["failures"] = failures
    (dest / "summary.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf8")
    print("Required checks with differences:", ", ".join(failures) if failures else "none")
    return 1 if failures else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="new output directory, outside all inputs")
    opts = parser.parse_args()
    if opts.output:
        destination = opts.output.resolve()
        destination.mkdir(parents=True, exist_ok=False)
    else:
        parent = REPO / "results"
        parent.mkdir(exist_ok=True)
        destination = Path(tempfile.mkdtemp(dir=parent, prefix="e3-"))
    print(destination, flush=True)
    sys.exit(collect(destination))
