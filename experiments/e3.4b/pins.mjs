import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sha } from './observe.mjs';
import { json } from './worker.mjs';

export const root = resolve(import.meta.dirname, '../..');
const engine = '0a9b2ab0b4e8f0ebd7d9564c370eb45fd93dda57d4a45b91f0fb648c7e7bc4d3';
const input = path => readFileSync(join(root, path));
const digest = path => sha(input(path));

function manifest(dir) {
  const names = readdirSync(join(root, dir)).filter(n => /\.(ts|mjs|json)$/.test(n)).sort();
  return Object.fromEntries(names.map(name => [`${dir}/${name}`, digest(`${dir}/${name}`)]));
}
export const inventory = entries => Object.entries(entries).map(([p, h]) => `${h}  ${p}\n`).join('');

export function pins() {
  assert.match(process.version, /^v24\./, 'use Node 24');
  const pin = json(join(root, 'verification/publication/pin.json'));
  assert.equal(pin.engine, engine);
  const expected = {
    'typescript/dist/engine.mjs': engine,
    'typescript/engine.ts': pin.source,
    'typescript/package-lock.json': pin.lock,
    'typescript/captures.ts': '01509af0889dbc3604010b85a43b07b9e7de9a329509491fa3a32306bc614e59',
    'typescript/build.mjs': '4683d30fa2c9e873b2ba49233c6360f8b1904aa23362fc2fdd86165fc4f1d48b',
    'typescript/source-pin.json': 'b1b79b2c4f58296717e4f9ef71128a96af8e546e743e5eec42109843e9a1d86f',
    'conformance/freeze.sha256': 'ea09575ab5bedfaf6afb67cdf8d073922a178c0d989d91bfb5f16f0d890d9570',
    'docs/decision.md': '0dc51e11411d3f2f08561fc436d0dff78675392391d807c4dd50c7105ffc10e0',
    'docs/e33-review.html': 'b456053bbeae08b8b58b7fb43d2933dd064ea09363a426d6d20fb3c0d4f17cbf',
    'docs/e34a-research.html': 'ccfbc028f7af05b1bf4131294ce73aeed0e620e591ef04a341ceabb223e29efd',
  };
  for (const [path, hash] of Object.entries(expected)) assert.equal(digest(path), hash, path);
  const adapter = manifest('adapters/typescript');
  assert.equal(sha(inventory(adapter)), '6f880701002b23ccca85716616bd03df807d5fca9823f5a3435904fda814498a');
  const freeze = input('conformance/freeze.sha256').toString().trim().split(/\r?\n/);
  for (const line of freeze) {
    const [hash, path] = line.split('  ');
    assert.equal(digest(`conformance/${path}`), hash, path);
  }
  const { gitBlobs } = json(join(root, 'typescript/source-pin.json'));
  for (const { path, blob } of gitBlobs) {
    const data = input(`typescript/upstream/${path}`);
    assert.equal(createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex'), blob, path);
  }
  return {
    suppliedRevision: '8224a24e584b13ec498de8d71a566cdb89e5ed08',
    reference: '6f8fbb692b70dd31758f560f14cf1c41d9af20f8',
    node: process.version, sqlite: process.versions.sqlite, platform: process.platform, arch: process.arch,
    frozenEntries: freeze.length, upstreamEntries: gitBlobs.length,
    sha256: { ...expected, ...adapter }, sources: manifest('experiments/e3.4b'),
  };
}
