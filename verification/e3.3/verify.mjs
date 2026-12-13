/** Verify file bytes, all generated traces and the relationship of citations to raw inputs. */
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {inventory,sha,vectors,interruptions} from './vectors.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const load=f=>readFileSync(join(root,f));
const raw=load('manifest.sha256');
const names=raw.toString('utf8').trimEnd().split('\n').map(line=>{
  const m=/^([a-f0-9]{64})  ([a-z0-9.-]+)$/.exec(line);
  assert(m,'bad manifest row');assert.equal(sha(load(m[2])),m[1],m[2]);return m[2];
});
assert.deepEqual(names,readdirSync(root).filter(f=>f!=='manifest.sha256').sort());
const pins=JSON.parse(load('golden.json'));
assert.deepEqual(inventory(),pins);
const stats={manifest:sha(raw),files:names.length,scenarios:Object.keys(vectors).length,requests:0,
  restarts:0,kills:0,readChecks:0,releasedRanges:0,hits:0,rebuilds:0,queries:0};
const key=(scope,p)=>[scope.run,p.slot,p.pipe].join('/');
for(const steps of Object.values(vectors)){
  const sources=new Map(),tickets=new Map();
  for(const {request:q,reply:r,restart} of steps){
    if(restart){stats.restarts++;if(restart==='kill')stats.kills++;continue}
    stats.requests++;
    if(r.error)continue;
    const id=key(q.scope,q),b=sources.get(id)??Buffer.alloc(0);
    if(q.op==='put'){
      const part=Buffer.from(q.bytes,'base64');
      if(q.start===b.length)sources.set(id,Buffer.concat([b,part]));
      else assert(b.subarray(q.start,q.start+part.length).equals(part));
    }
    if(q.op==='seal'){
      assert.equal(q.length,b.length);assert.equal(q.sha256,sha(b));sources.set(id,b);
    }
    if(q.op==='rebuild')stats.rebuilds++;
    if(q.op==='search'){
      stats.queries++;
      for(const h of r.ok.hits){
        assert.deepEqual(h.scope,q.scope);
        const orig=sources.get(key(h.scope,h));
        assert.equal(h.sha256,sha(orig));
        assert(orig.subarray(h.start,h.end).equals(Buffer.from(q.query)));
        stats.hits++;
      }
    }
    if(q.op==='preview')tickets.set(q.id,q.ref);
    if(q.op==='read'||q.op==='release'){
      const ref=q.op==='read'?q:tickets.get(q.ticket);
      const orig=sources.get(key(ref.scope,ref));
      assert.equal(r.ok.sha256,sha(orig));assert.equal(r.ok.length,orig.length);
      assert.equal(r.ok.bytes,orig.subarray(ref.start,ref.end).toString('base64'));
      if(q.op==='read')stats.readChecks++;else stats.releasedRanges++;
    }
  }
}
for(const {branches} of Object.values(interruptions))
  assert.deepEqual(branches.before.map(x=>x.request),branches.after.map(x=>x.request));
console.log(JSON.stringify(stats,null,2));

