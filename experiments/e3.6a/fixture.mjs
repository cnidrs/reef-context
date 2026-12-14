// External single-flight test parent. No candidate module imports.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, watch, writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const worker = resolve(process.argv[2] ?? fileURLToPath(new URL('main.mjs', import.meta.url)));
mkdirSync('scratch', { recursive: true });
mkdirSync('out', { recursive: true });
const base = mkdtempSync(resolve('scratch/faults-'));
export const fresh = () => mkdtempSync(join(base, 'store-'));
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const scope = run => ({ principal: 'p', project: 'test', run, visit: 'x', revision: 'y' });
export const id = run => digest(JSON.stringify(['p', 'test', run, 'x.y', 1]));
export const pathOf = (cwd, run) => run
  ? join(cwd, 'reef-e36', id(run), 'context.db') : join(cwd, 'reef-e36', 'catalog.db');
export function rows(file, sql) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(sql).all().map(row => ({ ...row }));
  } finally {
    db.close();
  }
}
export function view(cwd, run) {
  const file = pathOf(cwd);
  return {
    tick: rows(file, 'SELECT tick FROM directory')[0].tick,
    scopes: rows(file, 'SELECT id,expires,status,cleanup FROM scopes ORDER BY id'),
    state: existsSync(pathOf(cwd, run))
      ? rows(pathOf(cwd, run), 'SELECT generation,state FROM state_b') : [],
  };
}

let serial = 0;
export function query(op, run, fields = {}) {
  const target = run ? { scope: scope(run), handle: run } : {};
  return { v: 1, id: `q${++serial}`, at: 1, op, ...target, ...fields };
}
export const plan = [
  { name: 'main', required: true, pipes: ['err', 'out'] },
  { name: 'optional', required: false, pipes: [] },
];
export const begin = (run, expires = 100) => query('begin', run, { plan, until: expires, expires });
export const attach = (run, at = 1) => query('attach', run, { at, until: 99 });
const source = { slot: 0, pipe: 'out' };
const bytes = Buffer.from('READY7');
const sha256 = digest(bytes);
export const ref = run => ({ ...source, scope: scope(run), start: 0, end: 6, sha256 });
export async function seed(client, run) {
  await client.ask(begin(run));
  await client.ask(query('outcome', run, { slot: 0, value: 'cancelled' }));
  await client.ask(query('outcome', run, { slot: 1, value: 'unknown' }));
  await client.ask(query('put', run, { ...source, start: 0, bytes: bytes.toString('base64') }));
  await client.ask(query('seal', run, { ...source, length: 6, sha256 }));
  assert.deepEqual(await client.ask(query('rebuild', run)), { generation: 1 });
}

export async function prove(client, run, at = 1) {
  const request = (op, fields) => query(op, run, { at, ...fields });
  await client.ask(request('receipt'), 'denied');
  await client.ask(attach(run, at));
  const receipt = await client.ask(request('receipt'));
  assert.deepEqual(receipt.plan, plan);
  assert.deepEqual(receipt.values, ['cancelled', 'unknown']);
  const result = { state: 'sealed', length: 6, sha256, bytes: bytes.toString('base64') };
  assert.deepEqual(await client.ask(request('read', { ...source, start: 0, end: 6 })), result);
  const page = await client.ask(request('search', { mode: 'code', query: 'READY7', take: 1 }));
  assert.deepEqual(page.hits, [ref(run)]);
  const { ticket } = await client.ask(request('preview', { ref: page.hits[0] }));
  assert.deepEqual(await client.ask(request('release', { ticket })), result);
  await client.ask(request('release', { ticket }), 'preview');
  return page.generation;
}

export async function workerIn(cwd, work, hook) {
  const env = { TEMP: cwd, TMP: cwd, HOME: cwd, USERPROFILE: cwd, SystemRoot: process.env.SystemRoot };
  if (hook) env.REEF_E36_HOOK = JSON.stringify(hook);
  const child = spawn(process.execPath, ['--no-warnings', worker], { env, cwd, windowsHide: true });
  const done = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let stderr = '', output = '', accepted = '', stopped = false, timedOut = false;
  child.stdout.on('data', b => { output += b; });
  child.stderr.on('data', b => { stderr += b; });
  const deadline = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 20_000);
  const send = q => child.stdin.write(JSON.stringify(q) + '\n');
  const marker = join(cwd, 'e36-held.json');
  const client = {
    async ask(q, error) {
      send(q);
      const line = await lines.next();
      assert.equal(line.done, false, `${q.op} ended: ${stderr}`);
      accepted += line.value + '\n';
      const reply = JSON.parse(line.value);
      assert.equal(reply.id, q.id);
      assert.equal(reply.error, error, `${q.op}: ${line.value}`);
      return reply.ok;
    },
    async fail(q, reason) {
      send(q);
      const exit = await done;
      stopped = true;
      assert.deepEqual(exit, { code: 1, signal: null });
      assert.equal(stderr.trim(), reason);
      if (reason === 'E36_ROLLBACK') assert(!existsSync(marker));
      return { ...exit, reason, pid: child.pid };
    },
    async cut(q, run) {
      const before = view(cwd, run);
      assert(!existsSync(marker));
      const { promise, resolve } = Promise.withResolvers();
      const watcher = watch(cwd, () => { if (existsSync(marker)) resolve(); });
      try {
        send(q);
        await Promise.race([promise, done.then(() => assert.fail(`missed ${hook.edge}: ${stderr}`))]);
      } finally {
        watcher.close();
      }
      const held = JSON.parse(readFileSync(marker, 'utf8'));
      assert.deepEqual(held, { pid: child.pid, id: q.id, op: q.op, edge: hook.edge });
      const during = view(cwd, run);
      assert(child.kill('SIGKILL'));
      const exit = await done;
      stopped = true;
      assert.equal(exit.signal, 'SIGKILL');
      const after = view(cwd, run);
      assert.deepEqual(after, during);
      return { held, exit, before, during, after };
    },
  };
  try {
    const result = await work(client);
    if (!stopped) {
      child.stdin.end();
      assert.deepEqual(await done, { code: 0, signal: null });
      assert.equal(stderr, '');
    }
    assert(!timedOut);
    assert.equal(output, accepted, 'unexpected response bytes');
    return result;
  } finally {
    clearTimeout(deadline);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await done;
  }
}

export function record(name, data) {
  writeFileSync(`out/${name}.json`, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  console.log('PASS', name, data.length);
}
