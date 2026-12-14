"""Compare the saved OmO observations with a fresh, separately audited run."""
from pathlib import Path
from hashlib import sha256
import json
import sys


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def inventory(root):
    result = {}
    for line in (root / 'manifest.sha256').read_text(encoding='ascii').splitlines():
        expected, name = line.split('  ', 1)
        path = (root / name).resolve()
        if not path.is_relative_to(root) or name in result or digest(path) != expected:
            raise ValueError(name)
        result[name] = expected
    return result


def compare(a, b, key=''):
    if type(a) is not type(b):
        raise ValueError(key)
    if a == b:
        return 0
    if key == 'pid' and type(a) is int and min(a, b) > 0:
        return 1
    if isinstance(a, dict) and set(a) == set(b):
        return sum(compare(a[k], b[k], k) for k in a)
    if isinstance(a, list) and len(a) == len(b):
        return sum(compare(x, y) for x, y in zip(a, b))
    raise ValueError('unexpected difference at ' + key)


def main(candidate):
    saved = Path(__file__).resolve().parents[2] / 'verification' / 'recovery'
    left, right = inventory(saved), inventory(candidate)
    if set(left) != set(right) or left['cuts.jsonl'] != right['cuts.jsonl']:
        raise ValueError('different manifest inventory or interruption projections')
    differences = {}
    for name in left:
        if left[name] == right[name]:
            continue
        if not name.endswith('.json'):
            raise ValueError(name)
        changes = compare(json.loads((saved / name).read_bytes()), json.loads((candidate / name).read_bytes()))
        if not changes:
            raise ValueError('unexplained byte difference in ' + name)
        differences[name] = changes
    print(json.dumps(dict(builder=digest(saved / 'manifest.sha256'),
                          replay=digest(candidate / 'manifest.sha256'),
                          files=len(left), cuts=left['cuts.jsonl'],
                          identical=len(left)-len(differences), differingProcessIds=differences), indent=2))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('python -B compare.py NEW_AUDITED_RESULT_DIRECTORY')
    main(Path(sys.argv[1]).resolve())
