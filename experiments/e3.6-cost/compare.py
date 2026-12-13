"""Check the saved E3.6 paired trials and baseline results without starting a worker."""
import hashlib
import json
import statistics
import sys
from pathlib import Path


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def load(file):
    return json.loads(file.read_bytes())


def check_contracts(root):
    results = {}
    for name, scenarios, count in [('v1', 32, 761), ('supplement', 17, 285), ('review', 14, 258)]:
        rows = [load(root / k / (name + '.json')) for k in ['control', 'catalog']]
        left, right = [row['cases'] for row in rows]
        for report in rows:
            cases = report['cases']
            require(len(cases) == scenarios, name)
            require(sum(r.get('matched', r.get('requests', 0)) for r in cases) == count, name)
            require(all(r.get('ok') is True or r.get('result') == 'pass' for r in cases), name)
        require([r['name'] for r in left] == [r['name'] for r in right], name)
        same = sum(1 for a, b in zip(left, right) if a.get('wireSHA256') and a['wireSHA256'] == b.get('wireSHA256'))
        results[name] = dict(scenarios=scenarios, matched=count, identicalScenarioRecords=left == right,
                             identicalWireDigests=same, availableWireDigests=sum('wireSHA256' in r for r in left))
    return results


def check_cost(path):
    summary = load(path / 'summary.json')
    raw = (path / 'samples.jsonl').read_bytes()
    require(hashlib.sha256(raw).hexdigest() == summary['records'], 'cost record digest')
    data = [json.loads(line) for line in raw.splitlines()]
    require(len(data) == summary['pairs'] == 30 and summary['calibration'] is False, 'rounds')
    require(sum(len(row['calls']) for row in data) == summary['calls'] == 770, 'counts')
    recomputed = []
    for kind in ['control', 'catalog']:
        for n in [1, 8, 32]:
            items = [r for r in data if r['kind'] == kind and r['n'] == n]
            require([r['round'] for r in items] == list(range(1, 6)), 'order')
            require(len({r['replyHash'] for r in data if r['n'] == n}) == 1, 'response identity')
            require(len({r['expiry']['replyHash'] for r in data if r['n'] == n}) == 1, 'retirement identity')
            labels = ['begin', 'put', 'seal', 'rebuild', 'read', 'search', 'receipt', 'hello', 'denied',
                      'advance', 'attach', 'coldRead']
            for item in items:
                require(item['expiry']['denials'] == n, 'scope was not retired')
                require(item['expiry']['pending'] == (n if kind == 'catalog' else None), 'cleanup count')
                require([r['label'] for r in item['calls']] == ['start'] + ['setup'] * (n-1) + labels, 'schedule')
                greeting = next(r for r in item['calls'] if r['label'] == 'hello')
                if kind == 'control':
                    require(greeting['fileBytes'] == 470 + (n-1)*334, 'control bytes')
                    require(greeting['flush'] == 2 and greeting['rename'] == 1, 'control operations')
            for label in ['start'] + labels:
                sample = [r for item in items for r in item['calls'] if r['label'] == label]
                fields = ('us', 'meterUs', 'metadata', 'catalogWal', 'identity', 'runBytes', 'runWal',
                          'fileBytes', 'flush', 'rename', 'commit', 'query')
                medians = {k: statistics.median(row[k] for row in sample) for k in fields}
                recomputed.append(dict(kind=kind, n=n, label=label, **medians))
    require(recomputed == summary['summary'], 'cost summary')
    return dict(alternatingPairs=15, matchedRequests=385, recomputedRows=len(recomputed),
                timedExchanges=2 * summary['calls'], expiryExchanges=sum(1+r['n'] for r in data))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('python -B compare.py PATH_TO_VERIFICATION_CATALOG')
    source = Path(sys.argv[1])
    print(json.dumps(dict(contracts=check_contracts(source), cost=check_cost(source / 'cost')), indent=2))
