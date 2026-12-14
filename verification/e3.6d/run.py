"""E3.6d builder variant of E3.6b. Only the candidate entry and identities change."""
import argparse
from collections import Counter
import json
import platform
from pathlib import Path
import sqlite3
import subprocess
import sys
import traceback

from driver import Worker, decode, digest, encoded, require, same
from scenarios import Trial, recipes

HERE = Path(__file__).resolve().parent
CONTROL = '0a9b2ab0b4e8f0ebd7d9564c370eb45fd93dda57d4a45b91f0fb648c7e7bc4d3'
ENGINE = '7001af131749eac9f06b24392e4400416273e7a90b5191925c0129d2d5db63cb'
ENTRY = '6b1099b9e6d3f9a354417963fc75fdd890be84e249dc626899ab58f470294b37'
BASE = '2a42052868d2ae3a39f20c356b8b4929623b82e9'
PLAN = decode((HERE/'recipes.json').read_bytes())
FIELDS = dict(start='edge', request='request', reply='expected', cut='edge', refused='code')


def inventory_pin():
    path = HERE/'manifest.sha256'
    files = {p.relative_to(HERE).as_posix(): digest(p.read_bytes())
             for p in HERE.rglob('*') if p != path and p.is_file()}
    expected = ''.join(f'{files[k]}  {k}\n' for k in sorted(files))
    require(path.read_bytes() == expected.encode(), 'modified, missing or extra kit entries')
    return digest(path.read_bytes()), len(files)


def inputs(root, control):
    pins = decode((HERE/'pins.json').read_bytes())
    pins['typescript/dist/engine.mjs'] = CONTROL
    if not control:
        pins['typescript/dist-e36d/engine.mjs'] = ENGINE
        pins['experiments/e3.6d/main.mjs'] = ENTRY
        pins['experiments/e3.6d/run.mjs'] = '991a390462bc1a198fa04a832dc0174b9b4b9d6c029eae1e6fa770c07de9f42e'
    for path, sha in pins.items():
        same(digest((root/path).read_bytes()), sha, 'pin mismatch '+path)
    entry = root/('adapters/typescript/main.ts' if control else 'experiments/e3.6d/main.mjs')
    node = subprocess.check_output(['node', '-v'], timeout=10).decode().strip()
    require(node == 'v24.19.0' and sys.version_info[:2] == (3, 12), 'expected Node 24.19.0 and Python 3.12')
    info = dict(base=BASE, engine=CONTROL if control else ENGINE, entry=digest(entry.read_bytes()), node=node,
                python=platform.python_version(), sqlite=sqlite3.sqlite_version,
                role='original-control' if control else 'prototype')
    return info, ['node', str(entry)], decode((root/'conformance/profile.json').read_bytes())


def execute(out, name, recipe, args, argv, control, profile):
    cwd = out/name
    cwd.mkdir()
    path = out/(name+'.jsonl')
    counts = Counter()
    sequence = []
    result = dict(case=name, counts=counts)
    with path.open('xb') as file:
        def log(event, **kw):
            counts[event] += 1
            if event in FIELDS:
                sequence.append([event, kw[FIELDS[event]]])
            file.write(encoded(dict(event=event, **kw))+b'\n')
            file.flush()
        trial = Trial(argv, cwd, control, log, profile)
        try:
            recipe(trial, *args)
            require(Worker.current is None, 'unjoined worker')
            same(counts['request'], counts['reply']+counts['cut']+counts['refused'], 'exchange accounting')
            same(counts['start'], counts['exit'], 'worker accounting')
            same(counts['cut'], counts['kill'], 'kill accounting')
            same(counts['cut'], counts['held'], 'barrier accounting')
            declared = dict(Counter(x[0] for x in sequence), sha256=digest(encoded(sequence)))
            same(declared, PLAN[name], 'schedule differs from frozen plan')
            result['schedule'] = declared['sha256']
            result['pass'] = True
        except Exception as ex:
            result['pass'] = False
            reason = str(ex) if isinstance(ex, AssertionError) else type(ex).__name__
            frames = [Path(f.filename).name+'@'+str(f.lineno) for f in traceback.extract_tb(ex.__traceback__)]
            result.update(reason=reason, frames=frames)
            log('failure', reason=reason, frames=frames)
    result['sha256'] = digest(path.read_bytes())
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('project', type=Path)
    ap.add_argument('output', type=Path)
    ap.add_argument('--control', action='store_true', help='only shared schedules on unchanged TypeScript')
    a = ap.parse_args()
    root, out = a.project.resolve(), a.output.resolve()
    require(not out.is_relative_to(root) and not out.is_relative_to(HERE), 'use separate output')
    pin, _ = inventory_pin()
    info, argv, profile = inputs(root, a.control)
    same([n for n, _, _ in recipes(False)], list(PLAN), 'missing or reordered case')
    out.mkdir()
    results, counts = [], Counter()
    for name, recipe, args in recipes(a.control):
        require(Worker.current is None, 'previous worker unaccounted for')
        result = execute(out, name, recipe, args, argv, a.control, profile)
        results.append(result)
        counts.update(result['counts'])
        print(name, 'matched' if result['pass'] else 'FAILED '+result['reason'], flush=True)
    passed = sum(r['pass'] for r in results)
    summary = dict(**info, matched=passed, total=len(results), counts=counts, results=results)
    summary['kitManifest'] = pin
    same(inventory_pin()[0], pin, 'kit changed during run')
    (out/'summary.json').write_bytes((json.dumps(summary, indent=2)+'\n').encode())
    print(json.dumps({k: v for k, v in summary.items() if k != 'results'}))
    return int(passed != len(results))


if __name__ == '__main__':
    sys.exit(main())

