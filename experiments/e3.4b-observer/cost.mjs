// Alternate plain and metered processes using identical fresh, single-owner stores.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hrtime} from 'node:process';
import {setup,worker,sha} from './process.mjs';
import {snapshot} from './state.mjs';
const out=setup();
const data=Buffer.from('READY7 alpha 123\n');
const plan=[{name:'compile',required:true,pipes:['out','err']}];
function address(i){
  const label=String(i).padStart(2,'0');
  return {scope:{principal:'owner',project:'sample',run:'r'+label,visit:'visit',revision:'one'},handle:'h'+label};
}
async function trial(scopes,trial,meter){
  const dir=join(out,[scopes,trial,meter?'meter':'plain'].join('-'));
  mkdirSync(dir);
  const records=[],observations=[];
  let next=0;
  const start=hrtime.bigint();
  let child=worker(dir,meter);
  async function call(label,op,fields={},begin=hrtime.bigint()){
    const id='q'+(++next);
    const q={v:1,at:1,op,id,...(op==='hello'?{}:address(0)),...fields};
    const reply=await child.send(q);
    const us=Number(hrtime.bigint()-begin)/1000;
    assert.equal(reply.id,id);
    if(label==='denied')assert.equal(reply.error,'denied');
    else assert(reply.ok,JSON.stringify(reply));
    if(op==='search')assert.equal(reply.ok.hits.length,1);
    if(op==='read')assert.equal(reply.ok.bytes,data.toString('base64'));
    if(op==='receipt')assert.equal(reply.ok.generation,1);
    const wire=readFileSync(join(dir,'reef-v1','wire.json'));
    records.push({label,us:Math.round(us),size:wire.length,store:sha(wire),reply:sha(JSON.stringify(reply))});
  }
  async function stop(){
    const measured=await child.stop();
    child=null;
    if(meter)observations.push(...measured.trim().split('\n').map(line=>JSON.parse(line)));
  }
  try{
    await call('start','hello',{},start);
    // Populate all but the target before measuring the final begin.
    for(let i=scopes-1;i>=0;i--)await call(i?'setup':'begin','begin',{...address(i),plan,until:90,expires:100});
    const pipe={slot:0,pipe:'out'};
    await call('put','put',{...pipe,start:0,bytes:data.toString('base64')});
    await call('seal','seal',{...pipe,length:data.length,sha256:sha(data)});
    await call('rebuild','rebuild');
    await call('read','read',{...pipe,start:0,end:data.length});
    await call('search','search',{mode:'code',query:'READY7',take:2});
    await call('receipt','receipt');
    await call('hello','hello');
    await call('denied','rebuild',{handle:'other'});
    await stop();
    const launch=hrtime.bigint();
    child=worker(dir,meter);
    await call('coldAttach','attach',{until:90},launch);
    await stop();
  }finally{if(child)await child.stop()}
  if(meter){
    assert.equal(observations.length,records.length);
    records.forEach((r,i)=>{
      const m=observations[i];
      if(r.label!=='start'){
        assert.equal(m.bytes,r.size+7);
        assert.equal(m.snapshot,r.size);
        assert.equal(m.flush,2);
        assert.equal(m.rename,1);
      }
      if(r.label==='read')assert(m.query>0);
    });
  }
  return {records,observations,final:sha(JSON.stringify(snapshot(dir,new Map())))};
}

const samples=[];
for(const count of [1,8,32]){
  for(let round=1;round<=5;round++){
    const pair={};
    for(const which of round%2?['plain','meter']:['meter','plain']){
      pair[which]=await trial(count,round,which==='meter');
    }
    const {plain,meter}=pair;
    const stable=x=>x.records.map(({us,...rest})=>rest);
    assert.deepEqual(stable(plain),stable(meter));
    assert.equal(plain.final,meter.final);
    samples.push({count,round,first:round%2?'plain':'meter',final:plain.final,
      calls:plain.records.map(({us,...r},i)=>({...r,plainUs:us,meterUs:meter.records[i].us,...meter.observations[i]}))});
  }
}
const summary=[];
for(const count of [1,8,32]){
  const rows=samples.filter(r=>r.count===count).flatMap(r=>r.calls);
  for(const label of new Set(rows.map(r=>r.label))){
    if(label==='setup'||label==='start')continue;
    const series=rows.filter(r=>r.label===label);
    assert.equal(series.length,5);
    const stable=k=>{
      const values=new Set(series.map(r=>r[k]));
      assert.equal(values.size,1,k);
      return series[0][k];
    };
    const median=k=>series.map(r=>r[k]).sort((a,b)=>a-b)[2];
    summary.push({count,label,bytes:stable('bytes'),flush:stable('flush'),rename:stable('rename'),
      query:stable('query'),plainUs:median('plainUs'),meterUs:median('meterUs')});
  }
}
writeFileSync(join(out,'cost.json'),JSON.stringify({node:process.version,sqlite:process.versions.sqlite,
  platform:process.platform,arch:process.arch,summary,samples})+'\n');
console.table(summary.filter(r=>['hello','coldAttach','read'].includes(r.label)));
