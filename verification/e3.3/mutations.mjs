/** Mutate copies of successful control replies and resubmit them to the identical checker.
 * A crash or a failure anywhere else does not count as detecting the mutation. */
import {check,encode,parse} from './wire.mjs';

const tests=[
  ['empty-as-complete','01-all-open','missing-text','$.ok.status',x=>x.ok.status='complete'],
  ['index-hangs','01-all-open','actual-token','$.ok.status',x=>x.ok.status='pending'],
  ['open-as-binary','01-all-open','actual-token','$.ok.skipped.1.reason',x=>x.ok.skipped[1].reason='format'],
  ['invented-seal','01-all-open','out-prefix','$.ok.state',x=>x.ok.state='sealed'],
  ['lost-failure','01-all-open','state','$.ok.workload',x=>x.ok.workload='passed'],
  ['forgot-last-skip','02-mixed-order','full-page','$.ok.skipped.2',x=>x.ok.skipped.pop()],
  ['scope-swap','02-mixed-order','full-page','$.ok.hits.0.scope.run',x=>x.ok.hits[0].scope.run='cobalt'],
  ['clipped-hit','02-mixed-order','full-page','$.ok.hits.1.end',x=>x.ok.hits[1].end--],
  ['wrong-order','02-mixed-order','whole-set','$.ok.hits.0.start',x=>x.ok.hits.reverse()],
  ['hidden-limit','02-mixed-order','full-page','$.ok.limited',x=>x.ok.limited=false],
  ['changed-byte','03-append-cut','page-7','$.ok.bytes',x=>{
    const b=Buffer.from(x.ok.bytes,'base64');b[b.length-1]^=1;x.ok.bytes=b.toString('base64');
  }],
  ['stale-digest','03-append-cut','empty-slice','$.ok.sha256',x=>x.ok.sha256='0'.repeat(64)],
  ['partial-code','03-append-cut','short-miss','$.ok.hits',x=>x.ok.hits.push({start:65534,end:65536})],
  ['old-view','04-publish-first','cut-query','$.ok.status',x=>x.ok.status='complete'],
  ['contaminated-release','06-peer-epoch','old-b','$.error',x=>{delete x.error;x.ok={bytes:'Szc='}}],
  ['refusal-advanced','07-rejected-rebuild','preserved','$.ok.generation',x=>x.ok.generation++],
  ['refusal-spent','07-rejected-rebuild','unspent','$.ok',x=>{delete x.ok;x.error='preview'}],
  ['peer-resurrection','09-twins','b2-dead','$.error',x=>{delete x.error;x.ok={bytes:'QTQ='}}],
  ['foreign-invalidation','09-twins','d1-valid','$.ok',x=>{delete x.ok;x.error='preview'}],
  ['stale-generation','10-ack-boundaries','idempotent','$.ok.generation',x=>x.ok.generation--],
  ['mode-leak','12-dense-sibling','no-code','$.ok.skipped.0.reason',x=>x.ok.skipped[0].reason='format'],
  ['wrong-id','14-late-source','stale','$.id',x=>x.id='unrelated'],
  ['extra-field','14-late-source','after','$.ok',x=>x.ok.unknown=true],
  ['duplicate-id','14-late-source','after','!duplicate-key',null,b=>Buffer.concat([Buffer.from('{"id":"after",'),b.subarray(1)])],
  ['line-too-long','14-late-source','after','!oversize',null,b=>Buffer.concat([Buffer.alloc(16385-b.length,32),b])]
];
export function calibration(){
  const results=[];
  return {
    observe(name,step,frame){
      for(const [fault,target,id,path,change,wire] of tests){
        if(target!==name||id!==step.request.id)continue;
        const obj=parse(frame);
        if(change)change(obj);
        const issue=check(step.reply,wire?wire(frame):encode(obj));
        results.push({fault,name,id,expected:path,observed:issue?.path??null,caught:issue?.path===path});
      }
    },
    report(){
      const caught=results.filter(x=>x.caught).length;
      return {planned:tests.length,caught,ok:caught===tests.length&&results.length===tests.length,results};
    }
  };
}

