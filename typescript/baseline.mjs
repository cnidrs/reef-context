// Synthetic probes of unmodified Context Mode 2.2.17. No installed runtime or harness.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {ctxBatch} from './upstream/src/core/tools/batch.ts';
import {ctxSearch} from './upstream/src/core/tools/search.ts';
import {openDb,closeDb} from './upstream/src/core/store/db.ts';
import {ftsQuery,ftsInsert} from './upstream/src/core/store/fts.ts';
import {sourceText} from './upstream/src/core/store/ordered-read.ts';
import {chunkText} from './upstream/src/core/index/chunk.ts';
import {findRuntime} from './upstream/src/core/sandbox/runtimes.ts';
const [fixtures,dir]=process.argv.slice(2).map(x=>resolve(x));
const root=mkdtempSync(join(tmpdir(),'base-'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(readFileSync(new URL('./acceptance/evidence-sha256.json',import.meta.url)));
const project={projectKey:'2'.repeat(16),projectDir:join(root,'db'),dbPath:join(root,'db','context.db'),worktree:root,containmentRoot:root,agent:'codex',source:'spawn-cwd'};
const ctx={project,sessionId:'synthetic-1',turn:1,signal:new AbortController().signal,protocolVersion:'2025-06-18'};
const info={source:'32e8e36b2e3e3384262e65ee8710a162f15da0bf',runtime:process.version,platform:process.platform,fixtureCount:manifest.files.length};
const begin=performance.now();
assert.ok(findRuntime("shell"),'Git Bash unavailable');
// Keep output markers out of the command text. Also verify each process exited
// with the intended status, using one disposable witness per fixture.
const commands=['node slot0.cjs','node slot1.cjs','node slot2.cjs'];
for(const [i,body] of ["console.log('begin');console.error('amberwarning')","console.error('midfailure');process.exitCode=7","console.log('finished')"].entries()){
  const witness="require('node:fs').writeFileSync('exit"+i+"',String(process.exitCode??0));";
  writeFileSync(join(root,'slot'+i+'.cjs'),body+';'+witness);
}
const batch=await ctxBatch.handler({commands,queries:['midfailure']},ctx);
assert.equal(batch.isError,false,batch.text.slice(0,250));
assert.ok(batch.text.includes('midfailure'),'batch failed to return positive match');
info.batch={commands,handlerError:batch.isError,journal:batch.journal,bytes:batch.sandboxBytes,reply:batch.text};
info.batch.observed=commands.map((_,i)=>Number(readFileSync(join(root,'exit'+i),'utf8')));
assert.deepEqual(info.batch.observed,[0,7,0]);
let db=await openDb(project);
const rows=db.raw.prepare('SELECT id,label FROM sources').all();
assert.ok(rows.length>=1);
info.batch.saved=rows.map(r=>sourceText(db,r.id));
info.batch.successWarningSaved=info.batch.saved.some(t=>t.includes('amberwarning'));
info.batch.failureSaved=info.batch.saved.some(t=>t.includes('midfailure'));
assert.ok(info.batch.failureSaved);
function index(c,name,bytes){
 const chunks=chunkText(bytes.toString('utf8'),'text');
 return ftsInsert(db,{projectKey:c.project.projectKey,sessionId:c.sessionId,worktree:c.project.worktree,agent:c.project.agent,kind:'content',label:name,bytes:bytes.length,chunkCount:chunks.length,createdAt:Date.now()},chunks);
}
const prior=index(ctx,'earlier',readFileSync(join(fixtures,'prior.log')));
const current=index(ctx,'current',readFileSync(join(fixtures,'current.log')));
closeDb(db);
const defaultScope=await ctxSearch.handler({queries:['quasar']},ctx);
const withSource=await ctxSearch.handler({queries:['quasar'],source:'current'},ctx);
const checkSource=await ctxSearch.handler({queries:['healthy'],source:'current'},ctx);
for(const res of [defaultScope,withSource,checkSource])assert.equal(res.isError,false,res.text);
info.search={default:defaultScope.text,current:withSource.text,currentPositive:checkSource.text};
db=await openDb(project);
const get=(q,ids)=>ftsQuery(db,q,'session',project,ctx.sessionId,8,0,undefined,ids);
assert.ok(get('quasar',[prior]).length>0);
assert.equal(get('quasar',[current]).length,0);
assert.equal(get('healthy',[current])[0].sourceId,current);
info.search.sourceIdsIsolate=true;
const raw=manifest.files.map(f=>{
 const bytes=readFileSync(join(fixtures,f.name));assert.equal(sha(bytes),f.sha256);
 return {...f,id:index(ctx,'test-'+f.name,bytes)}
});
closeDb(db);
db=await openDb(project);
info.cases=raw.map(({id,...f})=>{
 const b=Buffer.from(sourceText(db,id),'utf8');
 return {...f,outputBytes:b.length,outputHash:sha(b),exact:sha(b)===f.sha256};
});
const worker=raw.find(x=>x.name==='worker.log');
const match=get('MISMATCH',[worker.id]);
assert.ok(match.length && match[0].snippet.includes('2167'));
info.worker={hit:match[0].snippet,rank:1};
info.search.warmMs=[];
for(let i=0;i<31;i++){ const start=performance.now();const hits=get('MISMATCH',[worker.id]);const ms=performance.now()-start;assert.ok(hits.length);if(i)info.search.warmMs.push(ms) }
closeDb(db);
info.dbBytes=statSync(project.dbPath).size;
info.elapsedMs=performance.now()-begin;
info.maxRssKiB=process.resourceUsage().maxRSS;
writeFileSync(join(dir,'upstream.json'),JSON.stringify(info,null,2)+'\n');
console.log(JSON.stringify({exact:info.cases.filter(r=>r.exact).length,misses:info.cases.filter(r=>!r.exact).map(r=>r.name),journal:batch.journal.exit_code,first:info.batch.saved.map(s=>s.slice(0,230)),default:info.search.default.slice(0,155),current:info.search.current.slice(0,115),match:info.worker.hit.slice(0,120)}));
