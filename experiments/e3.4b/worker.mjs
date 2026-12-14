import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const entry = fileURLToPath(new URL('../../adapters/typescript/main.ts', import.meta.url));
const observer = new URL('./preload.mjs', import.meta.url).href;
const timeout = 12000;
const limit = 65536;
export const line = q => JSON.stringify(q) + '\n';
export const json = file => JSON.parse(readFileSync(file, 'utf8'));
export const save = (file, value) => writeFileSync(file, line(value), { flag: 'wx' });

// Retain diagnostics, but never publish machine paths, including file URLs.
export function clean(value) {
  return String(value).replace(/(?:file:\/\/\/)?[a-z]:[\\/][^\n'")]+/gi,
    path => path.includes('wire.json') ? '<fixture>/wire.json' : '<local>')
    .replace(/(?:file:\/\/)?\/(?:tmp|home|Users|var|private|mnt)\/[^\n'")]+/g, '<local>');
}

function options(cwd) {
  return { cwd, windowsHide: true, env: { SystemRoot: process.env.SystemRoot,
    TEMP: cwd, TMP: cwd, TMPDIR: cwd, HOME: cwd, USERPROFILE: cwd } };
}

export function restart(cwd, frame) {
  const input = frame ? line(frame) : '';
  const child = spawnSync(process.execPath, [entry], {
    ...options(cwd), input, timeout, maxBuffer: limit, encoding: 'utf8',
  });
  return { pid: child.pid, input, exit: child.status, signal: child.signal,
    stdoutBytes: child.stdout === null ? null : Buffer.byteLength(child.stdout),
    stdout: child.stdout, stderr: clean(child.stderr), error: child.error?.code };
}

// One request at a time. A missed edge (reply, exit, or timeout) is data,
// never a reason to attribute a forced kill or accept a restart as evidence.
export class Worker {
  stdout = '';
  stderr = '';
  consumed = 0;
  transcript = [];
  kills = [];
  errors = [];
  #wake;
  #watch;
  #event;
  constructor(cwd, selection) {
    this.cwd = cwd;
    const args = [entry];
    if (selection) {
      save(join(cwd, 'selection.json'), selection);
      args.unshift('--import', observer);
    }
    this.#watch = watch(cwd, () => this.#wake?.());
    const child = this.child = spawn(process.execPath, args, options(cwd));
    const failure = err => {
      this.errors.push(clean(err.message));
      this.#wake?.();
    };
    for (const stream of [this.#watch, child, child.stdin, child.stdout, child.stderr]) {
      stream.on('error', failure);
    }
    for (const channel of ['stdout', 'stderr']) {
      child[channel].setEncoding('utf8').on('data', data => {
        if (this[channel].length < limit) this[channel] += data;
        if (this[channel].length > limit) this.kill('overflow');
        this.#wake?.();
      });
    }
    this.closed = new Promise(resolve => child.once('close', (exit, signal) => {
      this.exit = { exit, signal };
      this.#wake?.();
      resolve(this.exit);
    }));
  }
  async waitFor(check) {
    const deadline = Date.now() + timeout;
    while (!check() && !this.exit && !this.errors.length) {
      const left = deadline - Date.now();
      if (left <= 0) throw new RangeError('worker deadline');
      await new Promise(resolve => {
        const timer = setTimeout(resolve, left);
        this.#wake = () => { clearTimeout(timer); resolve(); };
      });
      this.#wake = undefined;
    }
    assert.deepEqual(this.errors, []);
  }
  get pending() { return this.stdout.slice(this.consumed); }
  send(q) {
    assert.equal(this.pending, '');
    this.transcript.push({ q });
    this.child.stdin.write(line(q));
  }
  async ask(q) {
    this.send(q);
    await this.waitFor(() => this.pending.includes('\n'));
    assert.match(this.pending, /^[^\n]+\n$/);
    const reply = JSON.parse(this.pending);
    this.transcript.at(-1).reply = reply;
    this.consumed = this.stdout.length;
    assert.equal(reply.id, q.id);
    assert.equal(reply.v, 1);
    return reply;
  }
  async hold() {
    const file = join(this.cwd, 'held.json');
    await this.waitFor(() => {
      if (this.pending.includes('\n')) return true;
      try { this.#event = json(file); return true; }
      catch (err) {
        if (err.code === 'ENOENT') return false;
        throw err;
      }
    });
    return this.#event;
  }
  kill(reason) {
    if (this.exit || this.child.killed) return;
    const live = this.child.exitCode === null && this.child.signalCode === null;
    const sent = live && this.child.kill('SIGKILL');
    this.kills.push({ reason, live, sent });
  }
  async finish() {
    this.child.stdin.end();
    await this.waitFor(() => false);
    assert.deepEqual(this.exit, { exit: 0, signal: null });
    assert.equal(this.pending, '');
  }
  async collect() {
    this.#watch.close();
    if (!this.exit) this.kill('cleanup');
    await this.closed;
    return { pid: this.child.pid, ...this.exit, kills: this.kills, errors: this.errors,
      transcript: this.transcript, stdout: this.stdout, tail: this.pending, stderr: clean(this.stderr) };
  }
}
