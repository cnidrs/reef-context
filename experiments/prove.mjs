import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';

const base=resolve(process.argv[2]??'output');
const cwd=resolve('output/candidate');
const tmp=resolve('scratch');
mkdirSync(tmp,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex');
const get=name=>JSON.parse(readFileSync(join(base,'replay',name+'.json')));
const bundle=sha(readFileSync(join(cwd,'dist/engine.mjs')));
const frozen='805bdf41b0fae43d34df6c382585824f7b3a0b3d086ed6c9f276f2f61e048b45';
assert.notEqual(bundle,frozen);
assert.equal(bundle,get('candidate').bundle);
assert.equal(bundle,get('measurements').bundleSHA256);
const replay=get('replay');
assert.equal(replay.runs.length,8);
assert.ok(replay.runs.every(r=>r.exit===0));
const run=spawnSync(process.execPath,['--test','--test-reporter=tap','e23.test.mjs'],{
  cwd,encoding:'utf8',timeout:120000,env:{...process.env,TMP:tmp,TEMP:tmp,TMPDIR:tmp,SQLITE_TMPDIR:tmp}
});
if(run.status!==0)throw Error(run.stdout+run.stderr+String(run.error??''));
const tests=run.stdout.split(/\r?\n/).filter(s=>s.startsWith('# E23 ')).map(s=>JSON.parse(s.slice(6)));
assert.equal(tests.length,6);
const search=get('search-comparison');
const report={node:process.version,frozen,bundle,engine:sha(readFileSync(join(cwd,'engine.ts'))),
  replayStages:replay.runs.map(r=>r.label),cases:get('candidate').checks.map(c=>c.id),
  search:{basic:search.basic,adapted:search.adapted,total:search.cases.length},tests};
writeFileSync(join(base,'e23.tap'),run.stdout);
writeFileSync(join(base,'e23.json'),JSON.stringify(report,null,2)+'\n');
console.log('E2.3 verified',bundle,tests.length,'targeted tests');
