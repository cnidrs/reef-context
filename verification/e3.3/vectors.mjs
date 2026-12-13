/**
 * Frozen v1 challenges. Each call below declares an input AND its expected reply.
 * No engine, adapter, prior output, or state machine is used to choose a verdict.
 * Byte metadata comes from local synthetic originals. Offsets and result sets are explicit.
 */
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export const sha=b=>createHash('sha256').update(b).digest('hex');
const buf=(...pieces)=>Buffer.concat(pieces.map(x=>Buffer.isBuffer(x)?x:Buffer.from(x)));
const alpha={principal:'reader',project:'outer',run:'amber',visit:'voyage',revision:'r8'};
const twin={...alpha,run:'cobalt'};
const A={scope:alpha,handle:'a'},B={scope:alpha,handle:'b'},C={scope:alpha,handle:'c'};
const D={scope:twin,handle:'d'};
const out={slot:0,pipe:'out'},err={slot:0,pipe:'err'};
const y={slot:1,pipe:'out'},z={slot:1,pipe:'err'};
const entry=(name,pipes,required=true)=>({name,pipes,required});
const pair=[entry('compile',['out','err'])],one=[entry('lint',['out'])];
const empty=buf(''),text=buf('🪸\r\nK7 K7 K7'),prefix=buf('drift K7 '),trail=buf('Z5');
const joined=buf(prefix,trail),bin=buf([0,255,75,55,0]),solo=buf('A4 pearl');
const data=(b,start,end)=>b.subarray(start,end).toString('base64');
const location=(p,b,start,end,scope=alpha)=>({scope,...p,start,end,sha256:sha(b)});
const meta=(p,b,state='sealed')=>({...p,state:b===null?'absent':state,
  length:b===null?null:b.length,sha256:b===null?null:sha(b)});
const payload=(b,start,end,state='sealed')=>({state,length:b.length,sha256:sha(b),bytes:data(b,start,end)});
const omit=(p,reason)=>({...p,reason});
const missed=omit(err,'absent'),writing=omit(err,'open');
const single=location(out,solo,0,2);
const ref=(start,p=out)=>location(p,text,start,start+2);
const atSix=ref(6);
const cases=new Map();
let rows;
function scenario(name){rows=[];cases.set(name,rows)}
function ask(id,op,fields={},expected={},who=A,at=1){
  const request={v:1,id,at,op,...who,...fields};
  const reply={v:1,id,...(typeof expected==='string'?{error:expected}:{ok:expected})};
  rows.push({request,reply});
}
const begin=(plan=pair,who=A,id='begin',until=80)=>ask(id,'begin',{plan,until,expires:100},{},who);
const attach=(id,who=A,until=80)=>ask(id,'attach',{until},{},who);
const pub=(id,generation,who=A)=>ask(id,'rebuild',{},{generation},who);
const part=(id,p,b,start=0,who=A,expected={})=>ask(id,'put',{...p,start,bytes:b.toString('base64')},expected,who);
const seal=(id,p,b,who=A,expected={})=>ask(id,'seal',{...p,length:b.length,sha256:sha(b)},expected,who);
function capture(id,p,b,who=A){
  for(let start=0;start<b.length;start+=65536)
    part(id+'-'+start,p,b.subarray(start,start+65536),start,who);
  seal(id+'-seal',p,b,who);
}
function read(id,p,b,start=0,end=b.length,state='sealed',who=A){
  assert(start>=0&&start<=end&&end<=b.length&&end-start<=8192);
  ask(id,'read',{...p,start,end},payload(b,start,end,state),who);
}
function receipt(id,plan,values,closed,workload,sources,evidence,generation,index,who=A){
  ask(id,'receipt',{},{plan,values,closed,workload,sources,evidence,generation,index},who);
}
function search(id,mode,query,generation,status,hits=[],skipped=[],limited=false,take=8,who=A){
  ask(id,'search',{mode,query,take},{status,generation,limited,skipped,hits},who);
}
const prepare=(id,r,who=A,error)=>ask(id,'preview',{ref:r},error??{ticket:id},who);
const release=(id,ticket,response,who=A)=>ask(id,'release',{ticket},response,who);
const restart=(kind='kill')=>rows.push({restart:kind});

// V1 §§02–04. An empty eligible set can still have a ready, incomplete index.
scenario('01-all-open');
begin();part('log',out,prefix);part('raw',err,bin);
ask('failure','outcome',{slot:0,value:9});ask('close','close');
search('before','code','K7',0,'pending');
pub('first',1);restart();attach('return');
const openPair=[omit(out,'open'),writing];
receipt('state',pair,[9],true,'failed',[meta(out,prefix,'open'),meta(err,bin,'open')],'partial',1,'ready');
search('actual-token','code','K7',1,'partial',[],openPair);
search('missing-text','literal','not-here',1,'partial',[],openPair);
search('invalid-code','code','K7 in log',1,'unsupported');
read('out-prefix',out,prefix,0,prefix.length,'open');read('err-prefix',err,bin,0,bin.length,'open');
prepare('no-open-preview',location(out,prefix,6,8),A,'reference');
pub('repeat',2);search('repeat-check','literal','drift',2,'partial',[],openPair);
seal('binary-seal',err,bin);search('new-seal','code','K7',2,'pending');
pub('classify',3);search('changed-reason','code','K7',3,'partial',[],[omit(out,'open'),omit(err,'format')]);
read('still-binary',err,bin);

// Reversed declaration order, missing and binary siblings, hit budget reached before skips.
scenario('02-mixed-order');
const reverse=[entry('trace',['err','out']),entry('aux',['err','out'],false)];
begin(reverse);capture('binary',y,bin);part('open',out,prefix);capture('eligible',err,text);
ask('ok','outcome',{slot:0,value:0});ask('finish','close');
restart();attach('owner');pub('publish',1);
const exclusions=[omit(out,'open'),omit(z,'absent'),omit(y,'format')];
receipt('published',reverse,[0,null],true,'passed',
  [meta(err,text),meta(out,prefix,'open'),meta(z,null),meta(y,bin)],'partial',1,'ready');
search('full-page','code','K7',1,'partial',[ref(6,err),ref(9,err)],exclusions,true,2);
search('whole-set','literal','K7',1,'partial',[ref(6,err),ref(9,err),ref(12,err)],exclusions,false,3);
search('inconclusive','code','J8',1,'partial',[],exclusions);
read('raw-span',err,text,6,8);prepare('citation',ref(6,err));release('redeem','citation',payload(text,6,8));
read('unsealed',out,prefix,1,6,'open');read('invalid-text',y,bin);
ask('absent-read','read',{...z,start:0,end:0},'missing');

// A full 64 KiB part ends in a shorter apparent code. Only T84 can become a code hit.
scenario('03-append-cut');
const block=buf(' '.repeat(65528),'\r\n🪸T8'),tail=buf('4\r\n'),full=buf(block,tail);
assert.equal(block.length,65536);
begin();capture('sibling',out,solo);part('block',err,block);pub('partial',1);
search('no-temporary-token','code','T8',1,'partial',[],[writing]);
part('again',err,block);part('overlap',err,buf('X'),65535,A,'conflict');
part('gap',err,tail,65537,A,'gap');seal('bad-length',err,full,A,'integrity');
receipt('still-ready',pair,[null],false,'unknown',[meta(out,solo),meta(err,block,'open')],'partial',1,'ready');
part('continuation',err,tail,65536);restart();attach('new-reader');
search('dirty','code','A4',1,'pending');
receipt('dirty-state',pair,[null],false,'unknown',[meta(out,solo),meta(err,full,'open')],'partial',1,'pending');
for(let n=0;n<8;n++)read('page-'+n,err,full,n*8192,(n+1)*8192,'open');
read('tail',err,full,65536,65539,'open');read('empty-slice',err,full,2,2,'open');
pub('again-open',2);search('still-omitted','code','T84',2,'partial',[],[writing]);
seal('seal',err,full);search('seal-dirty','code','T84',2,'pending');
pub('complete',3);restart('clean');attach('reopened');
search('short-miss','code','T8',3,'complete');
const lastCode=location(err,full,65534,65537);
search('long-hit','code','T84',3,'complete',[lastCode]);
search('exact-literal','literal','🪸T84\r\n',3,'complete',[location(err,full,65530,65539)]);
prepare('span',lastCode);release('bytes','span',payload(full,65534,65537));read('crossing',err,full,65530,65539);

// The two possible serial orders of publication and a first write on a peer handle.
for(const first of [true,false]){
  scenario(first?'04-publish-first':'05-capture-first');
  begin();attach('peer',B);capture('sealed',out,solo);
  if(first)pub('replace',1);
  part('peer-add',err,prefix,0,B);
  if(!first)pub('replace',1);
  receipt('cut',pair,[null],false,'unknown',[meta(out,solo),meta(err,prefix,'open')],'partial',1,first?'pending':'ready',B);
  if(first)search('cut-query','code','A4',1,'pending');
  else search('cut-query','code','A4',1,'partial',[single],[writing]);
  seal('peer-seal',err,prefix,B);search('dirty','code','K7',1,'pending');
  pub('peer-replace',2,B);search('now-both','code','K7',2,'complete',[location(err,prefix,6,8)]);
  read('other-reader',err,prefix);
}

// Publish, append, and publish again while a peer holds a valid sealed reference.
scenario('06-peer-epoch');
begin();attach('peer',B);capture('sealed',out,text);part('open',err,prefix,0,B);pub('g1',1);
prepare('mine',atSix);prepare('theirs',atSix,B);
part('append',err,trail,prefix.length,B);search('pending','code','K7',1,'pending');
pub('g2',2,B);release('old-a','mine','preview');release('old-b','theirs','preview',B);
prepare('reused-locator',atSix);release('fresh','reused-locator',payload(text,6,8));
prepare('peer-ticket',atSix,B);pub('same-content',3);
release('no-revival','peer-ticket','preview',B);
search('joined-open','code','Z5',3,'partial',[],[writing]);read('joined',err,joined,0,joined.length,'open');

// Rejected operations on a populated ready generation cannot spend a valid ticket.
scenario('07-rejected-rebuild');
begin(one);capture('log',out,solo);pub('original',1);attach('peer',B);prepare('saved',single,B);
ask('unbound','rebuild',{},'denied',C);
ask('malformed','rebuild',{generation:4},'invalid');
receipt('preserved',one,[null],false,'unknown',[meta(out,solo)],'sealed',1,'ready');
search('original-hit','code','A4',1,'complete',[single]);
release('unspent','saved',payload(solo,0,2),B);
prepare('next',single,B);pub('successful',2);release('spent','next','preview',B);
read('original-bytes',out,solo);restart();attach('again');
search('after-restart','code','A4',2,'complete',[single]);

// Invalid requests while pending preserve the last generation, outstanding data and readiness.
scenario('08-rejected-pending');
begin();capture('first',out,solo);pub('base',1);
search('missing-source','code','A4',1,'partial',[single],[missed]);
part('add',err,prefix);ask('wrong-handle','rebuild',{},'denied',B);
ask('unexpected-field','rebuild',{all:true},'invalid');restart();attach('new');
receipt('before-retry',pair,[null],false,'unknown',[meta(out,solo),meta(err,prefix,'open')],'partial',1,'pending');
search('no-stale-hit','code','A4',1,'pending');read('open-read',err,prefix,0,9,'open');
seal('commit',err,prefix);pub('retry',2);search('restored','code','A4',2,'complete',[single]);
read('sealed-read',err,prefix);

// Identical scope-independent coordinates cannot transfer authority or generation effects.
scenario('09-twins');
begin(one);attach('peer',B);capture('one',out,solo);pub('amber',1);
begin(one,D,'twin');capture('two',out,solo,D);pub('cobalt',1,D);
const other=location(out,solo,0,2,twin);
prepare('a1',single);prepare('b1',single,B);prepare('d1',other,D);prepare('wrong-twin',single,D,'reference');
pub('amber-again',2,B);release('a1-stale','a1','preview');release('b1-stale','b1','preview',B);
release('d1-valid','d1',payload(solo,0,2),D);
prepare('a2',single);prepare('b2',single,B);prepare('d2',other,D);
ask('withdraw','revoke',{}, {},B);release('withdrawn','a2','denied');
attach('regrant',C);release('a2-dead','a2','preview',C);release('b2-dead','b2','preview',C);
pub('republish',3,C);prepare('new-ticket',single,C);
release('new-delivery','new-ticket',payload(solo,0,2),C);release('no-reuse','new-ticket','preview',C);
release('unrelated','d2',payload(solo,0,2),D);
search('unchanged','code','A4',1,'complete',[other],[],false,8,D);

// Ack immediately followed by forced process loss, then idempotency under a fresh handle.
scenario('10-ack-boundaries');
begin();capture('source',out,text);pub('publish',1);restart();
ask('no-inherited-lease','receipt',{},'denied');attach('fresh');
search('ready-missing','code','K7',1,'partial',[atSix], [missed],true,1);
prepare('ticket',atSix);seal('empty',err,empty);pub('publish-both',2);restart();attach('fresh-again');
release('process-local','ticket','preview');
seal('same-empty',err,empty);seal('same-content',out,text);part('reject',out,prefix,0,A,'sealed');
receipt('idempotent',pair,[null],false,'unknown',[meta(out,text),meta(err,empty)],'sealed',2,'ready');
read('zero',err,empty);search('negative','code','J8',2,'complete');
prepare('stable',atSix);release('verified','stable',payload(text,6,8));

// Truncated UTF-8 is open. The next part finishes 界. A second source remains binary.
scenario('11-encoding');
const utf0=buf('Q3',[0xe7]),utf1=buf([0x95,0x8c],'Q3'),utf=buf(utf0,utf1);
begin();part('left',out,utf0);part('raw',err,bin);pub('first',1);
search('no-early-format','code','Q3',1,'partial',[],openPair);
part('right',out,utf1,3);seal('text-seal',out,utf);seal('binary-seal',err,bin);
pub('next',2);const twice=[location(out,utf,0,2),location(out,utf,5,7)];
search('boundaries','code','Q3',2,'partial',twice,[omit(err,'format')]);
search('literal','literal','3界Q',2,'partial',[location(out,utf,1,6)],[omit(err,'format')]);
read('unaligned',out,utf,3,6);read('binary',err,bin);

// Code density is a mode-specific v1 exclusion, independent of an open sibling.
scenario('12-dense-sibling');
const dense=buf('K7 '.repeat(65537));
begin([entry('load',['out','err']),entry('peer',['out'])]);
capture('dense',out,dense);part('open',err,prefix);capture('other',y,solo);pub('publish',1);
const separate=[omit(out,'density'),writing];
search('no-code','code','K7',1,'partial',[],separate);
search('other-hit','code','A4',1,'partial',[location(y,solo,0,2)],separate);
search('literal','literal','K7',1,'partial',[location(out,dense,0,2),location(out,dense,3,5)],[writing],true,2);
read('tail',out,dense,196608,196611);

// Empty declared coverage and nonzero outcome are independent of a zero-row publication.
scenario('13-no-rows');
begin([entry('exit-only',[])]);ask('exit','outcome',{slot:0,value:4});ask('close','close');
pub('publish',1);search('nothing','code','A4',1,'complete');pub('repeat',2);
restart('clean');attach('reader');
receipt('zero-streams',[entry('exit-only',[])],[4],true,'failed',[],'none',2,'ready');
search('nothing-again','literal','no-data',2,'complete');

// A clean, unambiguous control for the two-stage pending-to-ready transition.
scenario('14-late-source');
begin();capture('existing',out,solo);pub('first',1);prepare('before',single);
seal('late-empty',err,empty);search('mutation','code','A4',1,'pending');
receipt('separate',pair,[null],false,'unknown',[meta(out,solo),meta(err,empty)],'sealed',1,'pending');
pub('second',2);release('stale','before','preview');search('after','code','A4',2,'complete',[single]);
read('stable-bytes',out,solo);read('explicit-empty',err,empty);

// Optional loss-of-reply experiments. Each recovery branch is scored as a whole.
export const interruptions={};
for(const dirty of [false,true]){
  const label=dirty?'pending':'ready';
  rows=[];begin();capture('old',out,solo);pub('first',1);
  if(dirty)capture('added',err,text);
  const base=rows;
  rows=[];pub('inflight',2);const operation=rows[0];
  const branches={};
  for(const newer of [false,true]){
    rows=[];attach('reconnect');
    const g=newer?2:1,waiting=dirty&&!newer;
    receipt('recovered',pair,[null],false,'unknown',[meta(out,solo),meta(err,dirty?text:null)],
      dirty?'sealed':'partial',g,waiting?'pending':'ready');
    read('old-source',out,solo);if(dirty)read('new-source',err,text);
    if(waiting){
      search('old-query','code','A4',g,'pending');search('new-query','code','K7',g,'pending');
    }else{
      search('old-query','code','A4',g,dirty?'complete':'partial',[single],dirty?[]:[missed]);
      search('new-query','code','K7',g,dirty?'complete':'partial',
        dirty?[ref(6,err),ref(9,err),ref(12,err)]:[],dirty?[]:[missed]);
    }
    pub('retry',g+1);search('retry-query','code','A4',g+1,dirty?'complete':'partial',[single],dirty?[]:[missed]);
    branches[newer?'after':'before']=rows;
  }
  interruptions[label]={base,operation,branches};
}

export const vectors=Object.fromEntries(cases);
export const render=trace=>trace.map(x=>JSON.stringify(x)+'\n').join('');
export function describe(trace){
  const ids=new Set();
  let restarts=0,kills=0;
  for(const {request:q,reply:r,restart} of trace){
    if(restart){restarts++;if(restart==='kill')kills++;continue}
    assert(!ids.has(q.id)&&q.id===r.id&&/^[A-Za-z0-9_-]{1,32}$/.test(q.id));ids.add(q.id);
    assert(Buffer.byteLength(JSON.stringify(q))+1<=98304);
    assert(Buffer.byteLength(JSON.stringify(r))+1<=16384);
  }
  return {requests:ids.size,restarts,kills,sha256:sha(render(trace))};
}
export function inventory(){
  const required=Object.fromEntries(Object.entries(vectors).map(([k,t])=>[k,describe(t)]));
  const optional=Object.fromEntries(Object.entries(interruptions).map(([k,t])=>[k,sha(JSON.stringify(t))]));
  return {required,optional};
}

