// Five cold starts of the packaged engine. Local costs, not model or token costs.
import {readFileSync,readdirSync,writeFileSync,statSync,mkdtempSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const sha=b=>createHash('sha256').update(b).digest('hex');
const [fixtures,dir]=process.argv.slice(2).map(s=>resolve(s));
const median=vs=>vs.slice().sort((a,b)=>a-b)[Math.floor(vs.length/2)];
function disk(dir){
 return readdirSync(dir,{withFileTypes:true}).reduce((n,f)=>n+(f.isDirectory()?disk(join(dir,f.name)):statSync(join(dir,f.name)).size),0);
}
if(process.argv[4]==='trial'){
 const a=performance.now();
 const {Run}=await import('./dist/engine.mjs');
 const root=mkdtempSync(join(tmpdir(),'mb-'));
 const s={principal:'ember',project:'project',visit:'review',revision:1,run:'fixture'};
 const run=await Run.connect(root,s,()=>1000,30000);const t=run.grant(s);
 const metric={startToOpenMs:performance.now(),importAndOpenMs:performance.now()-a};
 const inputs=JSON.parse(readFileSync('acceptance/evidence-sha256.json')).files.map(f=>({name:f.name,bytes:readFileSync(join(fixtures,f.name))}));
 metric.inputBytes=inputs.reduce((sum,row)=>sum+row.bytes.length,0);
 const start=performance.now();
 for(const f of inputs)run.ingest(t,f.name,f.bytes);
 const saved=performance.now();
 run.rebuild(t);const indexed=performance.now();
 const reply=run.search(t,'MISMATCH');
 const queried=performance.now();
 const ref=reply.hits[0];assert.equal(ref.stream,'worker.log');
 const exact=run.deliver(t,run.prepare(t,ref));
 const fetched=performance.now();
 assert.ok(Buffer.from(exact).includes('worker 2167 completed MISMATCH'));
 const warm=[];
 for(let i=0;i<30;i++){
  const now=performance.now();const again=run.search(t,'MISMATCH');warm.push(performance.now()-now);assert.deepEqual(again,reply);
 }
 Object.assign(metric,{storeMs:saved-start,indexMs:indexed-saved,firstQueryMs:queried-indexed,readMs:fetched-queried,
  warmMedianMs:median(warm),replyBytes:Buffer.byteLength(JSON.stringify(reply)),exactBytes:exact.length});
 run.close();metric.storeBytes=disk(root);metric.peakKiB=process.resourceUsage().maxRSS;
 console.log(JSON.stringify(metric));
}else{
 const trials=[];
 for(let n=0;n<5;n++){
   const proc=spawnSync(process.execPath,['measure.mjs',fixtures,dir,'trial'],{encoding:'utf8',timeout:60000});
   assert.equal(proc.status,0,proc.stderr);
   trials.push(JSON.parse(proc.stdout));
 }
 const medians=Object.fromEntries(Object.keys(trials[0]).map(k=>[k,median(trials.map(t=>t[k]))]));
 const record={node:process.version,platform:process.platform,arch:process.arch,bundleSHA256:sha(readFileSync('dist/engine.mjs')),bundleBytes:statSync('dist/engine.mjs').size,unit:'One fresh process per trial, 20 pinned synthetic captures per DB. Start is process uptime. Ingest excludes fixture IO. 30 warm lookups. Peak RSS includes inputs and runtime. Logical file sizes after close. No LLM calls.',trials,medians};
 writeFileSync(join(dir,'measurements.json'),JSON.stringify(record,null,2)+'\n');
 console.log(JSON.stringify(medians));
}
