"""Characterize partial publication. Preserve the blocked request and continue to a sealed control."""
import argparse
import json
import tempfile

from spot import Session, digest, encode, equal


def run(command):
    raw = b"freshwater"
    prefix = b"still writing"
    result = {}
    with tempfile.TemporaryDirectory(prefix="rc-open-") as cwd:
        s = Session(command, cwd)
        try:
            s.start()
            s.begin()
            s.put(raw)
            s.seal(raw)
            s.put(prefix, pipe="err")
            s.restart()
            result["firstPublication"] = s.ask("rebuild", observe=True)
            result["partialSearch"] = s.search("literal", "water")
            result["receipt"] = s.ask("receipt")
            for pipe, data in [("out", raw), ("err", prefix)]:
                read = s.ask("read", slot=0, pipe=pipe, start=0, end=len(data))
                equal(read["bytes"], encode(data), pipe + " changed original bytes")
                equal(read["sha256"], digest(data), pipe + " changed digest")
            result["bothStreamsVerified"] = True
            s.seal(prefix, pipe="err")
            result["sealedPublication"] = s.ask("rebuild")
            r = result["sealedSearch"] = s.search("literal", "water")
            equal(r["status"], "complete", "sealed coverage")
            equal([h["start"] for h in r["hits"]], [5], "sealed witness")
            s.stop()
        finally:
            s.stop(kill=True)
    first = result["partialSearch"]
    result["contractMatched"] = (
        result["firstPublication"] == {"ok": {"generation": 1}}
        and first["status"] == "partial" and first["generation"] == 1
        and first["skipped"] == [dict(slot=0, pipe="err", reason="open")]
        and first["hits"] == result["sealedSearch"]["hits"]
        and result["sealedPublication"] == {"generation": 2}
    )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", nargs="+")
    result = run(parser.parse_args().command)
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["contractMatched"] else 1)
