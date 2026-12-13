import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {corpus,key,probes,scope,sha} from './workloads.mjs';

const [root,name,layout,pin]=process.argv.slice(2);
assert.match(root,/^scratch[\\/]m{30}[a-zA-Z0-9]{6}$/);
assert(['baseline','mapped'].includes(layout));
const mapped=layout==='mapped';
const bundle=new URL(mapped?'./dist/mapped.mjs':'../candidate/dist/engine.mjs',import.meta.url);
assert.equal(sha(readFileSync(bundle)),pin);
const {Run}=await import(bundle);
const file=join(root,key,'context.db');
const files=corpus(name);
const byName=new Map(files.map(f=>[f.name,f]));
const now=()=>performance.now();
const disk={};
function snap(stage){
  const [db,wal,shm]=['','-wal','-shm'].map(s=>statSync(file+s,{throwIfNoEntry:false})?.size??0);
  disk[stage]={db,wal,shm,total:db+wal+shm};
}
function verifyRaw(r,k){
  for(const f of files){
    assert.deepEqual(r.info(k,f.name),{length:f.bytes,sealed:true,sha256:f.sha256});
    for(let i=0;i<f.bytes;i+=65536){
      const end=Math.min(i+65536,f.bytes);
      assert.deepEqual(Buffer.from(r.read(k,f.name,i,end).data),f.data.subarray(i,end));
    }
  }
}
function controls(r,k){
  return probes(name).map(([q,expected,kind])=>{
    const a=now(),reply=r.search(k,q),searchMs=now()-a;
    const top=reply.hits[0]?.stream??null;
    assert.equal(top,expected,q);
    assert.equal(reply.mode,kind==='code'?'identifier':'explore');
    assert.equal(reply.skipped,name==='original'?1:0);
    assert.equal(reply.exhaustive,kind==='code'&&!reply.skipped&&!reply.limited);
    if(kind==='code')assert.equal(reply.hits.length,expected?1:0);
    const bytes=Buffer.byteLength(JSON.stringify(reply));
    assert(bytes<=16384);
    const hits=reply.hits.map(hit=>{
      const f=byName.get(hit.stream);
      assert.deepEqual(hit.scope,scope);
      assert.equal(hit.sha256,f.sha256);
      assert(hit.start>=0&&hit.start<hit.end&&hit.end<=f.bytes);
      const data=Buffer.from(r.deliver(k,r.prepare(k,hit)));
      assert.deepEqual(data,f.data.subarray(hit.start,hit.end));
      if(kind==='code')assert.equal(data.toString(),q);
      else assert(data.toString().replaceAll('\r\n','\n').includes(hit.snippet));
      const {snippet,...ref}=hit;
      return {...ref,deliveredSHA:sha(data),snippetSHA:sha(snippet)};
    });
    return {searchMs,query:{q,kind,expected,top,bytes,replySHA:sha(JSON.stringify(reply)),hits}};
  });
}
function expectedCodes(f){
  const result=[];
  const text=f.data.toString('utf8');
  if(text.includes('\0')||!Buffer.from(text).equals(f.data))return result;
  let offset=0;
  for(const token of text.split(/([^\p{L}\p{N}\p{M}_-]+)/u)){
    const end=offset+Buffer.byteLength(token);
    if(/^[A-Za-z0-9_-]{2,96}$/.test(token)&&/\d/.test(token)&&/[A-Za-z]/.test(token)){
      result.push({start:offset,end,token});
    }
    offset=end;
  }
  assert.equal(offset,f.bytes);
  return result;
}
function inspect(){
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const scalar=sql=>Object.values(db.prepare(sql).get())[0];
    const projection=mapped?'refs_b JOIN source_refs_b USING(source)':'refs_b';
    const point=db.prepare(`SELECT stream,start,end,sha256 FROM ${projection} WHERE source=? AND ord=?`);
    const refs=db.prepare(`SELECT source,ord,stream,start,end,sha256,token FROM ${projection}
      LEFT JOIN codes_b USING(source,ord) ORDER BY source,ord`).all();
    const bodies=new Map(db.prepare('SELECT source_id,ord,body FROM chunks').all()
      .map(c=>[`${c.source_id}:${c.ord}`,c.body]));
    const sources=new Map(db.prepare('SELECT id,label FROM sources').all().map(s=>[s.id,s.label]));
    const expected=new Map(files.map(f=>[f.name,expectedCodes(f)]));
    const codes=scalar('SELECT count(*) FROM codes_b');
    const chunks=bodies.size;
    assert.equal(codes,[...expected.values()].reduce((n,v)=>n+v.length,0));
    assert.equal(chunks,scalar('SELECT count(*) FROM chunks'));
    assert.equal(chunks,scalar('SELECT count(*) FROM chunks_tri'));
    assert.equal(refs.length,chunks+codes);
    assert.equal(refs.length,scalar('SELECT count(*) FROM refs_b'));
    assert.equal(sources.size,new Set(refs.map(r=>r.source)).size);
    if(mapped)assert.equal(sources.size,scalar('SELECT count(*) FROM source_refs_b'));
    const hash=createHash('sha256');
    let repeatedBytes=0;
    for(const r of refs){
      const f=byName.get(r.stream);
      assert.equal(sources.get(r.source),r.stream);
      assert.equal(r.sha256,f.sha256);
      assert(r.start>=0&&r.end<=f.bytes&&r.end>r.start);
      const raw=f.data.subarray(r.start,r.end);
      if(r.ord<0){
        assert.deepEqual(expected.get(r.stream)[-r.ord-1],{token:r.token,start:r.start,end:r.end});
        assert.deepEqual(raw,Buffer.from(r.token));
      }else{
        assert.equal(r.token,null);
        assert.equal(raw.toString().replaceAll('\r\n','\n'),bodies.get(`${r.source}:${r.ord}`));
      }
      repeatedBytes+=Buffer.byteLength(r.stream)+64;
      hash.update(JSON.stringify([r.source,r.ord,r.stream,r.start,r.end,r.sha256,r.token])+'\n');
    }
    for(const label of sources.values())repeatedBytes-=Buffer.byteLength(label)+64;
    const pointBatches=[];
    for(let round=0;round<3;round++){
      const a=now();
      const found=refs.map(r=>point.get(r.source,r.ord));
      pointBatches.push(now()-a);
      for(const [i,row] of found.entries()){
        const {stream,start,end,sha256}=refs[i];
        assert.deepEqual({...row},{stream,start,end,sha256});
      }
    }
    const page=scalar('PRAGMA page_size'),free=scalar('PRAGMA freelist_count');
    const trees=db.prepare('SELECT name,count(*) pages,sum(payload) payload,sum(unused) unused FROM dbstat GROUP BY name ORDER BY name').all();
    const links=trees.filter(row=>row.name.includes('refs_b'));
    const sum=(rows,k)=>rows.reduce((n,row)=>n+row[k],0);
    assert.equal((sum(trees,'pages')+free)*page,disk.closed.db);
    const parity={sources:sources.size,chunks,codes,refs:refs.length,orderedReferencesSHA:hash.digest('hex')};
    return {parity,pointBatches,repeatedBytes,page,free,trees,refAllocated:page*sum(links,'pages'),
      refPayload:sum(links,'payload'),journal:scalar('PRAGMA journal_mode')};
  }finally{db.close()}
}

const clock=()=>1000;
let r=await Run.connect(root,scope,clock,30000),k=r.grant(scope);
snap('open');
const ms={};
let a=now();
for(const f of files)r.ingest(k,f.name,f.data);
ms.ingest=now()-a;
snap('ingested');
a=now();
r.rebuild(k);
ms.index=now()-a;
snap('indexed');
a=now();
const first=r.search(k,'MISMATCH');
ms.first=now()-a;
const hit=first.hits[0];
const warmSearch=[],warmFetch=[];
function fetchHit(){
  const start=now();
  const data=r.deliver(k,r.prepare(k,hit));
  const ms=now()-start;
  assert.deepEqual(Buffer.from(data),byName.get(hit.stream).data.subarray(hit.start,hit.end));
  return ms;
}
ms.firstFetch=fetchHit();
for(let i=0;i<30;i++){
  a=now();
  const reply=r.search(k,'MISMATCH');
  warmSearch.push(now()-a);
  assert.deepEqual(reply,first);
}
for(let i=0;i<30;i++)warmFetch.push(fetchHit());
snap('queried');
a=now();r.close();ms.close=now()-a;
snap('closed');
assert.equal(disk.closed.total,disk.closed.db);
const inspection=inspect();
r=await Run.connect(root,scope,clock);k=r.grant(scope);
assert.deepEqual(r.search(k,'MISMATCH'),first);
verifyRaw(r,k);
const queries=controls(r,k);
r.close();
const parity={...inspection.parity,queries:queries.map(x=>x.query),
  files:files.map(({name,bytes,sha256})=>({name,bytes,sha256}))};
const {parity:counts,...storage}=inspection;
process.stdout.write(JSON.stringify({name,layout,pin,ms,disk,storage,warmSearch,warmFetch,
  controlMs:queries.map(x=>x.searchMs),parity}));
