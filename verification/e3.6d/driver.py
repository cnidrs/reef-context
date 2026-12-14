"""One synchronous application request at a time. No adapter imports."""
import base64
import hashlib
import json
import os
import re
import subprocess
import threading
import time


def require(value, why):
    if not value:
        raise AssertionError(why)


def encoded(value):
    return json.dumps(value, separators=(',', ':'), sort_keys=True, allow_nan=False).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def same(observed, expected, label):
    require(encoded(observed) == encoded(expected), label)


def decode(data):
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), 'duplicate member')
        return obj
    return json.loads(data.decode('utf-8'), object_pairs_hook=unique)


def reply(frame):
    require(0 < len(frame) <= 16384 and frame.endswith(b'\n') and
            b'\r' not in frame and frame.count(b'\n') == 1, 'reply framing')
    return decode(frame[:-1])


def witness(data, pid, q, edge):
    obj = decode(data)
    require(isinstance(obj, dict), 'held file shape')
    expected = dict(pid=pid, id=q['id'], op=q['op'], edge=edge)
    same({k: obj.get(k) for k in expected}, expected, 'unrelated barrier')
    return expected


def diagnostic(data):
    return re.findall(r'(?<!\w)E36_[A-Z_0-9]+(?!\w)', data.decode('utf-8', 'replace'))


def refusal(code, exitcode, err, tail, has_marker):
    require(exitcode == 1 and not tail and not has_marker, 'invalid refusal boundary')
    require(set(diagnostic(err)) == {code}, 'wrong or missing refusal reason')
    text = err.decode('utf-8', 'replace')
    require(not re.search(r'MODULE_NOT_FOUND|SyntaxError:|ReferenceError:|TypeError:|ERR_UNKNOWN_FILE_EXTENSION', text),
            'unrelated startup or programming failure')
    require(any(code in line and not re.search(r'\b(throw|console|function|stderr|const)\b', line)
                for line in text.splitlines()), 'source excerpt is not a diagnostic')


class Worker:
    """Watchdog is a failure guard only. Every path joins the direct child."""
    current = None

    def __init__(self, argv, cwd, log, edge=None, target='interrupt'):
        self.mark = cwd / 'e36-held.json'
        self.log, self.edge, self.target = log, edge, target
        self.argv, self.cwd = argv, cwd
        self.final = False
        self.timed_out = False

    def __enter__(self):
        require(Worker.current is None, 'overlapping workers')
        self.prior = self.mark.read_bytes() if self.mark.exists() else None
        require(not self.edge or self.prior is None, 'stale barrier')
        env = {k: v for k, v in os.environ.items()
               if k.upper() not in ('REEF_E36_HOOK', 'NODE_OPTIONS', 'NODE_PATH')}
        if self.edge:
            env['REEF_E36_HOOK'] = encoded(dict(id=self.target, edge=self.edge)).decode()
        self.p = subprocess.Popen(self.argv, cwd=self.cwd, env=env, shell=False,
                                  stdin=-1, stdout=-1, stderr=-1)
        Worker.current = self.p
        self.stderr = bytearray()
        self.reader = threading.Thread(target=self.drain, daemon=True)
        self.reader.start()
        self.watch = threading.Timer(50, self.timeout)
        self.watch.daemon = True
        self.watch.start()
        self.log('start', pid=self.p.pid, edge=self.edge, inheritedMarker=self.prior is not None)
        return self

    def timeout(self):
        self.timed_out = True
        self.p.kill()

    def drain(self):
        while chunk := self.p.stderr.read1(4096):
            self.stderr.extend(chunk)

    def send(self, q):
        require(not self.final, 'ended session')
        if self.edge:
            require(not self.mark.exists(), 'premature barrier')
        data = encoded(q) + b'\n'
        require(len(data) <= 98304, 'request too large')
        self.log('request', request=q)
        self.p.stdin.write(data)
        self.p.stdin.flush()

    def exchange(self, q, expected):
        self.send(q)
        line = self.p.stdout.readline(16385)
        self.log('reply', raw=base64.b64encode(line).decode(), expected=expected)
        same(reply(line), expected, 'reply mismatch ' + q['id'] + ' ' + q['op'])
        if self.edge:
            require(not self.mark.exists(), 'wrong hook request')

    def finish(self, kind):
        # Keep stdin open until a deliberate refusal has exited by itself.
        if kind == 'eof':
            self.p.stdin.close()
        if kind == 'forced':
            require(self.p.poll() is None, 'worker exited before kill')
            self.log('kill', pid=self.p.pid)
            self.p.kill()
        elif kind == 'abort' and self.p.poll() is None:
            self.p.kill()
        out = self.p.stdout.read()
        status = self.p.wait(timeout=8)
        self.watch.cancel()
        self.reader.join(timeout=4)
        err = bytes(self.stderr)
        self.final = True
        Worker.current = None
        self.log('exit', kind=kind, pid=self.p.pid, status=status,
                 stdoutBytes=len(out), tail=base64.b64encode(out).decode(),
                 stderr=base64.b64encode(err).decode(), diagnostics=diagnostic(err),
                 watchdog=self.timed_out)
        for stream in (self.p.stdin, self.p.stdout, self.p.stderr):
            try:
                stream.close()
            except BrokenPipeError:
                pass
        require(not self.timed_out and not self.reader.is_alive(), 'worker timeout')
        require(not out, 'unsolicited or partial output')
        if kind in ('forced', 'eof'):
            forced_status = 1 if os.name == 'nt' else -9
            require(status == (forced_status if kind == 'forced' else 0), 'unexpected exit')
            require(not diagnostic(err), 'unexpected storage error')
        return status, err, out

    def refuse(self, q, code):
        try:
            self.send(q)
        except BrokenPipeError:
            require(code == 'E36_CATALOG', 'worker gone before request')
        try:
            self.p.wait(timeout=8)
        except subprocess.TimeoutExpired:
            raise AssertionError('expected refusal did not exit') from None
        status, err, out = self.finish('refusal')
        marker = self.mark.read_bytes() if self.mark.exists() else None
        same(digest(marker) if marker is not None else None,
             digest(self.prior) if self.prior is not None else None, 'changed barrier')
        refusal(code, status, err, out, self.edge == 'rollback' and marker is not None)
        self.log('refused', code=code, requestId=q['id'])

    def cut(self, q, observe):
        require(self.edge and q['id'] == self.target, 'hook selection')
        self.send(q)
        until = time.monotonic() + 12
        while not self.mark.is_file():
            require(self.p.poll() is None and time.monotonic() < until, 'missed barrier')
            time.sleep(.01)
        require(self.p.poll() is None, 'dead witness')
        raw = self.mark.read_bytes()
        held = witness(raw, self.p.pid, q, self.edge)
        self.log('held', witness=held, sha256=digest(raw))
        view = observe('held')
        require(self.mark.read_bytes() == raw and self.p.poll() is None, 'lost barrier')
        self.finish('forced')
        require(self.mark.read_bytes() == raw, 'unstable witness')
        same(observe('after'), view, 'held and exited views diverge')
        self.log('cut', edge=self.edge, history='unknown')

    def __exit__(self, typ, value, tb):
        try:
            if not self.final:
                self.finish('abort' if typ else 'eof')
            if not typ and not self.edge:
                current = self.mark.read_bytes() if self.mark.exists() else None
                require(current == self.prior, 'unrequested barrier change')
        finally:
            if self.p.poll() is None:
                self.p.kill()
            self.p.wait(timeout=8)
            Worker.current = None
            self.watch.cancel()

