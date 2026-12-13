// Synthetic test data only. This makes no calls to a harness or product.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const files = new Map();
function add(name, data) {
  assert(!files.has(name));
  files.set(name, Buffer.from(data));
}

function marked(n) {
  const prefix = Buffer.from('startmarker\r\n');
  const suffix = Buffer.from('\nendmarker\n');
  const middle = n - prefix.length - suffix.length;
  return Buffer.concat([prefix, Buffer.from('a '.repeat(Math.ceil(middle / 2))).subarray(0, middle), suffix]);
}

for (const n of [4095,4096,4097,65535,65536,65537,1048575,1048576,1048577,1100023]) {
  const bytes = marked(n);
  assert.equal(bytes.length, n);
  add('markers-' + n + '.log', bytes);
}
add('empty.bin', Buffer.alloc(0));
add('mixed.bin', Buffer.concat([Buffer.from('A\r\n\r\n\r\nB\n~~~ts\nconst n = 3;\n~~~\n😀Ω'), Buffer.from([0x00,0xff,0xc3,0x28,0x0a])]));
add('split-utf8.txt', Buffer.from('a'.repeat(65534) + '😀Ω\r\n\r\n\r\n~~~ts\n~~~\n'));
add('prior.log','quasar status ERROR 42 from previous run\n');
add('current.log','healthy\n');
add('warning.log','deprecation warning\n');
add('violet.log','violetmeadow sample\n');
add('worker.log', Array.from({ length: 3000 }, (_,i) => 'worker ' + i + ' completed' + (i === 2167 ? ' MISMATCH expected 17 received 18' : '')).join('\n'));
add('rows.json', JSON.stringify(Array.from({length:25},(_,i) => ({id:i,desc:'amber ' + i + ' ' + 'X'.repeat(695),state:'done'}))));
add('oversized.json', JSON.stringify([{id:0,desc:'amber ' + 'x'.repeat(20000)},{id:1,desc:'amber done'}]));
const manifest = {
  version: 1,
  files: [...files].map(([name, bytes]) => ({
    name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')
  }))
};

const [mode, dest, ...extras] = process.argv.slice(2);
assert.equal(extras.length, 0, 'unexpected arguments');
if (mode === '--manifest' && !dest) {
  process.stdout.write(JSON.stringify(manifest, null, 2) + '\n');
} else if ((mode === '--check' && !dest) || (mode === '--write' && dest)) {
  const pinned = JSON.parse(readFileSync(new URL('./evidence-sha256.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest, pinned, 'fixture generator no longer agrees with pinned lengths or hashes');
  if (mode === '--write') {
    const dir = resolve(dest);
    mkdirSync(dir, {recursive:false});
    for (const [name, bytes] of files) {
      const path = join(dir,name);
      writeFileSync(path,bytes,{flag:'wx'});
      assert.deepEqual(readFileSync(path),bytes);
    }
  }
  console.log(JSON.stringify({status:'ok',fixture_files:files.size,wrote_files:mode === '--write',product_tests_run:0}));
} else {
  throw new Error('Use --check, --manifest or --write <new-empty-directory-name> with an existing parent');
}
