"""Independent, synthetic v1 spot checks for any trusted stdio backend. Python 3.10+."""
import argparse
import base64
import hashlib
import json
import subprocess
import sys
import tempfile
import threading

SCOPE = dict(principal="test-editor", project="harbor", visit="delta", run="repair", revision="n7")
COMMAND = dict(name="verify", required=True, pipes=["out", "err"])


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(data):
    return base64.b64encode(data).decode("ascii")


def equal(actual, expected, message):
    if actual != expected:
        raise AssertionError(message)


class Session:
    """Each scenario uses an independent directory. Only a restart reuses it."""

    def __init__(self, command, cwd):
        self.command, self.cwd, self.process = command, cwd, None
        self.calls = self.restarts = self.largest = 0
        self.handle, self.at = "first", 10

    def start(self):
        self.process = subprocess.Popen(self.command, cwd=self.cwd, stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.timer = threading.Timer(40, self.process.kill)
        self.timer.daemon = True
        self.timer.start()

    def stop(self, kill=False):
        p = self.process
        if p is None:
            return
        try:
            if kill and p.poll() is None:
                p.kill()
            p.stdin.close()
            rc = p.wait(timeout=10)
            if not kill:
                equal(rc, 0, "nonzero EOF exit")
                equal(p.stdout.read(1), b"", "unexpected extra reply")
        finally:
            self.timer.cancel()
            if p.poll() is None:
                p.kill()
                p.wait(timeout=10)
            p.stdout.close()
            self.process = None

    def restart(self):
        self.stop(kill=True)
        self.restarts += 1
        self.handle, self.at = "fresh", self.at + 1
        self.start()
        self.ask("attach", until=70)

    def ask(self, op, *, handle=None, error=None, observe=False, **fields):
        self.calls += 1
        ident = "spot_" + str(self.calls)
        req = dict(v=1, id=ident, at=self.at, op=op, scope=SCOPE,
                   handle=handle or self.handle, **fields)
        wire = json.dumps(req, separators=(",", ":"), ensure_ascii=False).encode() + b"\n"
        if len(wire) > 98304:
            raise AssertionError("client request too large")
        self.process.stdin.write(wire)
        self.process.stdin.flush()
        line = self.process.stdout.readline(16385)
        if not line.endswith(b"\n") or b"\r" in line or len(line) > 16384:
            raise AssertionError(op + " framing or missing reply")
        self.largest = max(self.largest, len(line))
        r = json.loads(line.decode("utf8"))
        equal((r.get("v"), r.get("id")), (1, ident), op + " correlation")
        if observe:
            return {k: v for k, v in r.items() if k not in ("id", "v")}
        if error is not None:
            equal(r, dict(v=1, id=ident, error=error), op + " expected " + error)
            return
        equal(set(r), {"v", "id", "ok"}, op + " unexpected error " + str(r.get("error"))[:40])
        return r["ok"]

    def begin(self, pipes=("out", "err")):
        self.ask("begin", plan=[dict(COMMAND, pipes=list(pipes))], until=60, expires=100)

    def put(self, data, start=0, pipe="out", **kwargs):
        self.ask("put", slot=0, pipe=pipe, start=start, bytes=encode(data), **kwargs)

    def seal(self, data, pipe="out"):
        self.ask("seal", slot=0, pipe=pipe, length=len(data), sha256=digest(data))

    def search(self, mode, query, take=5):
        return self.ask("search", mode=mode, query=query, take=take)


def close_before_capture(s):
    s.begin()
    s.ask("outcome", slot=0, value=0)
    s.ask("close")
    s.restart()
    r = s.ask("receipt")
    equal((r["workload"], r["closed"], r["evidence"]), ("passed", True, "missing"),
          "successful execution separated from capture")
    s.put(b"after")
    s.seal(b"after")
    s.seal(b"", "err")
    equal(s.ask("receipt")["evidence"], "sealed", "capture after command closure")


def prefix_across_loss(s):
    s.begin(("out",))
    one, two = b"a\r\n\xf0\x9f", b"\x8c\x8a\x00last"
    s.put(one)
    s.restart()
    s.put(one)
    s.put(b"oops!", error="conflict")
    prefix = s.ask("read", slot=0, pipe="out", start=1, end=len(one))
    equal(prefix, dict(state="open", length=len(one), sha256=digest(one), bytes=encode(one[1:])),
          "prefix metadata and split UTF-8 after restart")
    s.put(two, len(one))
    s.seal(one + two)
    s.ask("rebuild")
    equal(s.search("literal", "last")["skipped"], [dict(slot=0, pipe="out", reason="format")],
          "binary exclusion")
    raw = s.ask("read", slot=0, pipe="out", start=0, end=len(one+two))
    equal(raw["bytes"], encode(one + two), "original bytes after binary exclusion")


def codes_at_unicode_edges(s):
    s.begin(("out",))
    data = "牛G4λ G40 G4_T G4".encode()
    s.put(data)
    s.seal(data)
    s.ask("rebuild")
    result = s.search("code", "G4")
    equal(result["status"], "complete", "code result coverage")
    equal([h["start"] for h in result["hits"]], [3, len(data) - 2], "ASCII token boundaries")
    for ref in result["hits"]:
        equal(ref["sha256"], digest(data), "full source digest")
        equal(data[ref["start"]:ref["end"]], b"G4", "original offset")


def overlap_at_part_boundary(s):
    s.begin(("out",))
    data = b"#" * 65534 + b"aaaa"
    s.put(data[:65536])
    s.put(data[65536:], 65536)
    s.seal(data)
    s.ask("rebuild")
    r = s.search("literal", "aa", 2)
    equal((r["status"], r["limited"], [h["start"] for h in r["hits"]]),
          ("partial", True, [65534, 65535]), "bounded overlapping results")
    r = s.search("literal", "aa")
    equal([h["start"] for h in r["hits"]], [65534, 65535, 65536], "overlap across part cut")


def dense_source(s):
    s.begin()
    data = b"B9 " * 65537
    for i in range(0, len(data), 65536):
        s.put(data[i:i + 65536], i)
    s.seal(data)
    s.put(b"B9 here", pipe="err")
    s.seal(b"B9 here", "err")
    s.ask("rebuild")
    s.restart()
    r = s.search("code", "B9", 1)
    equal(r["skipped"], [dict(slot=0, pipe="out", reason="density")], "v1 density disposition")
    equal((r["status"], r["limited"], [h["pipe"] for h in r["hits"]]),
          ("partial", False, ["err"]), "unaffected pipe")
    r = s.search("literal", "B9 ", 1)
    equal((r["skipped"], r["limited"], r["hits"][0]["pipe"]), ([], True, "out"),
          "dense source literal coverage")


def two_leases(s):
    s.begin(("out",))
    data = b"recall"
    s.put(data)
    s.seal(data)
    s.ask("attach", handle="peer", until=50)
    ref = dict(scope=SCOPE, slot=0, pipe="out", start=1, end=4, sha256=digest(data))
    ticket = s.ask("preview", handle="peer", ref=ref)["ticket"]
    s.ask("renew", until=85)
    equal(s.ask("release", handle="peer", ticket=ticket)["bytes"], encode(b"eca"),
          "renewal must preserve peer ticket")
    second = s.ask("preview", handle="peer", ref=ref)["ticket"]
    s.ask("revoke")
    s.ask("release", handle="peer", ticket=second, error="denied")
    s.ask("attach", handle="third", until=75)
    s.ask("release", handle="third", ticket=second, error="preview")
    new = s.ask("preview", handle="third", ref=ref)["ticket"]
    s.ask("rebuild", handle="third")
    s.ask("release", handle="third", ticket=new, error="preview")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", nargs="+", help="executable and absolute adapter path")
    command = parser.parse_args().command
    rows = []
    for check in (close_before_capture, prefix_across_loss, codes_at_unicode_edges,
                  overlap_at_part_boundary, dense_source, two_leases):
        with tempfile.TemporaryDirectory(prefix="rcv-") as cwd:
            s = Session(command, cwd)
            row = {"case": check.__name__}
            try:
                s.start()
                check(s)
                s.stop()
                row["pass"] = True
            except Exception as exc:
                row.update({"pass": False, "detail": str(exc)[:160]})
            finally:
                s.stop(kill=True)
            row.update(requests=s.calls, restarts=s.restarts, peak_reply_bytes=s.largest)
            rows.append(row)
    print(json.dumps(rows, indent=2))
    return 0 if all(row["pass"] for row in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
