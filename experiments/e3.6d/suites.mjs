// From the export root. Optional argument: path of a scratch-built worker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const worker = resolve(process.argv[2] ?? fileURLToPath(new URL('main.mjs', import.meta.url)));
mkdirSync('scratch', { recursive: true });
mkdirSync('out', { recursive: true });
const cwd = mkdtempSync(resolve('scratch/suites-'));
for (const [name, script, ...args] of [
  ['conformance', 'conformance/run.mjs'],
  ['e31', 'proposals/e3.1/run.mjs', 'v1'],
  ['e33', 'verification/e3.3/run.mjs'],
]) {
  const trial = spawnSync(process.execPath, [resolve(script), ...args, '--node', worker], {
    cwd, env: { ...process.env, TMP: cwd, TEMP: cwd, TMPDIR: cwd },
    timeout: 240_000, encoding: 'utf8', windowsHide: true,
  });
  if (trial.error) throw trial.error;
  writeFileSync(`out/${name}.json`, trial.stdout, { flag: 'wx' });
  const { summary } = JSON.parse(trial.stdout);
  console.log(name, JSON.stringify(summary));
  assert.equal(trial.status, 0, trial.stderr);
  assert.equal(summary.ok ?? summary.result === 'pass', true);
}
