# /// script
# requires-python = ">=3.13"
# dependencies = []
# ///
# ─── How to run ───
# uv run --offline inputs.py original.zip prior.zip builder.zip
import hashlib
import json
import sys
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
PINS = (
    ("a", "", "89352418179b415e82e2b0eea6dd38dcd838e2fb1a3dc6bc778d19fb771e6a02"),
    ("c", "report/", "c6dea443247743c5a9e5badcb4121ad6662e52a2ab16abf855c7eb35e0ca6562"),
    ("d", "delivery/", "0f4aa9cab3794e0379e309c97b5da23e3bed7819a571b50da261f1fa6db5e664"),
)


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def inventory(data: bytes) -> dict[str, str]:
    rows = [line.split(maxsplit=1) for line in data.decode("utf-8-sig").splitlines() if line]
    entries = {name: key.lower() for key, name in rows}
    assert len(entries) == len(rows)
    return entries


def main() -> None:
    assert __debug__
    results = {}
    for path, (label, prefix, pin) in zip(sys.argv[1:], PINS, strict=True):
        assert digest(Path(path).read_bytes()) == pin
        with ZipFile(path) as archive:
            files = [x for x in archive.namelist() if not x.endswith("/")]
            assert len(set(x.casefold() for x in files)) == len(files)
            manifest = archive.read(prefix + "SHA256SUMS")
            listed = inventory(manifest)
            assert set(files) == {prefix + f for f in listed} | {prefix + "SHA256SUMS"}
            for name in files:
                assert not set(name).intersection(":\\") and not name.startswith("/")
                assert not {"..", ".", ""}.intersection(name.split("/"))
            for f, expected in listed.items():
                assert digest(archive.read(prefix + f)) == expected, f
            if label == "d":
                assert digest(manifest) == "e2f4918ef2f7600eae29984fc42ffdd04b57a09714a4221191794a6761127669"
                assert listed["candidate.sha256"] == "654fd2ab70e9d29652c7cc9be57e38b35247ad74588654203c2a44b4b9b42f97"
                assert listed["overlay/verification/e3.6d/manifest.sha256"] == "589243f906df25d71d85a237156fdaed061d1c9d48a8a60663d3fff5f1aed6d6"
            results[label] = dict(archive=pin, manifest=digest(manifest), covered=len(listed))
            print(label, results[label])
            target = ROOT.parent / label
            target.mkdir()
            archive.extractall(target, files)
    (ROOT / "inputs.json").write_text(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
