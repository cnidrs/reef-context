import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Run} from './dist/engine.mjs';

const [dir,count]=process.argv.slice(2);
const n=Number(count);
const s={principal:'ember',project:'project',visit:'review',revision:1,run:'density'};
const run=await Run.connect(dir,s,()=>1010);
try{
  const k=run.grant(s);
  const index=run.receipt(k).index;
  assert.equal(index,'ready');
  const other=run.search(k,'harborsignal').hits[0];
  assert.equal(other.stream,'other.log');
  assert.equal(Buffer.from(run.deliver(k,run.prepare(k,other))).toString(),'harborsignal');
  const hits=run.search(k,'A1');
  assert.equal(hits.limited,true);
  assert.equal(hits.exhaustive,false);
  assert.equal(hits.hits.length,16);
  for(const [i,hit] of hits.hits.entries()){
    assert.equal(hit.start,3*i);
    assert.equal(Buffer.from(run.deliver(k,run.prepare(k,hit))).toString(),'A1');
  }
  const bytes=run.info(k,'dense.log').length;
  const parts=[];
  for(let i=0;i<bytes;i+=65536)parts.push(run.read(k,'dense.log',i,Math.min(bytes,i+65536)).data);
  const raw=Buffer.concat(parts);
  assert.deepEqual(raw,Buffer.from('A1 '.repeat(n)+'xy '.repeat(65537-n)));
  const sha256=createHash('sha256').update(raw).digest('hex');
  assert.equal(sha256,run.info(k,'dense.log').sha256);
  console.log(JSON.stringify({index,bytes,sha256,other:other.stream,readBackExact:true,returned:hits.hits.length}));
}finally{run.close()}
