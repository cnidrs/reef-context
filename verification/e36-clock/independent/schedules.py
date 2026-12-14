# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
# ─── How to run ───
# python -B schedules.py oracle
import json
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from probe import ENTRY, HIGH, L, LOG, M, OUT, PLAN, Wire, database, directory, log, publication, query, scope, session
from inputs import digest


def fresh(case: str) -> Path:
    path = OUT / case
    path.mkdir()
    print(case,flush=True)
    return path


def discriminate(entry: str, case: str, reason: str) -> None:
    path = fresh(case)
    with session(path,entry=entry,exit_reason=reason) as w:
        w.begin()
        w.seal(b"K7")
        w.at = L
        w.ask("rebuild",dict(generation=1))
        w.at = HIGH
        w.ask("rebuild",dict(generation=2),loss=bool(reason))
    if case == "reference":
        with session(path,entry=entry,exit_reason="Inconsistent [Error]: inconsistent adapter or engine state") as w:
            w.at = HIGH
            w.ask("attach",until=M,loss=True)
        return
    directory(path,HIGH,{"north":M})
    gen = 1 if reason else 2
    publication(database(path),L if reason else HIGH,gen)
    with session(path,entry=entry) as w:
        w.at = HIGH
        w.ask("receipt","denied")
        w.handle = "new"
        w.ask("attach",until=M)
        w.cite(b"K7",gen)
        w.at = L
        w.ask("hello","clock")
        if not reason:
            w.at = M-1
            w.ask("rebuild",dict(generation=3))
            w.cite(b"K7",3)
            publication(database(path),M-1,3)


def sweep() -> None:
    path = fresh("sweep")
    lifetimes = dict(north=M,south=M,a=HIGH,b=HIGH)
    with session(path) as w:
        w.at = 0
        for name, expiry in lifetimes.items():
            w.run = w.handle = name
            w.begin(expiry)
            w.seal(b"K7" if name != "south" else b"Q9 K7")
        w.run = w.handle = "south"
        w.ask("rebuild",dict(generation=1))
        stolen = w.preview(b"Q9 K7")
        w.handle = "short"
        w.ask("attach",until=HIGH)
        w.run = w.handle = "north"
        for gen,tick in enumerate([0,1,L-1,L,HIGH,M-1,M-1],1):
            w.at = tick
            if tick == HIGH:
                w.run,w.handle = "south","short"
                w.ask("rebuild","denied")
                directory(path,tick,lifetimes)
                w.handle = "south"
                w.cite(b"Q9 K7",1)
                w.run = w.handle = "north"
            w.ask("rebuild",dict(generation=gen))
            publication(database(path),tick,gen)
            assert query(database(path),"SELECT last_tick FROM state_b")==[(tick,)]
            directory(path,tick,lifetimes)
        w.cite(b"K7",7)
        w.handle = "zero"
        w.ask("attach","invalid",until=M-1)
    with session(path) as w:
        w.at = M-1
        w.run = w.handle = "south"
        w.ask("release","denied",ticket=stolen)
        w.ask("attach",until=M)
        w.ask("release","preview",ticket=stolen)
        w.cite(b"Q9 K7",1)
        live = w.preview(b"Q9 K7")
        w.at = M
        w.ask("release","retired",ticket=live)
        for n in lifetimes:
            w.run = w.handle = n
            w.ask("receipt","retired")
        directory(path,M,lifetimes)
    with session(path) as w:
        w.at = M-1
        w.ask("hello","clock")
        w.at = M
        for n in lifetimes:
            w.run = w.handle = n
            w.ask("attach","retired",until=M)
            w.ask("begin","retired",until=M,expires=M,plan=PLAN)
        directory(path,M,lifetimes)


def held(worker: Wire, op: str) -> None:
    marker = worker.path / "e36-held.json"
    deadline = time.monotonic()+10
    while not marker.exists():
        assert time.monotonic()<deadline and worker.child.poll() is None
        time.sleep(.01)
    assert json.loads(marker.read_bytes()) == dict(pid=worker.child.pid,id="cut",op=op,edge=worker.edge)
    assert worker.child.poll() is None
    log("held",edge=worker.edge,matched=True)


def replacement(edge: str) -> None:
    path = fresh(edge)
    file = database(path)
    lifetimes = dict(north=M,due=HIGH)
    committed = edge == "rebuild-after"
    gen = 2 if committed else 1
    tick = HIGH if committed else L
    with session(path) as w:
        w.run = w.handle = "due"
        w.begin(HIGH)
        w.run = w.handle = "north"
        w.begin(both=True)
        w.seal(b"K7")
        w.at = L
        w.ask("rebuild",dict(generation=1))
        w.seal(b"! READY7","err")
    publication(file,L,1,pending=True)
    inject = edge == "ignore-update"
    if inject:
        with closing(sqlite3.connect(file)) as db:
            db.execute("CREATE TRIGGER miss BEFORE UPDATE OF created_ts ON sources "
                       "WHEN NEW.label='pipe:00:1:err' BEGIN SELECT RAISE(IGNORE); END")
            db.commit()
    reason = {"rollback":"E36_ROLLBACK","ignore-update":"E36_INTERNAL"}.get(edge,"kill")
    with session(path,edge=None if inject else edge,exit_reason=reason) as w:
        w.at = L
        w.ask("attach",until=M)
        w.at = HIGH
        w.ask("rebuild",dict(generation=2),loss=True)
        if reason == "kill":
            held(w,"rebuild")
            directory(path,HIGH,lifetimes)
            publication(file,tick,gen,pending=not committed,mixed=committed)
    directory(path,HIGH,lifetimes)
    publication(file,tick,gen,pending=not committed,mixed=committed)
    with session(path) as w:
        w.at = L
        w.ask("hello","clock")
        w.at = HIGH
        w.ask("receipt","denied")
        w.ask("attach",until=M)
        hit = dict(scope=scope("north"),slot=0,pipe="err",start=2,end=8,sha256=digest(b"! READY7"))
        w.ask("search",dict(generation=gen,status="complete" if committed else "pending",limited=False,
                            skipped=[],hits=[hit] if committed else []),mode="code",query="READY7",take=1)
        publication(file,tick,gen,pending=not committed,mixed=committed)


def creating() -> None:
    path = fresh("creating-expiry")
    with session(path,edge="initialized",exit_reason="kill") as w:
        w.ask("begin",plan=PLAN,expires=HIGH,until=HIGH,loss=True)
        held(w,"begin")
    assert query(path/"reef-e36/catalog.db","SELECT status FROM scopes")==[("creating",)]
    with session(path) as w:
        w.at = HIGH
        w.ask("receipt","retired")
        directory(path,HIGH,dict(north=HIGH))


assert __debug__ and not LOG.exists()
OUT.mkdir()
discriminate("adapters/typescript/main.ts","reference","RangeError: Invalid time value")
discriminate("experiments/e3.6a/main.mjs","frozen","E36_INTERNAL")
discriminate(ENTRY,"candidate","")
sweep()
for point in ("rebuild-before","rebuild-after","rollback","ignore-update"):
    replacement(point)
creating()
print("PASS independent probes")
