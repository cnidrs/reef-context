# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = []
# ///
# How to run: python -B clock.py ROOT ENTRY NEW_OUTPUT boundary|cuts
"""I-01/V-01. Real worker, literal replies, independent committed SQLite views."""
from base64 import b64encode
from hashlib import sha256
from itertools import count
import json
from pathlib import Path
import sys
from typing import Final

ROOT: Final = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(ROOT / "verification/e3.6b"))
from driver import Worker, decode, encoded, require, same
from views import native, reader, scope

type Value = str | int | None | list[Value] | dict[str, Value]
VECTOR: Final = decode(Path(__file__).with_name("boundary.json").read_bytes())
END: Final = VECTOR["expires"]
HIGH: Final = VECTOR["outsideISO"]
LAST: Final = VECTOR["lastLive"]
ARGV: Final = ["node", "--no-warnings", str(ROOT / sys.argv[2])]
OUT: Final = Path(sys.argv[3]).resolve()
OUT.mkdir()
IDS: Final = count(1)


def record(event: str, **fields: Value) -> None:
    with (OUT / "events.jsonl").open("ab") as stream:
        stream.write(encoded(dict(event=event, **fields)) + b"\n")


def request(op: str, at: int, **fields: Value) -> dict[str, Value]:
    label = str(fields.pop("label", "north"))
    if op != "hello":
        fields.setdefault("handle", label)
        fields["scope"] = scope(label)
    fields.setdefault("id", f"q{next(IDS)}")
    return dict(v=1, op=op, at=at, **fields)


def expect(worker: Worker, q: dict[str, Value], **response: Value) -> None:
    worker.exchange(q, dict(v=1, id=q["id"], **(response or {"ok": {}})))


def catalog(folder: Path, tick: int, names: tuple[str, ...]) -> None:
    with reader(folder / "reef-e36/catalog.db") as db:
        header = list(db.execute("SELECT tick,total FROM directory"))
        rows = list(db.execute("SELECT id,expires,status,cleanup FROM scopes ORDER BY id"))
    record("catalog", header=header, scopes=rows)
    same(header, [(tick, len(names))], "exact directory time")
    status = "retired" if tick == END else "active"
    same(rows, sorted((native(n), END, status, int(tick == END)) for n in names), "complete due set")


def publication(folder: Path, phase: str, generation: int, *, pending: bool = False, mixed: bool = False) -> list[Value]:
    with reader(folder / "reef-e36" / native("north") / "context.db") as db:
        state = list(db.execute("SELECT generation,state FROM state_b"))
        codes = list(db.execute("SELECT token,stream,start,end FROM codes_b JOIN refs_b USING(source,ord) ORDER BY token"))
        dates = list(db.execute("SELECT label,created_ts,accessed_ts,created_at FROM sources ORDER BY label"))
        chunks = list(db.execute("SELECT body FROM chunks ORDER BY rowid"))
        tri = list(db.execute("SELECT count(*) FROM chunks_tri"))
    view = [state, codes, dates, chunks, tri]
    record("publication", phase=phase, rows=view)
    tick = VECTOR["publications"][generation - 1]["at"]
    spans = [("K7", "pipe:00:0:out", 0, 2)]
    if mixed:
        spans.append(("READY7", "pipe:00:1:err", 0, 6))
    same(state, [(generation, "pending" if pending else "ready")], "published generation")
    same(codes, spans, "native code spans")
    same(dates, [(span[1], tick, tick, VECTOR["display"]) for span in spans], "numeric ticks vs display")
    same(chunks, [(span[0],) for span in spans], "ASCII index bodies")
    same(tri, [(len(spans),)], "trigram rows")
    return view


def seed(worker: Worker, name: str, *, mixed: bool = False, at: int = 1) -> None:
    plan = VECTOR["plan"] if not mixed else [dict(name="compile", required=True, pipes=["out", "err"])]
    expect(worker, request("begin", at, label=name, plan=plan, until=END, expires=END))
    original = VECTOR["original"]
    expect(worker, request("put", at, label=name, slot=0, pipe="out", start=0, bytes=original["bytes"]))
    expect(worker, request("seal", at, label=name, slot=0, pipe="out", length=2, sha256=original["sha256"]))


def cite(worker: Worker, name: str, tick: int, *, generation: int) -> None:
    original = VECTOR["original"]
    address = dict(slot=0, pipe="out", start=0, end=2)
    ref = dict(scope=scope(name), **address, sha256=original["sha256"])
    expect(worker, request("read", tick, label=name, **address), ok=original)
    hit = dict(status="complete", generation=generation, skipped=[], limited=False, hits=[ref])
    expect(worker, request("search", tick, label=name, mode="code", query="K7", take=1), ok=hit)
    preview = request("preview", tick, label=name, ref=ref)
    expect(worker, preview, ok=dict(ticket=preview["id"]))
    expect(worker, request("release", tick, label=name, ticket=preview["id"]), ok=original)
    expect(worker, request("release", tick, label=name, ticket=preview["id"]), error="preview")


def retired(worker: Worker) -> None:
    for name in ("north", "south"):
        expect(worker, request("attach", END, label=name, until=END), error="retired")
        expect(worker, request("begin", END, label=name, plan=VECTOR["plan"], until=END, expires=END), error="retired")
    catalog(OUT, END, ("north", "south"))


def boundary() -> None:
    """One legal q5 must publish generation two, even after the last ISO date."""
    first, second, third = VECTOR["publications"]
    with Worker(ARGV, OUT, record) as worker:
        seed(worker, "north")
        for item in (first, second):
            expect(worker, request("rebuild", item["at"]), ok=item["ok"])
            publication(OUT, "live", item["ok"]["generation"])
            catalog(OUT, item["at"], ("north",))
    with Worker(ARGV, OUT, record) as worker:
        expect(worker, request("receipt", HIGH), error="denied")
        expect(worker, request("attach", HIGH, until=END))
        expect(worker, request("receipt", HIGH), ok=VECTOR["afterRestart"])
        publication(OUT, "reopened", 2)
        cite(worker, "north", HIGH, generation=2)
        expect(worker, request("hello", VECTOR["lastISO"]), error="clock")
        catalog(OUT, HIGH, ("north",))
        expect(worker, request("rebuild", third["at"]), ok=third["ok"])
        publication(OUT, "last-live", 3)
        cite(worker, "north", LAST, generation=3)
        expect(worker, request("attach", LAST, handle="bad", until=LAST), error="invalid")
        seed(worker, "south", at=LAST)
        expect(worker, request("rebuild", LAST, label="south"), ok=dict(generation=1))
        cite(worker, "south", LAST, generation=1)
        catalog(OUT, LAST, ("north", "south"))
        expect(worker, request("receipt", END), error="retired")
        retired(worker)
    with Worker(ARGV, OUT, record) as worker:
        expect(worker, request("hello", LAST), error="clock")
        retired(worker)


def cut(edge: str) -> None:
    """A new ASCII token is visible only after the outer commit."""
    folder = OUT / edge
    folder.mkdir()
    record("case", edge=edge)
    published = edge == "rebuild-after"
    generation = 2 if published else 1

    def observe(phase: str) -> list[Value]:
        catalog(folder, HIGH, ("north",))
        return publication(folder, phase, generation, pending=not published, mixed=published)

    with Worker(ARGV, folder, record, edge) as worker:
        seed(worker, "north", mixed=True)
        at = VECTOR["lastISO"]
        expect(worker, request("rebuild", at), ok=dict(generation=1))
        data = b"READY7"
        expect(worker, request("put", at, pipe="err", slot=0, start=0, bytes=b64encode(data).decode()))
        expect(worker, request("seal", at, pipe="err", slot=0, length=6, sha256=sha256(data).hexdigest()))
        catalog(folder, at, ("north",))
        before = publication(folder, "before", 1, pending=True)
        q = request("rebuild", HIGH, id="interrupt")
        if edge == "rollback":
            worker.refuse(q, "E36_ROLLBACK")
        else:
            worker.cut(q, observe)
    after = observe("exited")
    if not published:
        same(after, before, "old publication retained")
    with Worker(ARGV, folder, record) as worker:
        expect(worker, request("receipt", HIGH), error="denied")
        expect(worker, request("attach", HIGH, until=END))
        same(observe("reopened"), after, "reopen without another rebuild")
        ref = dict(scope=scope("north"), slot=0, pipe="err", start=0, end=6, sha256=sha256(data).hexdigest())
        hit = dict(status="complete" if published else "pending", generation=generation,
                   hits=[ref] if published else [], limited=False, skipped=[])
        expect(worker, request("search", HIGH, mode="code", query="READY7", take=1), ok=hit)


if sys.argv[4] == "boundary":
    boundary()
else:
    require(sys.argv[4] == "cuts", "unknown schedule")
    for selected in ("rebuild-before", "rebuild-after", "rollback"):
        cut(selected)
require(Worker.current is None, "unjoined worker")
print("PASS", sys.argv[4])
