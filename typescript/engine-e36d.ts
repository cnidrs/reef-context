// Reef Context, local research derivative of Context Mode v2.2.17 (Elastic-2.0).
// See NOTICE.txt and upstream/LICENSE. Trusted single owner; no public server.
import { createHash,randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { mkdirSync,existsSync } from 'node:fs';
import { openDb,closeDb,withWrite,metaGet,metaSet } from './upstream/src/core/store/db.ts';
import { chunkText } from './upstream/src/core/index/chunk.ts';
import { ftsQuery,deleteChunkRows } from './upstream/src/core/store/fts.ts';
import { publishSource } from './publication-time.ts';
import type { ProjectContext,DbHandle } from './upstream/src/core/contracts/types.ts';
import { Captures } from './captures.ts';

const MAX=65536, cap=2*1024*1024;
type Scope=Readonly<{principal:string;project:string;run:string;visit:string;revision:number}>;
type Ticket=Readonly<{epoch:number; scope:Scope}>;
type Clock=()=>number;
type Snapshot={retired:number;expires:number;generation:number;state:string;skipped:number;last_tick:number};
type Ref={scope:Scope;stream:string;start:number;end:number;sha256:string};
const registry=Symbol.for('reef-context.active-scopes');
const shared:typeof globalThis & {[registry]?:Set<string>}=globalThis;
const activeScopes=shared[registry]??=new Set<string>();
type Plan={required:number[];optional:number[];closed:boolean};
const planKey='reef.workload';
const validSlot=(n:number)=>Number.isSafeInteger(n)&&n>=0;
function ensure(ok:unknown,msg='unavailable'):asserts ok { if(!ok) throw Error(msg) }
const asId=(s:string)=>{ensure(typeof s==='string'&&/^[a-zA-Z0-9_.:-]{1,96}$/.test(s),'bad identifier');return s};
const digest=(v:Uint8Array|string)=>createHash('sha256').update(v).digest('hex');
// Research rule: case-sensitive standalone ASCII codes containing letters
// and digits, optionally '_' or '-'. Never guess a neighboring identifier.
const code=(q:string)=>/^[a-zA-Z0-9_-]{2,96}$/.test(q)&&/[a-zA-Z]/.test(q)&&/\d/.test(q);
const tokens=/[\p{L}\p{N}\p{M}_-]+/gu;
function identity(s:Scope){
  ensure(Number.isSafeInteger(s.revision)&&s.revision>0);
  return digest(JSON.stringify([asId(s.principal),asId(s.project),asId(s.run),asId(s.visit),s.revision]));
}
// The pinned plain text chunker drops a BOM and normalizes CRLF. Map its
// ordered, non-overlapping spans back to offsets in the original UTF-8.
function mapText(buf:Buffer) {
  if(buf.includes(0)||!Buffer.from(buf.toString('utf8')).equals(buf))return null;
  const text=buf.toString('utf8');
  const normalized=text.replace(/^\uFEFF/,'').replaceAll('\r\n','\n');
  let cursor=0,raw=text.startsWith('\uFEFF')?3:0;
  function advance(pos:number) {
    ensure(pos>=cursor,'unordered chunk');
    const until=raw+Buffer.byteLength(normalized.slice(cursor,pos));
    let limit=until;
    for(let j=raw;j<limit;j++)if(buf[j]===13&&buf[j+1]===10)limit++;
    raw=limit;cursor=pos;return raw;
  }
  return chunkText(text,'text').map(c=>{
    const i=normalized.indexOf(c.text,cursor);ensure(i>=cursor,'unmapped span');
    const start=advance(i),end=advance(i+c.text.length);
    ensure(buf.subarray(start,end).toString().replaceAll('\r\n','\n')===c.text,'invalid citation');
    return {c,start,end};
  });
}
export class Run {
  #db:DbHandle; #bytes:Captures; #scope:Scope; #context:ProjectContext; #now:Clock;
  #ticket:Ticket|null=null; #epoch=0; #closed=false;
  #previews=new Map<string,{pass:Ticket; ref:Ref;generation:number}>();
  private constructor(db:DbHandle,p:ProjectContext,s:Scope,clock:Clock) {
    this.#db=db;this.#scope=Object.freeze({...s});this.#now=clock;this.#context=p;
    this.#bytes=new Captures(db.raw);
  }
  // The caller supplies a trusted scratch directory. Scope is fixed at creation.
  static async connect(root:string,s:Scope,clock:Clock,ttl?:number) {
    const scope=Object.freeze({...s}),key=identity(scope),dir=join(root,key);
    const p:ProjectContext={projectKey:key.slice(0,16),projectDir:dir,dbPath:join(dir,'context.db'),worktree:dir,containmentRoot:dir,agent:'codex',source:'spawn-cwd'};
    ensure(!activeScopes.has(key),'run already active');
    if(ttl!==undefined){
      ensure(Number.isSafeInteger(ttl)&&ttl>0&&Number.isSafeInteger(clock()+ttl));
      mkdirSync(dir,{recursive:false});
    } else ensure(existsSync(p.dbPath));
    activeScopes.add(key);
    let handle:DbHandle|undefined;
    try {
      const db=handle=await openDb(p);
      if(ttl!==undefined) withWrite(db,()=>{
        db.raw.exec(`
        CREATE TABLE state_b(id TEXT PRIMARY KEY,retired INTEGER,expires INTEGER,generation INTEGER,state TEXT,skipped INTEGER,last_tick INTEGER) STRICT;
        CREATE TABLE commands_b(slot INTEGER PRIMARY KEY,exit INTEGER,required INTEGER CHECK(required IN (0,1))) STRICT;
        CREATE TABLE refs_b(source INTEGER,ord INTEGER,stream TEXT,start INTEGER,end INTEGER,sha256 TEXT,PRIMARY KEY(source,ord)) STRICT;
        CREATE TABLE codes_b(token TEXT,source INTEGER,ord INTEGER,PRIMARY KEY(token,source,ord)) STRICT;`);
        const now=clock();
        db.raw.prepare("INSERT INTO state_b VALUES(?,0,?,0,'pending',0,?)").run(key,now+ttl,now);
      });
      ensure(db.raw.prepare('SELECT id FROM state_b WHERE id=? AND retired=0').get(key));
      const run=new Run(db,p,scope,clock);run.#active();return run;
    }catch(error){
      if(handle)closeDb(handle);
      activeScopes.delete(key);
      throw error;
    }
  }
  #active():Snapshot {
    ensure(!this.#closed);
    const state=this.#db.raw.prepare('SELECT * FROM state_b').get() as unknown as Snapshot;
    const now=this.#now();
    ensure(state?.retired===0 && Number.isSafeInteger(now) && now>=state.last_tick);
    if(now>=state.expires){this.retire();throw Error('unavailable')}
    if(now>state.last_tick)this.#db.raw.prepare('UPDATE state_b SET last_tick=?').run(now);
    return state;
  }
  // grant/revoke model a trusted Polyp decision. They are not authentication.
  grant(s:Scope){
    this.#active();ensure(identity(s)===identity(this.#scope));this.revoke();
    return this.#ticket=Object.freeze({epoch:this.#epoch,scope:this.#scope});
  }
  revoke(){this.#ticket=null;this.#previews.clear();this.#epoch++}
  #check(t:Ticket) { const state=this.#active();ensure(this.#ticket!==null&&t===this.#ticket);return state }
  // A surrounding record() can still roll back. Gate delivery on committed
  // readiness and clear previews only after the replacement commits.
  #pending(){this.#db.raw.exec("UPDATE state_b SET state='pending'")}
  #plan():Plan|null {
    const raw=metaGet(this.#db,planKey);
    return raw===null?null:JSON.parse(raw);
  }
  plan(t:Ticket,required:number[],optional:number[]=[]){
    this.#check(t);
    ensure(Array.isArray(required)&&required.length&&Array.isArray(optional),'invalid plan');
    const slots=[...required,...optional];
    ensure(slots.every(validSlot)&&new Set(slots).size===slots.length,'invalid plan');
    withWrite(this.#db,db=>{
      ensure(!this.#plan()&&!db.raw.prepare('SELECT 1 FROM commands_b').get()&&
        !db.raw.prepare("SELECT 1 FROM capture_streams WHERE id GLOB 'cmd:*'").get(),'plan must precede commands');
      metaSet(db,planKey,JSON.stringify({required,optional,closed:false}));
    });
  }
  closeWorkload(t:Ticket){
    this.#check(t);
    const plan=this.#plan();
    ensure(plan,'unplanned');
    metaSet(this.#db,planKey,JSON.stringify({...plan,closed:true}));
    return this.receipt(t);
  }
  #checkPipe(id:string){
    if(!id.startsWith('cmd:'))return;
    const plan=this.#plan();
    if(!plan)return;
    ensure(!plan.closed,'workload closed');
    const m=/^cmd:(0|[1-9]\d*):(stdout|stderr)$/.exec(id);
    ensure(m&&(plan.required.includes(Number(m[1]))||plan.optional.includes(Number(m[1]))),'unplanned slot');
  }
  open(t:Ticket,id:string){
    this.#check(t);asId(id);this.#checkPipe(id);
    withWrite(this.#db,()=>{
      if(this.#db.raw.prepare('SELECT 1 FROM capture_streams WHERE id=?').get(id))return;
      this.#bytes.open(id);this.#pending();
    });
  }
  #updateStream(t:Ticket,id:string,write:()=>void){
    const state=this.#check(t);this.#checkPipe(asId(id));
    if(state.state==='pending')return write();
    // A published stream can still be open. Invalidate atomically with the
    // first change, not on an identical part or seal replay.
    withWrite(this.#db,()=>{
      const before=this.#bytes.info(id);
      write();
      const after=this.#bytes.info(id);
      if(before.length!==after.length||before.sealed!==after.sealed)this.#pending();
    });
  }
  append(t:Ticket,id:string,pos:number,bytes:Uint8Array){
    this.#updateStream(t,id,()=>{
      ensure(pos+bytes.length<=cap,'research stream cap');
      this.#bytes.append(id,pos,bytes);
    });
  }
  seal(t:Ticket,id:string,n:number,sha:string){
    this.#updateStream(t,id,()=>this.#bytes.seal(id,n,sha));
  }
  ingest(t:Ticket,id:string,b:Buffer){
    ensure(b.length<=cap,'research stream cap');
    this.#check(t);this.open(t,id);
    for(let i=0;i<b.length;i+=MAX)this.append(t,id,i,b.subarray(i,i+MAX));
    this.seal(t,id,b.length,digest(b));
  }
  info(t:Ticket,id:string){this.#check(t);return this.#bytes.info(asId(id))}
  read(t:Ticket,id:string,a:number,b:number){
    this.#check(t);const info=this.#bytes.info(asId(id));
    const data=this.#bytes.read(id,a,b);this.#check(t);
    return {...info,data};
  }
  attach(t:Ticket,slot:number,exit:number|null,required=true){
    this.#check(t);ensure(validSlot(slot)&&(exit===null||Number.isSafeInteger(exit))&&typeof required==='boolean');
    const plan=this.#plan();
    ensure(!plan?.closed,'workload closed');
    ensure(!plan||(required?plan.required:plan.optional).includes(slot),'slot not in plan');
    withWrite(this.#db,db=>db.raw.prepare('INSERT INTO commands_b VALUES(?,?,?)').run(slot,exit,Number(required)));
  }
  record(t:Ticket,slot:number,exit:number|null,stdout:Buffer,stderr:Buffer,required=true){
    this.#check(t);
    withWrite(this.#db,()=>{
      this.attach(t,slot,exit,required);
      for(const [pipe,buf] of [['stdout',stdout],['stderr',stderr]] as const){
        const id='cmd:'+slot+':'+pipe;
        ensure(Buffer.isBuffer(buf)&&buf.length<=cap,'invalid capture');
        this.open(t,id);
        const {length,sealed}=this.#bytes.info(id);
        ensure(length<=buf.length&&(!sealed||length===buf.length),'conflicting capture');
        for(let i=0;i<length;i+=MAX){
          const end=Math.min(i+MAX,length);
          ensure(buf.subarray(i,end).equals(this.#bytes.read(id,i,end)),'conflicting capture');
        }
        for(let i=length;i<buf.length;i+=MAX)this.append(t,id,i,buf.subarray(i,i+MAX));
        this.seal(t,id,buf.length,digest(buf));
      }
    });
  }
  receipt(t:Ticket){
    const state=this.#check(t);
    const commands=this.#db.raw.prepare('SELECT * FROM commands_b ORDER BY slot').all();
    const must=commands.filter(x=>x.required===1);
    const plan=this.#plan();
    const exits=new Map(must.map(x=>[x.slot,x.exit]));
    const sealed=this.#db.raw.prepare('SELECT 1 FROM capture_streams WHERE id=? AND sha256 IS NOT NULL');
    const incomplete=plan?.required.filter(slot=>exits.get(slot)==null||
      !sealed.get(`cmd:${slot}:stdout`)||!sealed.get(`cmd:${slot}:stderr`))??[];
    const workload=must.some(x=>x.exit!==null&&x.exit!==0)?'failed':
      plan?.closed&&!incomplete.length?'passed':'unknown';
    return {workload,commands,plan,incomplete,index:state.state};
  }
  // Full replacement under the upstream database transaction. Research-only
  // indexing currently materializes at most 2 MiB per stream in memory.
  rebuild(t:Ticket){
    this.#check(t);
    const db=this.#db;
    withWrite(db,()=>{
      const list=db.raw.prepare('SELECT id,size,sha256 FROM capture_streams ORDER BY id').all();
      deleteChunkRows(db.raw,'all');
      db.raw.exec('DELETE FROM codes_b; DELETE FROM refs_b; DELETE FROM sources');
      const insert=db.raw.prepare('INSERT INTO refs_b VALUES(?,?,?,?,?,?)');
      const addCode=db.raw.prepare('INSERT INTO codes_b VALUES(?,?,?)');
      let skipped=0;
      for(const {id,size,sha256} of list){
        if(sha256===null){skipped++;continue}
        ensure(typeof id==='string'&&typeof size==='number'&&typeof sha256==='string');
        const b=Buffer.alloc(size);
        for(let i=0;i<size;i+=MAX)b.set(this.#bytes.read(id,i,Math.min(size,i+MAX)),i);
        ensure(digest(b)===sha256,'seal mismatch');
        const mapped=mapText(b);
        if(!mapped){skipped++;continue}
        if(!mapped.length)continue;
        const p=this.#context;
        const source=publishSource(db,{projectKey:p.projectKey,sessionId:this.#scope.run,worktree:p.worktree,
          agent:p.agent,kind:'content',label:id,bytes:size,chunkCount:mapped.length,createdAt:this.#now()},mapped.map(m=>m.c));
        for(const {c,start,end} of mapped)insert.run(source,c.ord,id,start,end,sha256);
        // Negative ordinals point directly to raw tokens, even across text chunk cuts.
        const text=b.toString('utf8');
        let ordinal=0,prevChar=0,prevByte=0;
        for(const match of text.matchAll(tokens)){
          if(!code(match[0]))continue;
          const offset=prevByte+Buffer.byteLength(text.slice(prevChar,match.index));
          prevByte=offset+match[0].length;
          prevChar=match.index+match[0].length;
          ordinal--;
          insert.run(source,ordinal,id,offset,prevByte,sha256);
          addCode.run(match[0],source,ordinal);
        }
      }
      db.raw.prepare("UPDATE state_b SET generation=generation+1,state='ready',skipped=?").run(skipped);
    });
    this.#previews.clear();this.#check(t);
  }
  search(t:Ticket,query:string){
    const s=this.#check(t);ensure(typeof query==='string'&&query.trim().length&&Buffer.byteLength(query)<=256,'invalid query');
    ensure(s.state==='ready','index_pending');
    query=query.trim();
    const identifier=code(query);
    if(!identifier)ensure(!Array.from(query.matchAll(tokens)).some(m=>/\d/.test(m[0])&&/[A-Za-z]/.test(m[0])),'query one supported identifier at a time');
    const hits=identifier
      ? this.#db.raw.prepare('SELECT source,ord FROM codes_b WHERE token=? ORDER BY source,ord DESC LIMIT 17').all(query)
        .map(row=>({sourceId:Number(row.source),ord:Number(row.ord),snippet:query}))
      : ftsQuery(this.#db,query,'session',this.#context,this.#scope.run,17,0);
    const picks:(Ref & {snippet:string})[]=[];
    const reply={v:1,run:this.#scope.run,generation:s.generation,mode:identifier?'identifier':'explore',
      status:s.skipped?'text_only':'ready',skipped:s.skipped,limited:true,exhaustive:false,hits:picks};
    for(const hit of hits.slice(0,16)){
      const row=this.#db.raw.prepare('SELECT stream,start,end,sha256 FROM refs_b WHERE source=? AND ord=?').get(hit.sourceId,hit.ord);
      ensure(row,'missing span');
      const ref=row as unknown as Omit<Ref,'scope'>;
      picks.push({...ref,scope:this.#scope,snippet:hit.snippet});
      // false takes one more byte than true.
      if(Buffer.byteLength(JSON.stringify(reply))+1>16384){picks.pop();break}
    }
    reply.limited=hits.length>picks.length;
    reply.exhaustive=identifier&&!s.skipped&&!reply.limited;
    this.#check(t);
    return reply;
  }
  verifyLiteral(t:Ticket,stream:string,query:string,start=0,end?:number){
    const info=this.info(t,stream);
    ensure(typeof query==='string'&&query.length&&Buffer.byteLength(query)<=256&&
      Buffer.from(query).toString()===query,'invalid literal');
    const until=end??Math.min(info.length,start+MAX);
    const {data}=this.read(t,stream,start,until);
    const needle=Buffer.from(query);
    const i=Buffer.from(data).indexOf(needle);
    const whole=info.sealed&&start===0&&until===info.length;
    return {scope:this.#scope,stream,...info,window:[start,until],
      status:i>=0?'found':whole?'absent':'unknown',
      match:i<0?null:{start:start+i,end:start+i+needle.length}};
  }
  prepare(t:Ticket,ref:Ref){
    const s=this.#check(t);
    const {stream,start,end,sha256}=ref;
    ensure(ref.scope&&identity(ref.scope)===identity(this.#scope));
    ensure(s.state==='ready'&&this.#db.raw.prepare('SELECT 1 FROM refs_b WHERE stream=? AND start=? AND end=? AND sha256=?').get(stream,start,end,sha256));
    const key=randomUUID();
    this.#previews.set(key,{pass:t,generation:s.generation,ref:{scope:this.#scope,stream,start,end,sha256}});
    return key;
  }
  deliver(t:Ticket,key:string){
    const s=this.#check(t);const item=this.#previews.get(key);
    ensure(s.state==='ready'&&item&&item.pass===t&&s.generation===item.generation);
    this.#previews.delete(key);
    return this.read(t,item.ref.stream,item.ref.start,item.ref.end).data;
  }
  retire(){
    this.revoke();ensure(!this.#closed);
    withWrite(this.#db,db=>{
      deleteChunkRows(db.raw,'all');
      db.raw.prepare('DELETE FROM meta WHERE key=?').run(planKey);
      db.raw.exec('DELETE FROM sources; DELETE FROM codes_b; DELETE FROM refs_b; DELETE FROM commands_b; DELETE FROM capture_parts; DELETE FROM capture_streams; UPDATE state_b SET retired=1');
    });
  }
  close(){
    if(this.#closed)return;
    this.revoke();this.#closed=true;closeDb(this.#db);
    activeScopes.delete(identity(this.#scope));
  }
}
