import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inventory, pins, root } from './pins.mjs';
import { json, line, save } from './worker.mjs';
import { diagnostic, sha } from './observe.mjs';
import { cases } from './fixtures.mjs';
import { trial } from './trial.mjs';
import { authority, matched, northSouth, schedules } from './controls.mjs';
import { pair, pairs } from './pairs.mjs';
import { badStop, calibrate, repeated, verifyReport } from './negative.mjs';

assert.ok(process.argv.length === 3 && process.argv[2], 'usage: node experiments/e3.4b/run.mjs NEW_DIRECTORY');
const dest = resolve(process.argv[2]);
mkdirSync(dest); // intentionally not recursive: never reuse even an empty directory
const output = name => join(dest, name);
const failures = [];
const records = new Map();
const cuts = new Map();
const names = [];
const detections = [];
function failure(name, reason) {
  failures.push({ name, reason });
  appendFileSync(output('failures.jsonl'), line(failures.at(-1)));
  console.error('FAIL', name, reason);
  process.exitCode = 1;
}
function store(name, value) {
  save(output(name), value);
  names.push(name);
}
function directory(path) {
  mkdirSync(path);
  return path;
}
function subfolders(cwd) {
  return n => directory(join(cwd, n));
}

async function control(name, action) {
  const evidence = {};
  try {
    await action(directory(join(scratch, name)), evidence);
    records.set(name, evidence);
  } catch (err) {
    evidence.failure = diagnostic(err);
    failure(name, evidence.failure);
  } finally { store(`controls/${name}.json`, evidence); }
}

async function runTrial(spec) {
  const name = spec.name;
  try {
    const result = await trial(spec, directory(join(scratch, name)));
    store(`observations/${name}.json`, result.raw);
    appendFileSync(output('cuts.jsonl'), line(result.row));
    cuts.set(name, result);
    if (result.row.failures.length) failure(name, result.row.failures);
    console.log(name, result.row.disposition);
  } catch (err) {
    failure(name, diagnostic(err));
  }
}

function audit() {
  const rows = readFileSync(output('cuts.jsonl'), 'utf8').trim().split('\n').map(s => JSON.parse(s));
  assert.equal(rows.length, 20);
  assert.equal(new Set(rows.map(r => r.case)).size, 20);
  for (const [i, spec] of cases.entries()) {
    const raw = json(output(`observations/${spec.name}.json`));
    assert.deepEqual(raw.spec, spec);
    verifyReport(spec, raw, rows[i]);
    assert.deepEqual(rows[i].failures, []);
    assert.ok(rows[i].reached && rows[i].forced && !rows[i].reply);
    assert.equal(raw.worker.signal, 'SIGKILL');
    assert.equal(raw.worker.stdout, raw.worker.transcript.filter(t => t.reply).map(t => line(t.reply)).join(''));
    assert.deepEqual(raw.worker.transcript.map(t => t.q), [
      ...spec.setup.map((q, index) => ({ id: `setup${index}`, ...q })),
      ...(spec.request ? [spec.request] : []),
    ]);
  }
  const get = name => cuts.get(name).raw;
  assert.deepEqual(get('cancel-row').after, get('unknown').after, 'null exit histories');
  assert.deepEqual(get('release-before').after, get('release-after').after, 'ticket persistence');
  for (const name of ['hello-A', 'reject-A']) {
    assert.deepEqual(get('sweep-A').after, get(name).after, 'pre-dispatch histories');
  }
  calibrate(records, cuts, detections);
}

const scratchRoot = join(root, 'scratch');
mkdirSync(scratchRoot, { recursive: true });
const scratch = mkdtempSync(join(scratchRoot, 'e34b-'));
for (const dir of ['controls', 'observations']) directory(output(dir));
for (const name of ['cuts.jsonl', 'failures.jsonl']) {
  writeFileSync(output(name), '', { flag: 'wx' });
  names.push(name);
}

async function execute() {
  const start = pins();
  store('pins.json', start);
  assert.equal(cases.length, 20);
  for (const s of schedules) await control(`baseline-${s.name}`, (d, e) => matched(s, subfolders(d), e));
  await control('north-south', northSouth);
  await control('fresh-authority', authority);
  for (const p of pairs) await control(`pair-${p[0]}`, (d, e) => pair(p, subfolders(d), e));
  await control('repeat', repeated);
  for (const mode of ['miss', 'wrong']) await control(mode, (d, e) => badStop(mode, d, e));
  assert.equal(failures.length, 0, 'control gate; no cuts authorized on failed calibration');
  for (const spec of cases) await runTrial(spec);
  // Paired interrupted unknown vs cancellation. Never mix it into the 20 rows.
  const cancelled = cases.find(s => s.name === 'cancel-row');
  const unknown = { ...cancelled, name: 'unknown', request: { ...cancelled.request, value: 'unknown' } };
  await control('unknown', async (d, e) => {
    Object.assign(e, await trial(unknown, d));
    assert.deepEqual(e.row.failures, []);
    cuts.set('unknown', e);
  });
  assert.deepEqual(pins(), start, 'input drift');
  audit();
}

try { await execute(); }
catch (err) { failure('run', diagnostic(err)); }
const rows = cases.flatMap(s => cuts.has(s.name) ? [cuts.get(s.name).row] : []);
const tally = field => Object.fromEntries([...new Set(rows.map(r => r[field]))].map(value =>
  [value, rows.filter(r => r[field] === value).length]));
store('negative.json', detections);
const summary = {
  required: cases.map(s => s.name), recorded: rows.length,
  missing: cases.filter(s => !cuts.has(s.name)).map(s => s.name),
  reached: rows.filter(r => r.reached).length, forced: rows.filter(r => r.forced).length,
  replies: rows.filter(r => r.reply).length, marker: tally('marker'), disposition: tally('disposition'),
  coldStarts: rows.reduce((n, r) => n + r.restarts.length, 0),
  controls: [...records.keys()], mutationsDetected: detections.length,
  pairedNativeEquality: Object.fromEntries(pairs.map(([name]) => [name, records.get(`pair-${name}`)?.nativeEqual])),
  failures, passed: failures.length === 0 && rows.length === 20,
};
store('summary.json', summary);
const hashes = Object.fromEntries(names.sort().map(n => [n, sha(readFileSync(output(n)))]));
writeFileSync(output('manifest.sha256'), inventory(hashes), { flag: 'wx' });
console.log('DONE', JSON.stringify(summary));
