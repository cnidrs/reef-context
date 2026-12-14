"""Offline calibration. No candidate or original adapter is launched here."""
from contextlib import closing
from copy import deepcopy
from pathlib import Path
import argparse
import json
import os
import sqlite3
import sys
import time

from driver import Worker, decode, encoded, refusal, reply, require, same, witness
from views import (Disk, EXPIRES, digest, original, parts, native, catalog,
                   checkcat, checkrun, hitset, receipt, inventory)
from scenarios import ABC, PAIR, FAULTS, recipes


def cat_fixture(path, names):
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript('CREATE TABLE directory(tick INTEGER); INSERT INTO directory VALUES(1);'
                         'CREATE TABLE scopes(id TEXT, expires INTEGER, status TEXT, cleanup INTEGER);')
        db.executemany("INSERT INTO scopes VALUES(?,?,'active',0)", [(native(n), EXPIRES[n]) for n in names])


def run_fixture(path, label):
    path.parent.mkdir(parents=True)
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript('CREATE TABLE state_b(id,retired,expires,generation,state);'
                         'CREATE TABLE commands_b(slot,exit,required);'
                         'CREATE TABLE capture_parts(id,pos,data); CREATE TABLE capture_streams(id,size,sha256);'
                         'INSERT INTO commands_b VALUES (0,0,1),(1,NULL,0);')
        db.execute("INSERT INTO state_b VALUES(?,0,40,1,'ready')", (native(label),))
        data = original(label)
        db.execute("INSERT INTO capture_streams VALUES('s',?,?)", (len(data), digest(data)))
        first, last = parts(label)
        db.executemany("INSERT INTO capture_parts VALUES('s',?,?)", [(0, first), (len(first), last)])


def child(mode):
    """Single trigger line to calibrate a witness, never a v1 service."""
    q = json.loads(sys.stdin.buffer.readline())
    if mode == 'miss':
        return 1
    if mode in ('wrong-code', 'refuse'):
        print('E36_RUN' if mode == 'refuse' else 'E36_CATALOG', file=sys.stderr, flush=True)
        return 1
    edge = json.loads(os.environ['REEF_E36_HOOK'])['edge']
    if mode.startswith('wal-'):
        db = sqlite3.connect('model.db')
        require(db.execute('PRAGMA journal_mode=WAL').fetchone() == ('wal',), 'WAL unavailable')
        db.execute('BEGIN IMMEDIATE')
        db.execute('UPDATE directory SET tick=10')
        db.execute("UPDATE scopes SET status='retired',cleanup=1 WHERE expires=10")
        if mode == 'wal-after':
            db.commit()
    if mode == 'noise':
        sys.stdout.buffer.write(b'{')
        sys.stdout.flush()
    held = dict(id=q['id'], op=q['op'], edge=edge, pid=os.getpid()+int(mode=='wrong-pid'))
    tmp = Path('hold.tmp')
    tmp.write_bytes(encoded(held))
    tmp.rename('e36-held.json')
    time.sleep(35)
    return 2


def main(out):
    out.mkdir()
    positives, caught, traces = [], [], {}
    def positive(name, fn, *args):
        fn(*args)
        positives.append(name)
    def negative(name, fn, *args, reason=None):
        try:
            fn(*args)
        except (AssertionError, ValueError, UnicodeError) as err:
            if reason:
                require(reason in str(err), 'unexpected rejection for '+name)
            caught.append(name)
            return
        raise AssertionError('escaped '+name)

    frame = b'{"v":1,"id":"x","ok":{}}\n'
    positive('valid frame', same, reply(frame), dict(id='x', ok={}, v=1), 'wire')
    for label, raw in [('CRLF', frame[:-1]+b'\r\n'), ('missing LF', frame[:-1]),
                       ('BOM', b'\xef\xbb\xbf'+frame), ('extra frame', frame+frame),
                       ('duplicate key', b'{"v":1,"v":1}\n'), ('invalid UTF-8', b'"\xff"\n'),
                       ('oversize', b' '*16384+frame), ('malformed', b'{\n')]:
        negative(label, reply, raw)
    negative('Boolean as integer', same, {'ok': True}, {'ok': 1}, 'wire')
    negative('wrong id', same, reply(frame), dict(id='y', ok={}, v=1), 'wire')
    bad = hitset('south')
    bad['hits'][0]['start'] -= 1
    negative('wrong citation byte', same, bad, hitset('south'), 'wire')
    negative('foreign scope', same, hitset('north'), hitset('south'), 'wire')
    negative('false complete', same, {**hitset('south'), 'status': 'complete'}, hitset('south'), 'wire')
    negative('false cancellation', same, {**receipt('south'), 'values':[0, 'unknown']}, receipt('south'), 'wire')
    negative('stale grant', same, dict(ok={}), dict(error='denied'), 'wire')
    negative('spent ticket', same, dict(ok={}), dict(error='preview'), 'wire')
    negative('retired priority', same, dict(error='denied'), dict(error='retired'), 'wire')
    code = 'E36_ROLLBACK'
    positive('specific refusal', refusal, code, 1, code.encode(), b'', False)
    for name, status, diag, tail, marker in [
            ('wrong exit', 0, code, b'', False), ('startup failure', 1, 'MODULE_NOT_FOUND', b'', False),
            ('source excerpt', 1, "throw Error('E36_ROLLBACK')", b'', False),
            ('unrelated startup with code', 1, 'MODULE_NOT_FOUND\n'+code, b'', False),
            ('conflicting codes', 1, code+' E36_RUN', b'', False), ('false prefix', 1, code+'2', b'', False),
            ('replied despite failure', 1, code, frame, False), ('rollback held', 1, code, b'', True)]:
        negative(name, refusal, code, status, diag.encode(), tail, marker)
    q = dict(id='interrupt', op='calibrate')
    valid = dict(**q, pid=47, edge='test')
    positive('bound witness', witness, encoded(valid), 47, q, 'test')
    for key, value in [('id', 'old'), ('pid', 46), ('op', 'other'), ('edge', 'other')]:
        negative('wrong witness '+key, witness, encoded({**valid, key:value}), 47, q, 'test')

    # Actual child, actual parent kill and independent WAL snapshots. No adapter behavior.
    def exercise(mode):
        cwd = out/mode
        cwd.mkdir()
        log = traces[mode] = []
        if mode == 'stale':
            (cwd/'e36-held.json').write_bytes(encoded(valid))
        wal = mode.startswith('wal-')
        if wal:
            cat_fixture(cwd/'model.db', ABC)
            checkcat(catalog(cwd/'model.db'), 1, ABC)
        def observe(stage):
            if not wal:
                return None
            view = catalog(cwd/'model.db')
            log.append(dict(stage=stage, view=view))
            checkcat(view, 10 if mode == 'wal-after' else 1, ABC)
            return view
        argv = [sys.executable, '-B', str(Path(__file__).resolve()), '--child', mode]
        with Worker(argv, cwd, lambda event, **kw: log.append(dict(event=event, **kw)), 'test') as w:
            if mode in ('wrong-code', 'refuse'):
                w.refuse(q, 'E36_RUN')
            else:
                w.cut(q, observe)
        require(Worker.current is None, 'calibration child survived')
    for name in ('wal-before', 'wal-after', 'refuse'):
        positive(name, exercise, name)
    for name, why in [('stale', 'stale barrier'), ('wrong-pid', 'unrelated barrier'),
                      ('noise', 'unsolicited'), ('miss', 'missed barrier'), ('wrong-code', 'reason')]:
        negative(name, exercise, name, reason=why)
        require(Worker.current is None, 'unjoined child on failed calibration')

    current = catalog(out/'wal-after'/'model.db')
    for name in ('missing expiry', 'partial sweep', 'early C retirement', 'wrong expiry', 'no cleanup',
                 'old tick', 'ambiguous clock', 'duplicate scope', 'premature activation'):
        bad = deepcopy(current)
        rows = {row[0]: row for row in bad['scopes']}
        if name == 'missing expiry':
            bad['scopes'].remove(rows[native('B')])
        elif name == 'partial sweep':
            rows[native('B')][2:] = ['active', 0]
        elif name == 'early C retirement':
            rows[native('C')][2:] = ['retired', 1]
        elif name == 'wrong expiry':
            rows[native('C')][1] += 1
        elif name == 'no cleanup':
            rows[native('A')][3] = 0
        elif name == 'old tick':
            bad['directory'] = [[1]]
        elif name == 'ambiguous clock':
            bad['directory'].append([10])
        elif name == 'duplicate scope':
            bad['scopes'].append(bad['scopes'][0])
        negative(name, checkcat, bad, 10, ABC, ['C'] if name == 'premature activation' else [])
    for fault in FAULTS:
        cwd = out/fault
        disk = Disk(cwd, False, lambda *a, **k: None)
        for n in PAIR:
            run_fixture(disk.db(n), n)
        cat_fixture(disk.cat, PAIR)
        before = disk.view('setup', PAIR)
        saved = disk.disturb(fault)
        view = disk.view('physical', PAIR, fault=fault)
        if fault == 'misbound':
            negative('misbound treated as north', checkrun, view['runs']['north'], 'north')
        if fault == 'global-ambiguous':
            negative('two ticks', checkcat, catalog(disk.cat), 1, PAIR)
        if fault == 'global-missing':
            negative('missing catalog', catalog, disk.cat)
        same(saved, inventory(cwd/'preserved'), 'fault setup lost original')
        positives.append('physical fixture '+fault)
    north = before['runs']['north']
    for name, table, index, value in [('wrong generation','states',3,2), ('wrong readiness','states',4,'pending'),
                                     ('wrong position','parts',1,1), ('substituted bytes','parts',2,'aabb'),
                                     ('unsealed','streams',2,None), ('changed exit','commands',1,1),
                                     ('missing binding','states',0,None), ('orphan part','parts',0,'x')]:
        bad = deepcopy(north)
        bad[table][0][index] = value
        negative(name, checkrun, bad, 'north')
    negative('missing part', checkrun, {**north, 'parts': north['parts'][:1]}, 'north')
    cases = [name for name, _, _ in recipes(False)]
    require(len(set(cases)) == len(cases) == 28, 'case coverage')
    result = dict(role='calibration-only', positive=positives, rejected=caught, cases=cases)
    (out/'calibration.json').write_bytes((json.dumps(result, indent=2)+'\n').encode())
    (out/'processes.json').write_bytes(encoded(traces)+b'\n')
    print(json.dumps(dict(role=result['role'], positive=len(positives), rejected=len(caught), recipes=len(cases))))


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--child':
        sys.exit(child(sys.argv[2]))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    main(parser.parse_args().output.resolve())

