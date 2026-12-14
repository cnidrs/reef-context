"""Frozen request recipes and exact oracles. Every label varies only the revision."""
from contextlib import contextmanager
from driver import Worker, digest, require, same
from views import (Disk, EXPIRES, OUT, ERR, LATE, PLAN, b64, hitset, inventory,
                   metadata, original, parts, receipt, ref, scope)

PAIR = ('north', 'south')
ABC = ('A', 'B', 'C')
ROUTES = ('hello', 'denied', 'valid')
FAULTS = ('missing', 'corrupt', 'misbound', 'global-missing', 'global-corrupt', 'global-ambiguous')
CREATION = ('reserved', 'initialized', 'activated')
LOCAL = ('rollback', 'rebuild-before', 'rebuild-after', 'ticket-before', 'ticket-after')


class Trial:
    def __init__(self, argv, cwd, control, log, profile):
        self.argv, self.cwd, self.log = argv, cwd, log
        self.disk = Disk(cwd, control, log)
        self.tick = 1
        self.ids = set()
        self.profile = profile

    @contextmanager
    def worker(self, edge=None):
        with Worker(self.argv, self.cwd, self.log, edge) as self.w:
            yield

    def request(self, op, label=None, handle=None, *, special=False, at=None, **fields):
        rid = 'interrupt' if special else 'q'+str(len(self.ids)+1)
        require(rid not in self.ids, 'duplicate request id')
        self.ids.add(rid)
        if label:
            fields.update(scope=scope(label), handle=handle or 'first-'+label)
        same(sorted(fields), sorted(self.profile['requiredOps'][op] +
                                    ([] if op == 'hello' else ['scope', 'handle'])), 'recipe fields')
        return dict(v=1, id=rid, at=self.tick if at is None else at, op=op, **fields)

    def ask(self, op, label=None, handle=None, *, ok=None, error=None, **fields):
        q = self.request(op, label, handle, **fields)
        if op == 'preview' and not error:
            ok = dict(ticket=q['id'])
        if op == 'hello':
            ok = {k: self.profile[k] for k in ('contract', 'limits')}
        body = dict(error=error) if error else dict(ok=ok if ok is not None else {})
        self.w.exchange(q, dict(v=1, id=q['id'], **body))
        return q['id']

    def cite(self, label, handle=None, gen=1, late=False, pending=False):
        data, r = original(label), ref(label)
        self.ask('receipt', label, handle, ok=receipt(label, gen, late, pending))
        self.ask('read', label, handle, **OUT, start=0, end=len(data),
                 ok=dict(**metadata(data), bytes=b64(data)))
        if late:
            self.ask('read', label, handle, **ERR, start=0, end=len(LATE),
                     ok=dict(**metadata(LATE, 'open'), bytes=b64(LATE)))
        self.ask('search', label, handle, mode='code', query='K7', take=2,
                 ok=hitset(label, gen, late, pending))
        # Check a stable reference computed before the interruption, even when pending.
        t = self.ask('preview', label, handle, ref=r)
        self.ask('release', label, handle, ticket=t, ok=dict(**metadata(data), bytes=b64(b'K7')))
        self.ask('release', label, handle, ticket=t, error='preview')

    def seed(self, label):
        expiry = EXPIRES[label]
        self.ask('begin', label, plan=PLAN, expires=expiry, until=min(20, expiry))
        self.ask('outcome', label, slot=0, value=0)
        self.ask('outcome', label, slot=1, value='cancelled')
        self.ask('close', label)
        first, last = parts(label)
        self.ask('put', label, **OUT, start=0, bytes=b64(first))
        self.ask('put', label, **OUT, start=len(first), bytes=b64(last))
        self.ask('put', label, **OUT, start=0, bytes=b64(first))
        self.ask('put', label, **OUT, start=0, bytes=b64(b'wrong'), error='conflict')
        self.ask('seal', label, **OUT, length=len(first+last), sha256=digest(first+last))
        self.ask('rebuild', label, ok=dict(generation=1))
        self.ask('receipt', label, ok=receipt(label))
        self.ask('search', label, mode='code', query='K7', take=2, ok=hitset(label))
        return self.ask('preview', label, ref=ref(label))

    def fresh(self, label, ticket, gen=1, late=False, pending=False, handle='new', interrupted=False):
        h = handle+'-'+label
        self.ask('read', label, **OUT, start=0, end=1, error='denied')
        if not interrupted:
            self.ask('release', label, ticket=ticket, error='denied')
        self.ask('attach', label, h, until=EXPIRES[label])
        self.ask('release', label, h, ticket=ticket, error='preview')
        self.cite(label, h, gen, late, pending)

    def withdrawn(self, label, ticket):
        self.ask('release', label, ticket=ticket, error='retired')
        self.ask('read', label, **OUT, start=0, end=1, error='retired')
        self.ask('attach', label, 'next-'+label, until=self.tick+20, error='retired')
        self.ask('begin', label, 'redo-'+label, until=self.tick+20, expires=self.tick+30,
                 plan=PLAN, error='retired')


def authority(t):
    with t.worker():
        x, y = (t.seed(n) for n in PAIR)
        t.ask('preview', 'south', ref=ref('north'), error='reference')
        t.ask('preview', 'south', ref={**ref('south'), 'scope':scope('north')}, error='reference')
        t.ask('preview', 'south', ref={**ref('south'), 'end':len(original('south'))+1}, error='bounds')
        t.ask('preview', 'south', ref={**ref('south'), 'sha256': '0'*64}, error='reference')
        t.ask('read', 'south', 'first-north', **OUT, start=0, end=2, error='denied')
        t.ask('attach', 'south', 'first-north', until=25, error='exists')
        t.ask('attach', 'south', 'peer', until=25)
        z = t.ask('preview', 'south', 'peer', ref=ref('south'))
        t.ask('release', 'south', 'peer', ticket=y, error='preview')
        t.ask('release', 'north', ticket=y, error='preview')
        t.ask('renew', 'south', until=41, error='invalid')
        t.ask('renew', 'south', until=30)
        t.ask('release', 'south', ticket=y, error='preview')
        t.ask('release', 'south', 'peer', ticket=z,
              ok=dict(**metadata(original('south')), bytes=b64(b'K7')))
        y = t.ask('preview', 'south', ref=ref('south'))
        z = t.ask('preview', 'south', 'peer', ref=ref('south'))
        t.ask('rebuild', 'south', ok=dict(generation=2))
        t.ask('release', 'south', ticket=y, error='preview')
        t.ask('release', 'south', 'peer', ticket=z, error='preview')
        t.ask('release', 'north', ticket=x,
              ok=dict(**metadata(original('north')), bytes=b64(b'K7')))
        z = t.ask('preview', 'south', 'peer', ref=ref('south'))
        t.ask('revoke', 'south')
        t.ask('receipt', 'south', 'peer', error='denied')
        t.ask('attach', 'south', 'regrant', until=35)
        t.ask('release', 'south', 'regrant', ticket=z, error='preview')
        t.cite('south', 'regrant', 2)
        y = t.ask('preview', 'south', 'regrant', ref=ref('south'))
        t.ask('retire', 'north')
        t.withdrawn('north', x)
    t.disk.view('closed', PAIR, retired=['north'], gens={'south': 2})
    with t.worker():
        t.withdrawn('north', x)
        t.ask('receipt', 'south', 'regrant', error='denied')
        t.fresh('south', y, gen=2)
    t.disk.view('reopened', PAIR, retired=['north'], gens={'south': 2})


def local(t, edge):
    # The late open sibling makes rollback nontrivial. Repeated builds instead start ready.
    late = edge in ('rollback', 'publish-clean')
    hook = None if edge.endswith('-clean') else edge
    with t.worker(hook):
        x, y = (t.seed(n) for n in PAIR)
        if edge.startswith('ticket'):
            t.cite('south')
        if late:
            t.ask('put', 'north', **ERR, start=0, bytes=b64(LATE))
            t.cite('north', late=True, pending=True)
        opts = dict(late=['north'] if late else [], pending=['north'] if late else [])
        before = t.disk.view('before', PAIR, **opts)
        gen = 1
        if edge == 'rollback':
            t.w.refuse(t.request('rebuild', 'north', special=True), 'E36_ROLLBACK')
            same(t.disk.view('after', PAIR, **opts), before, 'rollback changed selected rows')
        elif hook:
            if edge.startswith('ticket'):
                q = t.request('release', 'north', special=True, ticket=x)
            else:
                q = t.request('rebuild', 'north', special=True)
            gen = 2 if edge == 'rebuild-after' else 1
            t.w.cut(q, lambda phase: t.disk.view(phase, PAIR, gens={'north': gen}))
        elif edge == 'ticket-clean':
            t.ask('release', 'north', ticket=x,
                  ok=dict(**metadata(original('north')), bytes=b64(b'K7')))
            t.ask('release', 'north', ticket=x, error='preview')
            same(t.disk.view('spent', PAIR), before, 'ticket altered run')
        else:
            gen = 2
            opts.update(gens={'north': gen}, pending=[])
            t.ask('rebuild', 'north', ok=dict(generation=gen))
            t.ask('release', 'north', ticket=x, error='preview')
            t.cite('north', gen=gen, late=late)
            t.disk.view('published', PAIR, **opts)
    with t.worker():
        t.fresh('south', y, handle='first')
        t.fresh('north', x, gen, late, edge == 'rollback',
                interrupted=edge in ('ticket-before', 'ticket-after'))
    t.disk.view('reopened', PAIR, gens={'north': gen}, late=opts['late'], pending=opts['pending'])


def creation(t, edge):
    active = edge == 'activated'
    with t.worker(edge):
        y = t.seed('south')
        t.disk.view('before', ['south'], absent=[])
        require(not t.disk.db('north').exists(), 'preexisting run')
        q = t.request('begin', 'north', special=True, plan=PLAN, expires=40, until=20)
        opts = dict(creating=[] if active else ['north'], gens={'north': 0},
                    absent=['north'] if edge == 'reserved' else [])
        t.w.cut(q, lambda phase: t.disk.view(phase, PAIR, **opts))
    if not active:
        with t.worker():
            t.ask('hello')
            t.w.refuse(t.request('attach', 'north', 'probe', until=25), 'E36_RUN')
        t.disk.view('quarantine', PAIR, **opts)
    with t.worker():
        t.fresh('south', y)
        if active:
            t.ask('receipt', 'north', error='denied')
            t.ask('attach', 'north', 'fresh', until=30)
            t.ask('receipt', 'north', 'fresh', ok=receipt('north', 0))
    t.disk.view('reopened', PAIR, **opts)


def damage(t, fault):
    with t.worker():
        _, y = (t.seed(n) for n in PAIR)
    disk = t.disk
    before = disk.view('closed', PAIR)
    saved = disk.disturb(fault)
    if fault.startswith('global-'):
        def unchanged(stage):
            stamp = digest(disk.cat.read_bytes()) if disk.cat.exists() else None
            t.log('catalog-file', phase=stage, sha256=stamp)
            view = disk.view(stage, PAIR, fault=fault)
            same(view['runs'], before['runs'], 'global refusal changed run')
            return stamp
        signature = unchanged('faulted')
        for op, args in [('hello', ()), ('attach', ('south', 'new-south'))]:
            with t.worker():
                q = t.request(op, *args, **({'until': 30} if args else {}))
                t.w.refuse(q, 'E36_CATALOG')
            same(unchanged('after-'+op), signature, 'catalog replaced')
    else:
        bad = disk.view('faulted', PAIR, fault=fault)
        with t.worker():
            t.ask('hello')
            t.w.refuse(t.request('attach', 'north', 'unavailable', until=30), 'E36_RUN')
        same(disk.view('quarantine', PAIR, fault=fault), bad, 'target repaired or replaced')
        with t.worker():
            t.fresh('south', y)
        same(disk.view('reopened', PAIR, fault=fault), bad, 'local fault changed footprint')
    same(inventory(t.cwd / 'preserved'), saved, 'preserved evidence changed')


def sweep(t, route, edge=None):
    op, args = {'hello': ('hello', ()), 'denied': ('rebuild', ('C', 'unbound')),
                'valid': ('rebuild', ('C',))}[route]
    gen = 2 if not edge and route == 'valid' else 1
    with t.worker(edge):
        tickets = {n: t.seed(n) for n in ABC}
        t.ask('hello')
        t.disk.view('before', ABC)
        t.tick = 10
        if edge:
            tick = 1 if edge == 'catalog-before' else 10
            t.w.cut(t.request(op, *args, special=True),
                    lambda phase: t.disk.view(phase, ABC, tick))
        else:
            t.ask(op, *args, ok=dict(generation=2) if route == 'valid' else None,
                  error='denied' if route == 'denied' else None)
            t.disk.view('completed', ABC, 10, gens={'C': gen})
            for label in 'AB':
                t.withdrawn(label, tickets[label])
            t.ask('release', 'C', ticket=tickets['C'],
                  ok=dict(**metadata(original('C')), bytes=b64(b'K7')),
                  error='preview' if gen == 2 else None)
            t.cite('C', gen=gen)
    with t.worker():
        if edge == 'catalog-before':
            # Use only a new operation at tick 10. No retry of the interrupted request.
            t.ask('attach', 'C', 'advance', until=35)
            t.disk.view('new-tick', ABC, 10)
        t.ask('hello', at=9, error='clock')
        for label in 'AB':
            t.withdrawn(label, tickets[label])
        t.fresh('C', tickets['C'], gen)
    t.disk.view('reopened', ABC, 10, gens={'C': gen})


def due_missing(t):
    """The catalog alone must block an expired run whose evidence cannot be opened."""
    with t.worker():
        x, y = (t.seed(n) for n in PAIR)
    t.disk.view('closed', PAIR)
    saved = t.disk.disturb('missing')
    t.disk.view('missing', PAIR, fault='missing')
    with t.worker():
        t.ask('hello')
        t.w.refuse(t.request('attach', 'north', 'faulted', until=30), 'E36_RUN')
    with t.worker():
        t.fresh('south', y)
        t.tick = 40
        t.ask('hello')
        t.withdrawn('north', x)
        t.withdrawn('south', y)
    t.disk.view('expired', PAIR, 40, fault='missing')
    with t.worker():
        t.withdrawn('north', x)
        t.withdrawn('south', y)
    t.disk.view('reopened', PAIR, 40, fault='missing')
    same(inventory(t.cwd / 'preserved'), saved, 'evidence lost on retirement')


def recipes(control):
    yield 'authority', authority, ()
    for name in ('publish-clean', 'repeat-clean', 'ticket-clean'):
        yield name, local, (name,)
    for route in ROUTES:
        yield route+'-clean', sweep, (route,)
    if not control:
        yield 'unavailable-expiry', due_missing, ()
        for name in LOCAL:
            yield name, local, (name,)
        for name in CREATION:
            yield name, creation, (name,)
        for name in FAULTS:
            yield name, damage, (name,)
        for route in ROUTES:
            for edge in ('catalog-before', 'catalog-after'):
                yield route+'-'+edge, sweep, (route, edge)

