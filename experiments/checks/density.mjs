// Parent's independent local probes, separate from the normative suite.
// Usage: node density.mjs <dist/engine.mjs> <new-result.json>
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const file=resolve(process.argv[2]),dest=resolve(process.argv[3]);
const sha=x=>createHash('sha256').update(x).digest('hex');
const {Run}=await import(pathToFileURL(file));
const samples=[];
for(const variant of ['repeated','distinct']){
 for (const count of [65535,65536,65537]){
  const bytes=Buffer.from(Array.from({length:65537},(_,i)=>i>=count?'waited ':variant==='distinct'?'Z'+String(i).padStart(5,'0')+' ':'Z00000 ').join(''));
  assert.equal(bytes.length,458759);
  const root=mkdtempSync(join(tmpdir(),'rf23d-'));
  const scope={principal:'ember',project:'synthetic',visit:'v1',revision:1,run:'dtest'};
  let r=await Run.connect(root,scope,()=>1000,60000),t=r.grant(scope);
  r.ingest(t,'prior.log',Buffer.from('perfectcircle\n'));
  r.rebuild(t);assert.equal(r.search(t,'perfectcircle').hits[0].stream,'prior.log');
  r.ingest(t,'heavy.log',bytes);
  let rebuild='ok';try{r.rebuild(t)}catch(e){rebuild=e.message}
  r.close();r=await Run.connect(root,scope,()=>1002);t=r.grant(scope);
  const got=[];
  for (let off=0;off<bytes.length;off+=65536)got.push(Buffer.from(r.read(t,'heavy.log',off,Math.min(off+65536,bytes.length)).data));
  assert.deepEqual(Buffer.concat(got),bytes);
  const obs={variant,count,length:bytes.length,sha256:sha(bytes),rawRecovered:true,rebuild,receipt:r.receipt(t).index};
  try{
   const guide=r.search(t,'perfectcircle');obs.otherStream=guide.hits[0]?.stream??'missing';
   const code=variant==='distinct'?'Z'+String(count-1):'Z00000';
   const ans=r.search(t,code);
   obs.hitCount=ans.hits.length;obs.limited=ans.limited;obs.encodedLength=Buffer.byteLength(JSON.stringify(ans));
   assert.ok(obs.encodedLength<=16384);
   for(const h of ans.hits){
    assert.equal(h.stream,'heavy.log');assert.equal(h.sha256,obs.sha256);
    assert.equal(bytes.subarray(h.start,h.end).toString(),code);
    assert.deepEqual(Buffer.from(r.deliver(t,r.prepare(t,h))),bytes.subarray(h.start,h.end));
   }
   if(variant==='distinct' && ans.hits.length)assert.equal(ans.hits[0].start,7*(count-1));
   obs.nextCode=r.search(t,'Z'+count).hits.length;
  }catch(e){if(e.code==='ERR_ASSERTION')throw e;obs.searchError=e.message}
  samples.push(obs);r.close();
 }
}
const summary={pin:sha(readFileSync(file)),samples};
writeFileSync(dest,JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
for(const s of samples)console.log(s.variant,s.count,s.rebuild,s.otherStream,s.hitCount,s.limited,s.nextCode,s.searchError);
