"""Direct E2.3 SQLite comparison after the adapter exits. Uses synthetic data only."""
import argparse
import json
from pathlib import Path
import sqlite3
import tempfile

from spot import Session, digest, encode, equal


def inspect(directory, raw, cut):
    paths = list(Path(directory).rglob("context.db"))
    equal(len(paths), 1, "one physical E2.3 database for this run")
    path = paths[0]
    before = digest(path.read_bytes())
    db = sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        db.execute("PRAGMA query_only=ON")
        equal(db.execute("PRAGMA quick_check").fetchall(), [("ok",)], "integrity after clean EOF")
        equal(db.execute("SELECT slot,exit,required FROM commands_b").fetchall(),
              [(0, 5, 1)], "required exit on disk")
        rows = db.execute("SELECT id,size,sha256 FROM capture_streams").fetchall()
        equal(len(rows), 1, "one captured stream")
        stream, length, seal = rows[0]
        equal((length, seal), (len(raw), digest(raw)), "sealed length and digest")
        parts = db.execute("SELECT pos,data FROM capture_parts WHERE id=? ORDER BY pos",
                           (stream,)).fetchall()
        equal(parts, [(0, raw[:cut]), (cut, raw[cut:])], "exact persisted parts")
        index = db.execute("SELECT state,generation FROM state_b").fetchall()
        equal(index, [("ready", 1)], "published index in the engine")
        refs = db.execute(
            "SELECT r.stream,r.start,r.end,r.sha256 FROM refs_b r "
            "JOIN codes_b c USING(source,ord) WHERE c.token=?", ("Q851",)).fetchall()
        offset = raw.index(b"Q851")
        equal(refs, [(stream, offset, offset + 4, seal)], "identifier span in SQLite")
    finally:
        db.close()
    equal(digest(path.read_bytes()), before, "read-only database inspection")
    return {"outcome": 5, "parts": len(parts), "length": length, "sha256": seal,
            "index": index[0], "span": [offset, offset + 4]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", nargs="+", help="executable and absolute adapter path")
    cmd = parser.parse_args().command
    raw = ("Harbor ⚓\r\n" + "log " * 1120 + "Q851 done\n").encode()
    cut = raw.index(b"Q851") + 2
    with tempfile.TemporaryDirectory(prefix="rcdb-") as root:
        s = Session(cmd, root)
        try:
            s.start()
            s.begin(("out",))
            s.put(raw[:cut])
            s.restart()
            s.put(raw[:cut])
            s.put(raw[cut:], cut)
            s.seal(raw)
            s.ask("outcome", slot=0, value=5)
            s.ask("close")
            s.ask("rebuild")
            ref = s.search("code", "Q851")["hits"][0]
            ticket = s.ask("preview", ref=ref)["ticket"]
            released = s.ask("release", ticket=ticket)
            equal(released["bytes"], encode(b"Q851"), "released exact bytes")
            s.stop()
            report = inspect(root, raw, cut)
            equal([ref["start"], ref["end"]], report["span"], "wire span equals stored span")
            equal(ref["sha256"], report["sha256"], "wire digest equals stored digest")
            print(json.dumps(report, indent=2))
        finally:
            s.stop(kill=True)


if __name__ == "__main__":
    main()
