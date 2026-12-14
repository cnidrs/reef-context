"""Check the kit's byte inventory and optionally audit a run's transcripts offline."""
import argparse
import base64
from collections import Counter
from pathlib import Path
import re
from driver import decode, digest, encoded, require, same, refusal, reply, witness
from run import HERE, PLAN, FIELDS, BASE, ENGINE, ENTRY, CONTROL, inventory_pin
from scenarios import recipes


def package(pin=None):
    value, count = inventory_pin()
    if pin:
        same(value, pin.lower(), 'kit manifest hash')
    same(list(PLAN), [k for k, _, _ in recipes(False)], 'schedule inventory')
    print('kit', value, count, 'files', len(PLAN), 'recipes')
    return value


def binary(data):
    return base64.b64decode(data, validate=True)


def audit(root, pin):
    report = decode((root/'summary.json').read_bytes())
    control = report['role'] == 'original-control'
    entry = decode((HERE/'pins.json').read_bytes())['adapters/typescript/main.ts'] if control else ENTRY
    for key, val in dict(kitManifest=pin, base=BASE, engine=CONTROL if control else ENGINE,
                         entry=entry, node='v24.19.0').items():
        same(report[key], val, key)
    require(report['role'] in ('original-control', 'prototype'), 'role')
    names = [n for n, _, _ in recipes(report['role'] == 'original-control')]
    same([r['case'] for r in report['results']], names, 'case list')
    total = Counter()
    for row in report['results']:
        name = row['case']
        data = (root/(name+'.jsonl')).read_bytes()
        same(digest(data), row['sha256'], name+' transcript digest')
        require(data.endswith(b'\n'), 'truncated log')
        events = [decode(line) for line in data.splitlines()]
        counts = Counter(e['event'] for e in events)
        same(counts, row['counts'], name+' counts')
        total.update(counts)
        require(row['pass'] is True, 'failed case '+name)
        schedule = [[e['event'], e[FIELDS[e['event']]]] for e in events if e['event'] in FIELDS]
        expected = dict(Counter(k for k, _ in schedule), sha256=digest(encoded(schedule)))
        same(expected, PLAN[name], name+' schedule')
        same(row['schedule'], expected['sha256'], 'plan digest')
        live = pending = held = post = last = None
        killed = False
        phases = []
        for e in events:
            kind = e['event']
            if kind == 'start':
                require(live is None and pending is None and last is None, 'overlap')
                live = e['pid']
                edge = e['edge']
            elif kind == 'request':
                require(live and pending is None, 'serialized requests')
                pending = e['request']
            elif kind == 'reply':
                same(reply(binary(e['raw'])), e['expected'], 'wire response')
                same(e['expected']['id'], pending['id'], 'reply correlation')
                pending = None
            elif kind == 'held':
                require(not held and not killed and edge, 'unexpected barrier')
                witness(encoded(e['witness']), live, pending, edge)
                require(re.fullmatch('[0-9a-f]{64}',e['sha256']), 'held file hash')
                held = True
            elif kind == 'sqlite':
                phases.append(e['phase'])
                if e['phase'] == 'held':
                    require(held and live and not killed, 'held view order')
                    held = e['view']
                if e['phase'] == 'after' and held:
                    require(not live and killed, 'post-kill snapshot order')
                    same(e['view'], held, 'committed projection drift')
                    post = True
            elif kind == 'kill':
                require(isinstance(held, dict) and not killed, 'no held rows')
                same(e['pid'], live, 'kill pid')
                killed = True
            elif kind == 'exit':
                require(live and not e['watchdog'] and not binary(e['tail']) and
                        e['stdoutBytes'] == 0, 'unexpected output or timeout')
                same(e['pid'], live, 'exit pid')
                live = None
                if e['kind'] == 'eof':
                    require(e['status'] == 0 and pending is None, 'bad EOF')
                elif e['kind'] == 'forced':
                    require(killed and e['status'] in (1,-9), 'unconfirmed kill')
                else:
                    require(e['kind'] == 'refusal' and pending, 'unexpected exit')
                    last = e
            elif kind == 'refused':
                same(e['requestId'], pending['id'], 'refusal id')
                refusal(e['code'], last['status'], binary(last['stderr']), binary(last['tail']), bool(held))
                pending = last = None
            elif kind == 'cut':
                require(edge == e['edge'] and post and not live and killed, 'unverified cut')
                require(phases[-3:] == ['before','held','after'], 'missing cut snapshot')
                held = post = pending = None
                killed = False
            else:
                require(kind in ('catalog-file','fault'), 'unexpected event')
        require(not any((live, pending, last, held, post, killed)) and phases, 'incomplete log')
    same(total, report['counts'], 'summary counts')
    same([report['matched'], report['total']], [len(names)]*2, 'summary cases')
    print(report['role'], len(names), 'transcripts checked', dict(total))


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('sha256', nargs='?')
    ap.add_argument('--results', type=Path)
    args = ap.parse_args()
    pin = package(args.sha256)
    if args.results:
        audit(args.results, pin)

