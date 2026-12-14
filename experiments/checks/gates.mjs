// Local orchestrator checks against the compiled TypeScript candidate.
// Caller supplies a local synthetic engine only. No live operations.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const pin=b=>createHash('sha256').update(b).digest('hex');
const entry=resolve(process.argv[2]);
const {Run}=await import(pathToFileURL(entry));
const root=mkdtempSync(join(tmpdir(),'rc-gates-'));
const rows=[];
async function open(run,existing=false) {
 const scope={principal:'ember',project:'testlab',revision:1,visit:'test',run};
 const r=await Run.connect(root,scope,()=>1000,existing?undefined:50000);
 return [r,r.grant(scope),scope]
}
const empty=Buffer.alloc(0);
function test(name,cond){assert.equal(cond,true,name);rows.push(name)}
{
 let [r,t]=await open('interrupt');
 r.plan(t,[0,1],[2]);r.record(t,0,0,empty,empty);
 test('earlier success with missing planned command',r.receipt(t).workload==='unknown');
 r.open(t,'cmd:1:stdout');r.append(t,'cmd:1:stdout',0,Buffer.from('preface'));
 r.close();[r,t]=await open('interrupt',true);
 test('unfinished stream through restart',r.receipt(t).workload==='unknown');
 r.attach(t,1,7);test('known required failure takes precedence',r.receipt(t).workload==='failed');
 r.closeWorkload(t);r.close();[r,t]=await open('interrupt',true);
 test('failure persists after closing and reopening',r.receipt(t).workload==='failed');
 assert.throws(()=>r.record(t,2,0,empty,empty));rows.push('closed plan rejects late outcomes');
 r.close();
}
{
 let [r,t]=await open('complete');
 r.plan(t,[3,4],[5]);for(const id of [3,4])r.record(t,id,0,Buffer.from('ok'),empty);
 assert.throws(()=>r.record(t,5,1,empty,Buffer.from('optional')),/slot not in plan/);rows.push('optional slot cannot silently become required');
 r.record(t,5,1,empty,Buffer.from('optional'),false);
 test('cannot pass before explicit close',r.receipt(t).workload==='unknown');
 r.closeWorkload(t);r.close();[r,t]=await open('complete',true);
 test('complete required outcomes survive restart',r.receipt(t).workload==='passed');r.close();
}
{
 const [r,t]=await open('unplanned');
 r.record(t,0,0,empty,empty);
 test('unplanned committed subset cannot pass',r.receipt(t).workload==='unknown');r.close();
}
{
 const line='x '.repeat(2045)+'harborturn'+'\r\n'+'lambda Ω42 '+'A1';
 const raw=Buffer.from(line,'utf8');
 const [r,t,s]=await open('fresh');
 const [other,u]=await open('parallel');
 for(const [q,k] of [[r,t],[other,u]]){q.ingest(k,'e.log',raw);q.rebuild(k)}
 await assert.rejects(()=>Run.connect(root,s,()=>1001));
 rows.push('second active handle refused');
 const probe=r.verifyLiteral(t,'e.log','harborturn');
 test('literal across chunk cut in exact byte coordinates',probe.status==='found'&&probe.match.start===4090&&probe.match.end===4100);
 test('partial window miss is inconclusive',r.verifyLiteral(t,'e.log','harborturn',0,4096).status==='unknown');
 test('sealed whole-stream miss is explicit',r.verifyLiteral(t,'e.log','absentterm').status==='absent');
 test('exploratory search does not assert exhaustive coverage',r.search(t,'harborturn').exhaustive===false);
 const hit=r.search(t,'A1').hits[0];
 assert.equal(hit.sha256,pin(raw));assert.throws(()=>other.prepare(u,hit));
 rows.push('same bytes, different run cannot redeem foreign hit');
 const preview=r.prepare(t,hit);r.revoke();const t2=r.grant(s);
 assert.throws(()=>r.deliver(t2,preview));rows.push('regrant does not revive old preview');
 const p=r.prepare(t2,r.search(t2,'A1').hits[0]);r.rebuild(t2);
 assert.throws(()=>r.deliver(t2,p));rows.push('reindex invalidates outstanding preview');
 const p2=r.prepare(t2,r.search(t2,'A1').hits[0]);assert.equal(Buffer.from(r.deliver(t2,p2)).toString(),'A1');
 assert.throws(()=>r.deliver(t2,p2));rows.push('exact token delivered once');
 r.retire();r.close();await assert.rejects(()=>Run.connect(root,s,()=>1002));rows.push('retired run cannot reopen');other.close();
}
writeFileSync(process.argv[3],JSON.stringify({bundle:pin(readFileSync(entry)),passed:rows.length,rows},null,2)+'\n',{flag:'wx'});
console.log(rows.length+' targeted checks passed');
