// Synthetic feature comparison. No provider. No Rust estimates.
import { DatabaseSync } from 'node:sqlite';
import { Run } from './dist/engine.mjs';
import { performance } from 'node:perf_hooks';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readFileSync,writeFileSync,mkdtempSync,statSync,readdirSync } from 'node:fs';
import { chunkText } from './upstream/src/core/index/chunk.ts';
import assert from 'node:assert/strict';
const [fixtures,output]=process.argv.slice(2);
const plan=JSON.parse(readFileSync('./search-plan.json'));
const buf=file=>readFileSync(join(fixtures,file));
const files=[...plan.corpus.map(n=>[n,buf(n)]),...Object.entries(plan.extra).map(([n,string])=>[n,Buffer.from(string)])];
const root=mkdtempSync(join(tmpdir(),'paired-'));
const connected=performance.now();
const s={principal:'ember',project:'bench',revision:1,visit:'v1',run:'a1'};
const r=await Run.connect(root,s,()=>1710000000000,50000);
const t=r.grant(s);
const init=performance.now()-connected;
const plain=new DatabaseSync(':memory:');
plain.exec("CREATE VIRTUAL TABLE docs USING fts5(body,name UNINDEXED,tokenize='porter unicode61 remove_diacritics 2')");
for(const [id,b] of files){
 r.ingest(t,id,b);
 for(const c of chunkText(b.toString('utf8'),'text'))plain.prepare('INSERT INTO docs VALUES (?,?)').run(c.text,id);
}
r.rebuild(t);
const runSQL=plain.prepare('SELECT name FROM docs WHERE docs MATCH ? ORDER BY bm25(docs),rowid LIMIT 1');
const cases=plan.queries.map(([q,expected,category])=>{
 assert.match(q,/^[\p{L}\d]+$/u);
 const basic=runSQL.get('"'+q+'"*')?.name??null;
 const hits=r.search(t,q).hits;
 const adapted=hits[0]?.stream??null;
 for(const h of hits){
  const orig=files.find(([n])=>n===h.stream)[1];
  assert.deepEqual(Buffer.from(r.deliver(t,r.prepare(t,h))),orig.subarray(h.start,h.end));
 }
 return {q,category,expected,basic,adapted};
});
const comparison={method:plan.method,cases,basic:cases.filter(x=>x.basic===x.expected).length,adapted:cases.filter(x=>x.adapted===x.expected).length};
r.close();plain.close();
writeFileSync(join(output,'search-comparison.json'),JSON.stringify(comparison,null,2)+'\n');
console.log(comparison.basic,comparison.adapted,cases.length);
console.table(cases.filter(x=>x.basic!==x.adapted||x.adapted!==x.expected));
