// Build a portable, local-only explorer from the checked interchange.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {root,sha} from './process.mjs';
const load=file=>readFileSync(join(root,'verification/recovery',file),'utf8');
const data=load('cuts.jsonl');
const check=JSON.parse(load('check.json'));
assert(check.ok && check.matched===20 && check.sha256===sha(data));
const rows=data.trim().split('\n').map(line=>JSON.parse(line));
const groups=[
 ['Rebuild and reply',[
  ['rebuild-before','Before SQLite commit','An outside reader still sees the earlier generation.'],
  ['rebuild-after','After SQLite commit','The new generation is visible. The adapter still has its earlier snapshot.'],
  ['flushed','Snapshot flushed','The new snapshot is in wire.next. The adapter still refuses to start.'],
  ['renamed','Renamed before reply','The new snapshot has its final name. Fresh starts open the directory. The interrupted caller received no reply.']]],
 ['Expiry at tick 10',[
  ['sweep-A','Only A retired','A has retired. B was due at the same tick and is still present.'],
  ['sweep-B','A and B retired','Both expirations committed before C rebuilt. The shared snapshot is still at tick 1.'],
  ['sweep-pre','Before C commits','The expiry sweep finished. C’s new generation remains invisible.'],
  ['sweep-post','After C commits','C advanced as well. All three databases changed ahead of the shared snapshot.'],
  ['hello-A','Greeting after A','A greeting can trigger expiry before it replies.'],
  ['reject-A','Invalid handle after A','The clock advances into expiry before the target handle is checked. The uninterrupted control returns a denial.']]],
 ['Creation and capture',[
  ['init-dir','New directory','A missing marker alone cannot prove that the first snapshot exists.'],
  ['begin-state','Run created','The native state exists before the plan is recorded.'],
  ['first-open','First append','Creating the empty stream and committing the first part are separate steps.'],
  ['empty-open','Empty seal','An open stream of zero bytes is different from a sealed empty stream.'],
  ['cancel-row','Command recorded','A native null exit alone cannot distinguish cancellation from an unknown outcome.'],
  ['appended','Second part','The original part count advanced before publication of the adapter metadata.']]],
 ['Tickets and retirement',[
  ['release-before','Before ticket use','A preview exists in the worker. The caller still lacks a release reply.'],
  ['release-after','After ticket use','Consuming an in-memory ticket leaves no receipt proving delivery.'],
  ['retire-before','Before retirement','The run is still present in native storage.'],
  ['retire-after','After retirement','Retirement is visible in SQLite before the adapter publishes its tombstone.']]]
];
const names=groups.flatMap(g=>g[1].map(x=>x[0]));
assert.deepEqual(rows.map(r=>r.case).sort(),names.sort());
const payload=JSON.stringify({groups,rows:rows.map(({case:id,op,wireTick,marker,disposition,before,after,restarts})=>
  ({id,op,wireTick,marker,disposition,before,after,restarts}))}).replaceAll('<','\\u003c');
const template=readFileSync(new URL('view.template',import.meta.url),'utf8');
writeFileSync(join(root,'docs/recovery.html'),template.replace('/* DATA */null',()=>payload));
