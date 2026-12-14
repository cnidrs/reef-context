"""Independent fixture constants, committed SQLite projections and physical fault setup."""
import base64
import contextlib
import shutil
import sqlite3
from driver import digest, encoded, require, same

PLAN = [dict(name='compile', required=True, pipes=['err', 'out']),
        dict(name='review', required=False, pipes=[])]
LATE = b'\x00\xfeopen'
EXPIRES = dict(A=10, B=10, C=40, north=40, south=40)
OUT = dict(slot=0, pipe='out')
ERR = dict(slot=0, pipe='err')


def scope(label):
    return dict(principal='fixture', project='garden', run='same', visit='pass', revision=label)


def native(label):
    s = scope(label)
    return digest(encoded([s['principal'], s['project'], s['run'], s['visit']+'.'+s['revision'], 1]))


def parts(label):
    return (label.encode()+b'\r\nK', '7界 tail'.encode())


def original(label):
    return b''.join(parts(label))


def b64(data):
    return base64.b64encode(data).decode()


def ref(label):
    data = original(label)
    i = data.index(b'K7')
    return dict(**OUT, scope=scope(label), sha256=digest(data), start=i, end=i+2)


def metadata(data, state='sealed'):
    return dict(state=state, length=len(data), sha256=digest(data))


def receipt(label, gen=1, late=False, pending=False):
    blank = dict(state='absent', length=None, sha256=None)
    return dict(plan=PLAN, values=[0, 'cancelled'] if gen else [None, None],
                closed=bool(gen), workload='passed' if gen else 'unknown',
                sources=[dict(**ERR, **(metadata(LATE, 'open') if late else blank)),
                         dict(**OUT, **(metadata(original(label)) if gen else blank))],
                evidence='partial' if gen else 'missing', generation=gen,
                index='ready' if gen and not pending else 'pending')


def hitset(label, gen=1, late=False, pending=False):
    return dict(status='pending' if pending else 'partial', generation=gen,
                limited=False, skipped=[] if pending else
                [dict(**ERR, reason='open' if late else 'absent')],
                hits=[] if pending else [ref(label)])


@contextlib.contextmanager
def reader(path):
    require(path.is_file(), 'missing SQLite observation')
    db = sqlite3.connect(path.absolute().as_uri()+'?mode=ro', uri=True, timeout=2)
    try:
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        yield db
    finally:
        db.close()


def rows(db, sql):
    return [list(r) for r in db.execute(sql)]


def catalog(path):
    with reader(path) as db:
        return dict(directory=rows(db, 'SELECT tick FROM directory'),
                    scopes=rows(db, 'SELECT id,expires,status,cleanup FROM scopes ORDER BY id'))


def runview(path):
    with reader(path) as db:
        states = rows(db, 'SELECT id,retired,expires,generation,state FROM state_b')
        commands = rows(db, 'SELECT slot,exit,required FROM commands_b ORDER BY slot')
        streams = rows(db, 'SELECT id,size,sha256 FROM capture_streams ORDER BY id')
        data = rows(db, 'SELECT id,pos,data FROM capture_parts ORDER BY id,pos')
        require(all(type(d) is bytes for _, _, d in data), 'part type')
        return dict(states=states, commands=commands, streams=streams,
                    parts=[[s, pos, d.hex()] for s, pos, d in data])


def checkrun(raw, label, gen=1, late=False, pending=False, withdrawn=False):
    flag = raw['states'][0][1] if withdrawn and raw['states'] else 0
    require(type(flag) is int and flag in (0, 1), 'native retirement flag')
    same(raw['states'], [[native(label), flag, EXPIRES[label], gen,
                          'pending' if pending or not gen else 'ready']], 'native binding or generation')
    same(raw['commands'], [[0, 0, 1], [1, None, 0]] if gen else [], 'native commands')
    want = []
    if gen:
        first, second = parts(label)
        want.append([len(first+second), digest(first+second),
                     [[0, first.hex()], [len(first), second.hex()]]])
    if late:
        want.append([len(LATE), None, [[0, LATE.hex()]]])
    got = []
    ids = set()
    for key, size, sha in raw['streams']:
        require(isinstance(key, str) and key not in ids, 'stream id')
        ids.add(key)
        got.append([size, sha, [[pos, data] for s, pos, data in raw['parts'] if s == key]])
    require(all(s in ids for s, _, _ in raw['parts']), 'orphan part')
    same(sorted(got, key=encoded), sorted(want, key=encoded), 'part boundaries, bytes or seal')


def checkcat(view, tick, labels, creating=(), retired=()):
    same(view['directory'], [[tick]], 'directory tick')
    expected = []
    for name in labels:
        dead = name in retired or EXPIRES[name] <= tick
        status = 'retired' if dead else 'creating' if name in creating else 'active'
        expected.append([native(name), EXPIRES[name], status, int(dead)])
    same(view['scopes'], sorted(expected), 'catalog scope set, binding, expiry, lifecycle or cleanup')


class Disk:
    def __init__(self, cwd, control, log):
        self.cwd, self.control, self.log = cwd, control, log
        self.root = cwd / ('reef-v1' if control else 'reef-e36')
        self.cat = self.root / 'catalog.db'

    def db(self, name):
        return self.root / native(name) / 'context.db'

    def view(self, phase, labels, tick=1, *, creating=(), retired=(), absent=(),
             gens=None, late=(), pending=(), fault=None):
        out = dict(runs={})
        if not self.control and not (fault and fault.startswith('global-')):
            out['catalog'] = catalog(self.cat)
        for label in labels:
            path = self.db(label)
            if label == 'north' and fault in ('missing', 'corrupt'):
                out['runs'][label] = digest(path.read_bytes()) if path.exists() else None
            elif label in absent:
                out['runs'][label] = 'absent' if not path.exists() else 'unexpected'
            elif self.control and (label in retired or EXPIRES[label] <= tick):
                continue  # Native retirement in the old adapter removes command and capture rows.
            else:
                out['runs'][label] = runview(path)
        self.log('sqlite', phase=phase, view=out)
        if 'catalog' in out:
            checkcat(out['catalog'], tick, labels, creating, retired)
        for label, raw in out['runs'].items():
            if label == 'north' and fault in ('missing', 'corrupt'):
                same(raw, None if fault == 'missing' else digest(BAD), 'local file replaced')
            elif label in absent:
                same(raw, 'absent', 'premature creation')
            else:
                source = 'south' if label == 'north' and fault == 'misbound' else label
                checkrun(raw, source, (gens or {}).get(label, 1), label in late, label in pending,
                         label in retired or EXPIRES[label] <= tick)
        return out

    def disturb(self, fault):
        # Only inside a newly created fixture, only after clean process exit.
        global_failure = fault.startswith('global-')
        target = self.cat if global_failure else self.db('north')
        saved = self.cwd / 'preserved'
        saved.mkdir()
        require(target.is_file() and not target.is_symlink(), 'bad fixture')
        for suffix in ('', '-wal', '-shm', '-journal'):
            f = target.with_name(target.name+suffix)
            if f.exists():
                f.rename(saved / f.name)
        if fault in ('corrupt', 'global-corrupt'):
            target.write_bytes(BAD)
        if fault == 'misbound':
            donor = self.db('south')
            for suffix in ('', '-wal', '-shm', '-journal'):
                f = donor.with_name(donor.name+suffix)
                if f.exists():
                    shutil.copyfile(f, target.with_name(target.name+suffix))
        if fault == 'global-ambiguous':
            # Well-formed SQLite, impossible directory. No assumption about private tables.
            with contextlib.closing(sqlite3.connect(target)) as db:
                db.executescript('CREATE TABLE directory(tick INTEGER);'
                                 'INSERT INTO directory VALUES(1),(10);'
                                 'CREATE TABLE scopes(id TEXT,expires INTEGER,status TEXT,cleanup INTEGER);')
            same(catalog(target)['directory'], [[1], [10]], 'bad ambiguity setup')
        self.log('fault', kind=fault, saved=inventory(saved))
        return inventory(saved)


BAD = b'broken synthetic SQLite header\n' * 200


def inventory(directory):
    return {p.name: digest(p.read_bytes()) for p in sorted(directory.iterdir()) if p.is_file()}

