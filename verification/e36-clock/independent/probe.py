# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
# ─── How to run ───
# python -B schedules.py NEW_NAME
"""Contract oracle, separate transport, clean synthetic stores. No builder imports."""
import base64
import json
import os
import sqlite3
import subprocess
import sys
import threading
from collections.abc import Iterator
from contextlib import closing, contextmanager
from itertools import count
from pathlib import Path

from inputs import ROOT, digest

type Value = int | str | None | list[Value] | dict[str, Value]
type Row = dict[str, Value]
SRC = ROOT.parent / "s/target/reef-context"
OUT = ROOT.parent / sys.argv[1]
LOG = ROOT / (OUT.name + ".jsonl")
L = 8640000000000000
M = 9007199254740991
HIGH = L + 1
ISO = {0: "1970-01-01T00:00:00.000Z", 1: "1970-01-01T00:00:00.001Z",
       L-1: "+275760-09-12T23:59:59.999Z", L: "+275760-09-13T00:00:00.000Z"}
IDS = count(1)
PLAN = [dict(name="compile", required=True, pipes=["out"])]
ENTRY = "experiments/e3.6d/main.mjs"


def log(event: str, **fields: Value) -> None:
    with LOG.open("a", encoding="utf8") as stream:
        print(json.dumps(dict(event=event, **fields)), file=stream)


def scope(run: str) -> Row:
    return dict(principal="p", project="e36e", run=run, visit="v", revision="x")


def ref(run: str, data: bytes) -> Row:
    offset = data.index(b"K7")
    return dict(scope=scope(run), slot=0, pipe="out", start=offset, end=offset+2, sha256=digest(data))


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def unique(items: list[tuple[str, Value]]) -> Row:
    assert len(dict(items)) == len(items)
    return dict(items)


class Wire:
    def __init__(self, path: Path, entry: str, edge: str | None):
        self.path, self.edge = path, edge
        self.at = 1
        self.run, self.handle = "north", "old"
        env = {k:v for k,v in os.environ.items() if k.upper() in ("SYSTEMROOT","PATH")}
        if edge:
            env["REEF_E36_HOOK"] = json.dumps(dict(id="cut", edge=edge))
        self.child = subprocess.Popen(["node","--no-warnings",str(SRC/entry)], cwd=path, env=env,
                                      stdin=-1, stdout=-1, stderr=-1)
        self.timer = threading.Timer(30, self.child.kill)
        self.timer.start()
        log("start", case=path.name, entry=entry, hook=edge)

    def ask(self, op: str, want: Value = None, *, loss: bool = False, **fields: Value) -> str:
        key = "cut" if loss and self.edge else f"e{next(IDS)}"
        if op != "hello":
            fields.update(scope=scope(self.run),handle=self.handle)
        request = dict(v=1,id=key,at=self.at,op=op,**fields)
        if op == "preview" and want is None:
            want = dict(ticket=key)
        body = dict(error=want) if isinstance(want,str) else dict(ok=want or {})
        expected = dict(v=1,id=key,**body)
        log("send", request=request, expected=expected, interruption=loss)
        assert self.child.stdin and self.child.stdout
        self.child.stdin.write(json.dumps(request,separators=(",",":")).encode()+b"\n")
        self.child.stdin.flush()
        if not loss:
            frame = self.child.stdout.readline(16385)
            log("frame", raw=b64(frame))
            assert len(frame)<=16384 and frame.endswith(b"\n") and b"\r" not in frame
            actual = json.loads(frame.decode("utf8"),object_pairs_hook=unique)
            assert json.dumps(actual,sort_keys=True)==json.dumps(expected,sort_keys=True), (request,actual,expected)
        return key

    def finish(self, expected: str) -> None:
        p = self.child
        if expected == "kill":
            assert p.poll() is None
            p.kill()
        if expected:
            p.wait(timeout=10)
        extra, err = p.communicate(timeout=10)
        self.timer.cancel()
        diagnostic = [s for s in err.decode().splitlines() if s.startswith(("E36_", "RangeError:", "Inconsistent "))]
        log("exit", status=p.returncode, extra=len(extra), diagnostics=diagnostic, stderrHash=digest(err))
        assert not extra and p.returncode == int(bool(expected))
        if expected in ("kill",""):
            assert not err
        else:
            assert diagnostic == [expected], diagnostic

    def begin(self, expiry: int = M, *, both: bool = False) -> None:
        plan = [dict(name="compile",required=True,pipes=["out","err"])] if both else PLAN
        self.ask("begin",plan=plan,expires=expiry,until=expiry)

    def seal(self, data: bytes, pipe: str = "out") -> None:
        self.ask("put",slot=0,pipe=pipe,start=0,bytes=b64(data))
        self.ask("seal",slot=0,pipe=pipe,length=len(data),sha256=digest(data))

    def cite(self, data: bytes, generation: int) -> None:
        meta = dict(state="sealed",length=len(data),sha256=digest(data))
        self.ask("receipt",dict(plan=PLAN,values=[None],closed=False,workload="unknown",evidence="sealed",
                                sources=[dict(slot=0,pipe="out",**meta)],generation=generation,index="ready"))
        self.ask("read",dict(**meta,bytes=b64(data)),slot=0,pipe="out",start=0,end=len(data))
        hit = ref(self.run,data)
        self.ask("search",dict(generation=generation,status="complete",skipped=[],hits=[hit],limited=False),
                 mode="code",query="K7",take=2)
        ticket = self.preview(data)
        self.ask("release",dict(**meta,bytes=b64(b"K7")),ticket=ticket)
        self.ask("release","preview",ticket=ticket)

    def preview(self, data: bytes) -> str:
        return self.ask("preview",ref=ref(self.run,data))


@contextmanager
def session(path: Path, *, entry: str = ENTRY, edge: str | None = None, exit_reason: str = "") -> Iterator[Wire]:
    client = Wire(path,entry,edge)
    try:
        yield client
        client.finish(exit_reason)
    finally:
        client.timer.cancel()
        if client.child.poll() is None:
            client.child.kill()
            client.child.communicate(timeout=5)


def database(folder: Path, run: str = "north") -> Path:
    key = digest(json.dumps(["p","e36e",run,"v.x",1], separators=(",",":")).encode())
    return folder / "reef-e36" / key / "context.db"


def query(file: Path, sql: str) -> list[tuple[int | str, ...]]:
    with closing(sqlite3.connect(file.as_uri()+"?mode=ro",uri=True,timeout=2)) as db:
        return list(db.execute(sql))


def directory(path: Path, tick: int, scopes: dict[str,int]) -> None:
    file = path/"reef-e36/catalog.db"
    rows = query(file,"SELECT scope,expires,status,cleanup FROM scopes")
    header = query(file,"SELECT tick,total FROM directory")
    log("directory",header=header,rows=rows)
    assert header == [(tick,len(scopes))]
    assert sorted(rows) == sorted((json.dumps(scope(n),separators=(",",":")),expiry,
                                   "retired" if expiry<=tick else "active",int(expiry<=tick))
                                  for n,expiry in scopes.items())


def publication(file: Path, tick: int, gen: int, *, pending: bool=False, mixed: bool=False) -> None:
    dates = query(file,"SELECT label,created_ts,accessed_ts,created_at,typeof(created_ts),typeof(accessed_ts) FROM sources ORDER BY label")
    state = query(file,"SELECT generation,state,last_tick FROM state_b")
    codes = query(file,"SELECT token,stream,start,end,sha256 FROM codes_b JOIN refs_b USING(source,ord) ORDER BY token")
    chunks = query(file,"SELECT body FROM chunks ORDER BY rowid")
    tri = query(file,"SELECT count(*) FROM chunks_tri")
    log("publication",dates=dates,state=state,codes=codes,chunks=chunks,trigrams=tri)
    assert state[0][:2] == (gen,"pending" if pending else "ready") and len(state)==1
    pipes = ["pipe:00:0:out"] + (["pipe:00:1:err"] if mixed else [])
    assert dates == [(p,tick,tick,ISO[min(tick,L)],"integer","integer") for p in pipes]
    expected = [("K7",pipes[0],0,2,digest(b"K7"))]
    if mixed:
        expected.append(("READY7",pipes[1],2,8,digest(b"! READY7")))
    assert codes == expected and tri == [(len(pipes),)]
    assert chunks == [("K7",)] + ([("! READY7",)] if mixed else [])


