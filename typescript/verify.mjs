import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,statSync,readdirSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Run} from './dist/engine.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const size=v=>Buffer.byteLength(JSON.stringify(v));
const scope=(run)=>({principal:'ember',project:'synthetic',visit:'v1',run,revision:1});
const prefix=Buffer.from([0,23,43,240,159,159,149,128,255]);
const info=JSON.parse(readFileSync('./contract.json','utf8'));
const manifest=JSON.parse(readFileSync('./acceptance/evidence-sha256.json','utf8'));
const [fixtures,result]=process.argv.slice(2).map(p=>resolve(p));
const read=name=>readFileSync(join(fixtures,name));
const clockStart=1700000000000;
let now=clockStart;
const clock=()=>now;
async function open(root,id,ttl){
 const r=await Run.connect(root,scope(id),clock,ttl);
 return [r,r.grant(scope(id))];
}
if(process.argv[4]==='crash-writer'){
 const [r,t]=await open(fixtures,'resume',20000);
 r.open(t,'partial');r.append(t,'partial',0,prefix);
 // Out-of-band fault barrier, before the synthetic caller receives an acknowledgement.
 process.stdout.write('barrier');setInterval(()=>{},1000);
}else if(process.argv[4]==='fresh-reader'){
 const [r,t]=await open(fixtures,'resume');
 const got=r.read(t,'partial',0,prefix.length);assert.equal(got.sealed,false);
 assert.deepEqual(Buffer.from(got.data),prefix);assert.equal(got.sha256,null);
 // The only source is open. A ready generation must withhold its prefix.
 r.rebuild(t);
 const page=r.search(t,'Q851');
 assert.deepEqual([r.receipt(t).index,page.generation,page.skipped,page.exhaustive,page.hits],
                  ['ready',1,1,false,[]]);
 assert.deepEqual(r.read(t,'partial',0,prefix.length),got);
 assert.throws(()=>r.seal(t,'partial',prefix.length+1,hash(prefix)));
 assert.equal(r.receipt(t).index,'ready');
 assert.throws(()=>r.read(t,'partial',0,prefix.length+1));
 assert.equal(r.receipt(t).workload,'unknown');
 r.close();console.log('checked');
}else{
 const stats={runtime:process.version,platform:process.platform,contractHash:hash(readFileSync('./contract.json')),bundle:hash(readFileSync('./dist/engine.mjs')),checks:[]};
 const report=(id,obs)=>{assert.ok(info.cases.some(x=>x.id===id));stats.checks.push({id,...obs});console.log(id,'verified')};
 const root=mkdtempSync(join(tmpdir(),'reef-B-'));
 const start=performance.now();
 let [r,t]=await open(root,'batch',100000);
 for(const [i,code] of [0,7,0].entries()){
   const p=spawnSync(process.execPath,['-e',[
     "console.log('begin');console.error('amberwarning')",
     "console.error('midfailure');process.exitCode=7",
     "console.log('finished')"][i]],{cwd:root,timeout:5000});
   assert.equal(p.status,code);
   r.record(t,i,p.status,p.stdout,p.stderr);
 }
 r.close();[r,t]=await open(root,'batch');
 const receipt=r.receipt(t);
 const verifyStatus=x=>{assert.deepEqual(x.commands.map(y=>y.exit),[0,7,0]);assert.equal(x.workload,'failed')};
 verifyStatus(receipt);
 report('C01',{receipt});
 const bytes=(run,t,id)=>{
   const metadata=run.info(t,id);
   const list=[];
   let i=0;
   do {const n=Math.min(i+32761,metadata.length),p=run.read(t,id,i,n);assert.equal(p.sealed,true);list.push(p.data);i=n}while(i<metadata.length)
   const body=Buffer.concat(list);assert.equal(hash(body),metadata.sha256);return body;
 };
 const warning=bytes(r,t,'cmd:0:stderr').toString();
 assert.equal(warning,'amberwarning\n');assert.equal(bytes(r,t,'cmd:0:stdout').toString(),'begin\n');
 assert.equal(bytes(r,t,'cmd:1:stderr').toString(),'midfailure\n');
 r.rebuild(t);assert.equal(r.search(t,'amberwarning').hits[0].stream,'cmd:0:stderr');
 report('C02',{firstStderr:warning,streams:6});
 r.close();
 let [all,pass]=await open(root,'corpus',100000);
 const ingestStart=performance.now();
 for(const f of manifest.files){
   const body=read(f.name);
   assert.equal(hash(body),f.sha256);all.ingest(pass,f.name,body);
 }
 stats.ingestMs=performance.now()-ingestStart;
 assert.equal(all.receipt(pass).workload,'unknown');
 assert.throws(()=>all.search(pass,'MISMATCH'),/index_pending/);
 assert.deepEqual(bytes(all,pass,'mixed.bin'),read('mixed.bin'));
 const indexStart=performance.now();all.rebuild(pass);
 stats.indexMs=performance.now()-indexStart;all.close();
 [all,pass]=await open(root,'corpus');
 const verifyRaw=(b,f)=>{assert.equal(b.length,f.bytes);assert.equal(hash(b),f.sha256);assert.deepEqual(b,read(f.name))};
 const rawResults=[];
 for(const f of manifest.files){
  const b=bytes(all,pass,f.name);
  verifyRaw(b,f);
  rawResults.push({name:f.name,bytes:b.length,sha256:hash(b)});
 }
 report('C03',{total:rawResults.length,bytes:rawResults.reduce((a,x)=>a+x.bytes,0),streams:rawResults});
 const [prior,tp]=await open(root,'prior',100000);
 const [current,tc]=await open(root,'current',100000);
 prior.ingest(tp,'same',read('prior.log'));prior.rebuild(tp);
 current.ingest(tc,'same',read('current.log'));current.rebuild(tc);
 const present=prior.search(tp,'quasar'),miss=current.search(tc,'quasar');
 const checkMiss=x=>{assert.equal(x.status,'ready');assert.equal(x.limited,false);assert.deepEqual(x.hits,[])};
 assert.equal(present.hits.length,1);checkMiss(miss);
 assert.equal(current.search(tc,'healthy').hits.length,1);
 assert.throws(()=>current.search(tp,'quasar'),/unavailable/);
 report('C04',{previous:present.hits.length,current:miss.hits.length,currentControl:1});
 prior.close();current.close();
 const firstStart=performance.now(),result1=all.search(pass,'MISMATCH');
 stats.firstSearchMs=performance.now()-firstStart;stats.warmSearchMs=[];
 for(let i=0;i<30;i++){const at=performance.now(),res=all.search(pass,'MISMATCH');stats.warmSearchMs.push(performance.now()-at);assert.deepEqual(res,result1)}
 const hit=result1.hits[0];assert.equal(hit.stream,'worker.log');
 assert.equal(result1.status,'text_only');assert.equal(result1.skipped,1);
 const interval=Buffer.from(all.deliver(pass,all.prepare(pass,hit)));
 const orig=read('worker.log');
 assert.deepEqual(interval,orig.subarray(hit.start,hit.end));assert.equal(hit.sha256,hash(orig));
 assert.ok(interval.includes('worker 2167 completed MISMATCH expected 17 received 18'));
 report('C05',{result:result1,bytes:size(result1),originalBytes:orig.length,citationBytes:interval.length});
 const tool=spawn(process.execPath,['verify.mjs',root,result,'crash-writer'],{stdio:['ignore','pipe','inherit']});
 const exit=once(tool,'exit');
 const timeout=setTimeout(()=>tool.kill(),12000);
 let observed=false;
 try{const [buf]=await once(tool.stdout,'data');assert.equal(buf.toString(),'barrier');observed=true;}finally{tool.kill();clearTimeout(timeout)}
 const [code,signal]=await exit;assert.ok(observed&&code!==0);
 const test=spawnSync(process.execPath,['verify.mjs',root,result,'fresh-reader'],{encoding:'utf8',timeout:12000});
 assert.equal(test.status,0,test.stderr);assert.match(test.stdout,/checked/);assert.notEqual(test.pid,tool.pid);
 report('C06',{writer:tool.pid,reader:test.pid,code,signal,observed,unsealedPrefix:prefix.length});
 const ticket=all.prepare(pass,hit);
 all.rebuild(pass);
 assert.throws(()=>all.deliver(pass,ticket),/unavailable/);
 assert.equal(all.search(pass,'MISMATCH').generation,2);
 for(const f of manifest.files)verifyRaw(bytes(all,pass,f.name),f);
 report('C07',{beforeIndex:'exact bytes available, search pending',checkedAfterRebuild:20,stalePreview:'withheld'});
 const token=all.prepare(pass,hit);
 for(const wrong of [{principal:'inka'},{visit:'v2'},{revision:2},{run:'new'},{project:'other'}]){
  assert.throws(()=>all.grant({...scope('corpus'),...wrong}),/unavailable/);
 }
 all.revoke();
 assert.throws(()=>all.deliver(pass,token),/unavailable/);
 const previous=pass;
 pass=all.grant(scope('corpus'));
 assert.throws(()=>all.deliver(pass,token),/unavailable/);
 assert.throws(()=>all.search(previous,'MISMATCH'),/unavailable/);
 const onceKey=all.prepare(pass,hit);
 assert.deepEqual(Buffer.from(all.deliver(pass,onceKey)),interval);
 assert.throws(()=>all.deliver(pass,onceKey),/unavailable/);
 report('C08',{wrongBindings:5,stalePermit:'denied',reusedPreview:'denied',freshPreview:'delivered'});
 const ttlRoot=mkdtempSync(join(tmpdir(),'reef-ttl-'));
 const [expiry,te]=await open(ttlRoot,'exp',10);expiry.ingest(te,'log',read('prior.log'));expiry.ingest(te,'code',Buffer.from('Q-509'));expiry.rebuild(te);
 assert.equal(expiry.search(te,'Q-509').hits.length,1);
 now+=9;checkMiss(expiry.search(te,'totallyunrelatedquery'));
 now++;assert.throws(()=>expiry.search(te,'quasar'),/unavailable/);
 assert.throws(()=>expiry.ingest(te,'log',read('prior.log')),/unavailable/);
 expiry.close();
 await assert.rejects(open(ttlRoot,'exp'),/unavailable/);
 await assert.rejects(open(ttlRoot,'exp',100),/EEXIST/);
 const reader=new DatabaseSync(join(ttlRoot,readdirSync(ttlRoot)[0],'context.db'),{readOnly:true});
 for(const tab of ['capture_streams','capture_parts','refs_b','codes_b','commands_b','sources','chunks'])
    assert.equal(reader.prepare('SELECT COUNT(*) n FROM '+tab).get().n,0);
 reader.close();
 report('C09',{retired:true,logicalRowsRemoved:true,recreation:'denied',idleExpiry:'not implemented',erasure:'not claimed'});
 const [dense,td]=await open(root,'dense',100000);
 for(let i=0;i<24;i++)dense.ingest(td,'id'+i,Buffer.from('budgetneedle '+'d'.repeat(3400)));
 dense.rebuild(td);const output=dense.search(td,'budgetneedle');
 assert.ok(output.limited&&output.hits.length>0&&output.hits.length<24&&size(output)<=16384);
 for(const h of output.hits)assert.ok(Buffer.from(dense.deliver(td,dense.prepare(td,h))).includes('budgetneedle'));
 for(const x of ['rows.json','oversized.json']){
   const allRows=JSON.parse(bytes(all,pass,x));assert.deepEqual(allRows,JSON.parse(read(x)));
 }
 report('C10',{replyBytes:size(output),returned:output.hits.length,limited:true,matchingSources:24,wholeHits:true,jsonPaging:'not implemented'});
 dense.retire();dense.close();
 const [reopened,tr]=await open(root,'resume');
 reopened.append(tr,'partial',0,prefix);
 const changed=Buffer.from(prefix);changed[0]=1;
 assert.throws(()=>reopened.append(tr,'partial',0,changed));
 assert.equal(reopened.info(tr,'partial').length,prefix.length);
 reopened.seal(tr,'partial',prefix.length,hash(prefix));
 assert.deepEqual(bytes(reopened,tr,'partial'),prefix);
 report('C11',{identical:'accepted once',conflict:'rejected',bytes:prefix.length});
 reopened.close();
 const broken=read('mixed.bin');broken[0]^=1;
 assert.throws(()=>verifyRaw(broken,manifest.files.find(x=>x.name==='mixed.bin')),assert.AssertionError);
 assert.throws(()=>verifyStatus({commands:[{exit:0}],workload:'passed'}),assert.AssertionError);
 assert.throws(()=>checkMiss(present),assert.AssertionError);
 report('C12',{rejectedMutations:3});
 const [exact,tx]=await open(root,'strict',100000);
 const data=Buffer.from('Ω\r\n'+' '.repeat(4090)+'AX-5492 RM_0702 xRM_0702 RM_0702old éRM_0702 RM_0702-5\r\nAX-5492');
 exact.ingest(tx,'compiler',data);exact.rebuild(tx);
 const controls=[['AX-5492',2],['RM_0702',1],['xRM_0702',1],['RM_0702old',1],['RM_0702-5',1],['AX-5493',0],['ax-5492',0],['RM_0703',0],['RM_070',0]];
 for(const [q,n] of controls){
   const res=exact.search(tx,q);
   assert.equal(res.mode,'identifier');assert.equal(res.hits.length,n,q);
   for(const h of res.hits){
      const match=Buffer.from(exact.deliver(tx,exact.prepare(tx,h)));
      assert.deepEqual(match,data.subarray(h.start,h.end));assert.equal(match.toString(),q);
   }
 }
 assert.throws(()=>exact.search(tx,'show RM_0703'),/one supported/);
 stats.identifierControls=controls;stats.rejectedComposite=true;exact.close();
 all.close();
 assert.deepEqual(stats.checks.map(c=>c.id),info.cases.map(c=>c.id));
 stats.durationMs=performance.now()-start;
 stats.maxRssKiB=process.resourceUsage().maxRSS;
 writeFileSync(join(result,'candidate.json'),JSON.stringify(stats,null,2)+'\n');
}
