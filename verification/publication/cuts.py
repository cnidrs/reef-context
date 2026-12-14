"""Observe the actual SQLite publication boundary in synthetic adapter processes."""
import argparse
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "e3"))
from spot import Session, SCOPE, digest, equal  # noqa: E402

ADAPTER = HERE.parents[1] / "adapters" / "typescript" / "main.ts"
OUT, ERR = b"ocean Q915", b"tidal R812"


def read_snapshot(root, sealed):
    paths = list(root.glob("*/context.db"))
    equal(len(paths), 1, "expected one scope")
    # A WAL reader must see committed frames. Do not pass immutable=1 here.
    db = sqlite3.connect(paths[0].as_uri() + "?mode=ro", uri=True, timeout=3)
    try:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        equal(db.execute("PRAGMA quick_check").fetchall(), [("ok",)], "quick_check")
        generation, state, skipped = db.execute("SELECT generation,state,skipped FROM state_b").fetchone()
        rows = db.execute("SELECT s.id,s.size,s.sha256,p.pos,p.data FROM capture_streams s "
                          "JOIN capture_parts p ON s.id=p.id ORDER BY s.id").fetchall()
        equal([(name.split(':')[-1], size, sha, pos, data) for name, size, sha, pos, data in rows],
              [('out', len(OUT), digest(OUT), 0, OUT),
               ('err', len(ERR), digest(ERR) if sealed else None, 0, ERR)], "exact capture and seal state")
        refs = db.execute("SELECT token,start,end,sha256 FROM codes_b JOIN refs_b USING(source,ord) "
                          "ORDER BY token").fetchall()
        expect = [('Q915', 6, 10, digest(OUT))]
        if generation == 2 and sealed:
            expect.append(('R812', 6, 10, digest(ERR)))
        equal(refs, expect, "only committed and eligible source references are visible")
        return dict(generation=generation, state=state, skipped=skipped, codes=[r[0] for r in refs])
    finally:
        db.close()


def measure(folder, mode, edge):
    sealed = mode == "sealed"
    root = folder / 'reef-v1'
    (folder / "pause-at").write_text(edge, encoding="ascii")
    s = Session(["node", "--import", (HERE / "pause.mjs").as_uri(), str(ADAPTER)], folder)
    s.start()
    try:
        s.begin()
        s.put(OUT)
        s.seal(OUT)
        if mode == "repeat":
            s.put(ERR, pipe="err")
        equal(s.ask("rebuild"), {"generation": 1}, "first publication")
        if mode != "repeat":
            s.put(ERR, pipe="err")
        if sealed:
            s.seal(ERR, pipe="err")
        state = "ready" if mode == "repeat" else "pending"
        prior = read_snapshot(root, sealed)
        equal(prior, dict(generation=1, state=state, skipped=int(mode == "repeat"), codes=["Q915"]),
              "prior generation")
        previous = (root / "wire.json").read_bytes()
        envelope = json.loads(previous)
        equal(digest(envelope["body"].encode()), envelope["sha256"], "prior checksum")
        equal([r["generation"] for r in json.loads(envelope["body"])["rows"].values()], [1],
              "adapter generation")
        frame = dict(v=1, id="inflight", op="rebuild", scope=SCOPE, handle=s.handle, at=s.at)
        s.process.stdin.write(json.dumps(frame).encode() + b"\n")
        s.process.stdin.flush()
        deadline = time.monotonic() + 10
        while True:
            try:
                inside = json.loads((folder / "observed.json").read_bytes())
                break
            except (FileNotFoundError, json.JSONDecodeError, PermissionError):
                if s.process.poll() is not None or time.monotonic() >= deadline:
                    raise AssertionError("did not witness the requested SQLite commit boundary")
                time.sleep(.01)
        next_state = dict(generation=2, state="ready", skipped=int(not sealed))
        codes = ["Q915", "R812"] if sealed else ["Q915"]
        equal(inside, dict(edge=edge, row=next_state, codes=codes, inTransaction=edge == "before"),
              "writer must have built the next index")
        visible = prior if edge == "before" else dict(**next_state, codes=codes)
        equal(read_snapshot(root, sealed), visible, "outside reader at barrier")
        equal(s.process.poll(), None, "writer stopped before external termination")
        s.process.kill()
        if s.process.wait(timeout=10) == 0:
            raise AssertionError("writer exited successfully before interruption")
        equal(s.process.stdout.read(), b"", "unexpected reply")
    finally:
        s.stop(kill=True)
    equal(read_snapshot(root, sealed), visible, "outside reader after forced exit")
    # This is deliberately stronger than a failed reopen. Require a matching pending record.
    for _ in range(2):
        equal((root / "wire.next").read_bytes(), b"pending", "durable in-flight indicator")
        equal((root / "wire.json").read_bytes(), previous, "unacknowledged metadata change")
        proc = subprocess.run(["node", str(ADAPTER)], cwd=folder, timeout=10, capture_output=True,
                              input=b'{"v":1,"id":"cold","at":20,"op":"hello"}\n')
        equal((proc.returncode, proc.stdout), (1, b""), "ambiguous reopen must refuse")
        if b"inconsistent adapter or engine state" not in proc.stderr:
            raise AssertionError("unrelated error during reopen")
    equal((root / "wire.next").read_bytes(), b"pending", "marker remains after refusal")
    equal((root / "wire.json").read_bytes(), previous, "reopen changed metadata")
    equal(read_snapshot(root, sealed), visible, "reopen modified engine state")
    return dict(mode=mode, edge=edge, prior=prior, writer=inside, visible=visible,
                forcedExit=True, reply=False, bytesVerified=True, metadataGeneration=1, refusals=2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sealed-only", action="store_true", help="calibration on the original engine")
    args = parser.parse_args()
    results = []
    for mode in (["sealed"] if args.sealed_only else ["sealed", "mixed", "repeat"]):
        for edge in ["before", "after"]:
            with tempfile.TemporaryDirectory(prefix="rcpub-") as name:
                results.append(measure(Path(name), mode, edge))
    print(json.dumps({"engine": digest((HERE.parents[1] / "typescript/dist/engine.mjs").read_bytes()),
                      "cuts": results}, indent=2))
