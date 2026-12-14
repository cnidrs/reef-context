// Fresh, alternating control and candidate runs under one test parent.
// With --control only run a calibration on the baseline. No candidate credit.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {appendFileSync,existsSync,mkdirSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {DatabaseSync} from 'node:sqlite';

const root=fileURLToPath(new URL('../../',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const entries={control:'adapters/typescript/main.ts',catalog:'experiments/e3.6d/main.mjs'};
const clock=()=>process.hrtime.bigint();
const us=t=>Math.round(Number(clock()-t)/1000);
const probe=Buffer.from('READY7 alpha 123\n');
const plan=[{name:'compile',required:true,pipes:['out','err']}];
const addr=i=>{
  const suffix=String(i).padStart(2,'0');
  return {scope:{principal:'owner',project:'sample',run:'r'+suffix,visit:'visit',revision:'one'},handle:'h'+suffix};
};
const lines=(bytes)=>bytes.toString().trim().split(/\r?\n/).filter(Boolean).map(l=>JSON.parse(l));
function sizes(cwd,kind){
  const base=join(cwd,kind==='control'?'reef-v1':'reef-e36');
  const n=p=>statSync(p,{throwIfNoEntry:false})?.size??0;
  const file=join(base,kind==='control'?'wire.json':'catalog.db');
  assert(existsSync(file));
  let runBytes=0,runWal=0;
  for(const dir of readdirSync(base,{withFileTypes:true}).filter(d=>d.isDirectory())){
    const db=join(base,dir.name,'context.db');
    runBytes+=n(db);
    runWal+=n(db+'-wal');
  }
  const identity=kind==='catalog'?n(join(cwd,'.reef-e36-id')):0;
  return {metadata:n(file),catalogWal:n(file+'-wal'),identity,runBytes,runWal};
}
function childFor(dir,kind,witness){
  const launch=clock();
  const child=spawn(process.execPath,['--no-warnings',
    ...(witness?['--import',new URL('meter.mjs',import.meta.url).href]:[]),join(root,entries[kind])],
    {cwd:dir,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,TMP:dir,TEMP:dir,USERPROFILE:dir,HOME:dir},
      stdio:['pipe','pipe','pipe']});
  const finished=once(child,'close'),errors=[];
  const frames=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  child.stderr.on('data',b=>errors.push(b));
  const timer=setTimeout(()=>child.kill('SIGKILL'),90000);
  let calls=0,closed=false;
  return {
    launch,
    async send(request){
      calls++;
      child.stdin.write(JSON.stringify(request)+'\n');
      const line=await frames.next();
      assert(!line.done,'adapter exited before response to '+request.id);
      return JSON.parse(line.value);
    },
    async stop(){
      assert(!closed);
      closed=true;
      child.stdin.end();
      const [code,signal]=await finished;
      clearTimeout(timer);
      assert.equal(code,0);
      assert.equal(signal,null);
      assert((await frames.next()).done);
      const stats=lines(Buffer.concat(errors));
      assert.equal(stats.length,witness?calls:0);
      return stats;
    },
    async abort(){
      if(!closed){if(child.exitCode===null)child.kill('SIGKILL');await finished}
      clearTimeout(timer);
    }
  };
}
// Separate, unmetered tail after the timed pair. Check every retired scope and
// measure closed files before opening a read-only catalog connection.
async function retire(dir,kind,n){
  const child=childFor(dir,kind,false);
  const answers=[];
  try{
    const first=await child.send({v:1,id:'expire',op:'hello',at:100});
    assert(first.ok && first.id==='expire');
    answers.push(first);
    for(let i=0;i<n;i++){
      const id='retired'+i;
      const answer=await child.send({v:1,id,op:'attach',at:100,...addr(i),until:101});
      assert.equal(answer.id,id);
      assert.equal(answer.error,'retired');
      answers.push(answer);
    }
    await child.stop();
    const closed=sizes(dir,kind);
    let pending=null;
    if(kind==='catalog'){
      const db=new DatabaseSync(join(dir,'reef-e36','catalog.db'),{readOnly:true});
      try{
        pending=db.prepare("SELECT count(*) AS n FROM scopes WHERE status='retired' AND cleanup=1").get().n;
        assert.equal(pending,n);
      }finally{db.close()}
    }
    return {denials:n,pending,closed,replyHash:sha(JSON.stringify(answers))};
  }finally{await child.abort()}
}
async function trial(dir,kind,n,witness){
  mkdirSync(dir);
  let child=childFor(dir,kind,witness),seq=0;
  const rows=[],replies=[],meters=[];
  async function call(label,op,fields={},start=clock()){
    const id='q'+(++seq),q={v:1,id,at:1,op,...(op==='hello'?{}:addr(0)),...fields};
    const reply=await child.send(q);
    const latency=us(start);
    assert(reply.id===id&&reply.v===1);
    if(label==='denied')assert.equal(reply.error,'denied');
    else assert(reply.ok,label);
    if(op==='read')assert.equal(reply.ok.bytes,probe.toString('base64'));
    if(op==='search')assert.equal(reply.ok.hits.length,1);
    if(label==='receipt'||label==='rebuild')assert.equal(reply.ok.generation,1);
    rows.push({label,us:latency,...sizes(dir,kind)});
    replies.push(reply);
  }
  try{
    await call('start','hello',{},child.launch);
    for(let i=n-1;i>=0;i--)await call(i?'setup':'begin','begin',{...addr(i),until:90,expires:100,plan});
    const src={slot:0,pipe:'out'};
    const range={...src,start:0,end:probe.length};
    await call('put','put',{...src,start:0,bytes:probe.toString('base64')});
    await call('seal','seal',{...src,length:probe.length,sha256:sha(probe)});
    await call('rebuild','rebuild');
    await call('read','read',range);
    await call('search','search',{mode:'code',query:'READY7',take:2});
    await call('receipt','receipt');
    await call('hello','hello');
    await call('denied','rebuild',{handle:'other'});
    await call('advance','hello',{at:2});
    meters.push(...await child.stop());
    child=childFor(dir,kind,witness);
    await call('attach','attach',{at:2,until:90},child.launch);
    await call('coldRead','read',{...range,at:2},child.launch);
    meters.push(...await child.stop());
    if(witness){
      const i=rows.findIndex(r=>r.label==='hello');
      if(kind==='control'){
        assert.equal(meters[i].flush,2);
        assert.equal(meters[i].rename,1);
        assert.equal(meters[i].fileBytes,rows[i].metadata+7);
        assert.equal(meters[i].fileBytes,470+(n-1)*334);
      }
      assert(meters[rows.findIndex(r=>r.label==='read')].query>0);
      assert(meters[rows.findIndex(r=>r.label==='rebuild')].commit>0);
    }
    return {replies,rows,meters,closed:sizes(dir,kind)};
  }finally{await child.abort()}
}

const args=process.argv.slice(2);
const calibration=args.length===2&&args[1]==='--control';
assert(args.length===1||calibration,'node run.mjs NEW_DIR [--control]');
const out=resolve(args[0]),samples=[],kinds=calibration?['control']:['control','catalog'];
const engine=sha(readFileSync(join(root,'typescript/dist/engine.mjs')));
assert.equal(engine,'0a9b2ab0b4e8f0ebd7d9564c370eb45fd93dda57d4a45b91f0fb648c7e7bc4d3');
const candidateEngine=sha(readFileSync(join(root,'typescript/dist-e36d/engine.mjs')));
assert.equal(candidateEngine,'7001af131749eac9f06b24392e4400416273e7a90b5191925c0129d2d5db63cb');
assert.equal(sha(readFileSync(join(root,entries.catalog))),'6b1099b9e6d3f9a354417963fc75fdd890be84e249dc626899ab58f470294b37');
for(const kind of kinds)assert(existsSync(join(root,entries[kind])));
mkdirSync(out);
for(const n of [1,8,32]){
  for(let round=1;round<=(calibration?1:5);round++){
    let reference,tailReference;
    for(const kind of (round%2?kinds:[...kinds].reverse())){
      console.log(n,round,kind);
      const pair={};
      for(const which of round%2?['plain','metered']:['metered','plain']){
        const dir=join(out,[n,round,kind,which].join('-'));
        const item=await trial(dir,kind,n,which==='metered');
        reference??=item.replies;
        assert(isDeepStrictEqual(item.replies,reference),'reply divergence '+dir);
        pair[which]=item;
      }
      const {plain,metered}=pair;
      const calls=plain.rows.map((r,i)=>{
        assert.equal(r.label,metered.rows[i].label);
        const {label,us:meterUs,...witnessSize}=metered.rows[i];
        return {...r,meterUs,...metered.meters[i],witnessSize};
      });
      const record={n,round,kind,calls,closed:plain.closed,replyHash:sha(JSON.stringify(plain.replies))};
      if(!calibration){
        record.expiry=await retire(join(out,[n,round,kind,'plain'].join('-')),kind,n);
        tailReference??=record.expiry.replyHash;
        assert.equal(record.expiry.replyHash,tailReference);
      }
      samples.push(record);
      appendFileSync(join(out,'samples.jsonl'),JSON.stringify(record)+'\n');
    }
  }
}
const summary=[];
for(const kind of kinds)for(const n of [1,8,32]){
  const group=samples.filter(r=>r.kind===kind&&r.n===n);
  for(const label of new Set(group[0].calls.map(r=>r.label))){
    if(label==='setup')continue;
    const values=group.map(r=>r.calls.find(c=>c.label===label));
    const median=k=>{
      const v=values.map(r=>r[k]).sort((a,b)=>a-b);
      assert(v.every(x=>Number.isSafeInteger(x)&&x>=0));
      return v[Math.floor(v.length/2)];
    };
    const fields=['us','meterUs','metadata','catalogWal','identity','runBytes','runWal','fileBytes','flush','rename','commit','query'];
    summary.push({kind,n,label,...Object.fromEntries(fields.map(k=>[k,median(k)]))});
  }
}
const pairs=samples.length;
const calls=samples.reduce((s,r)=>s+r.calls.length,0);
const result={engine,candidateEngine,calibration,platform:process.platform,node:process.version,sqlite:process.versions.sqlite,
  pairs,calls,records:sha(readFileSync(join(out,'samples.jsonl'))),summary};
writeFileSync(join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');
console.log({calibration,pairs,calls});
