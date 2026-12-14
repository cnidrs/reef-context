import {spawn} from 'node:child_process';
import {isDeepStrictEqual as equal} from 'node:util';
import {sha} from './vectors.mjs';

const timeout=15000,cap=16384;
export const encode=x=>Buffer.from(JSON.stringify(x)+'\n');
export function parse(buf){
  if(buf.length>cap)throw Error('oversize');
  if(buf.indexOf(10)!==buf.length-1||!buf.length||buf.includes(13)||buf.subarray(0,3).equals(Buffer.from('efbbbf','hex')))
    throw Error('framing');
  let line,obj;
  try{line=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{throw Error('utf8')}
  try{obj=JSON.parse(line)}catch{throw Error('json')}
  const sets=[];
  // JSON.parse accepts duplicate names. Check decoded keys in each object separately.
  for(const [token] of line.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)){
    if(token==='{')sets.push(new Set());
    if(token==='}')sets.pop();
    if(token.endsWith(':')){
      const key=JSON.parse(token.slice(0,-1)),seen=sets.at(-1);
      if(seen.has(key))throw Error('duplicate-key');
      seen.add(key);
    }
  }
  return obj;
}
function brief(x){
  if(x===undefined)return 'absent';
  if(x===null||typeof x==='boolean'||typeof x==='number')return x;
  if(typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x))return x;
  if(typeof x==='string')return {characters:x.length,sha256:sha(x)};
  if(Array.isArray(x))return {entries:x.length};
  return {object:true};
}
export function diff(want,got,path='$'){
  if(equal(want,got))return null;
  if(want&&got&&typeof want==='object'&&typeof got==='object'&&Array.isArray(want)===Array.isArray(got)){
    for(const key of Object.keys(want)){
      const d=diff(want[key],got[key],path+'.'+key);
      if(d)return d;
    }
  }
  const result={path,expected:brief(want),actual:brief(got)};
  if(path==='$.ok'&&got===undefined&&Object.keys(want).length===1&&want.generation)result.expected=want;
  return result;
}
export function check(expected,frame){
  let actual;
  try{actual=parse(frame)}catch(e){return {path:'!'+e.message}}
  const d=diff(expected,actual);
  if(d?.path==='$.ok'&&actual?.error)d.error=brief(actual.error);
  if(d?.path==='$.error'&&actual?.ok)d.unexpectedSuccess=true;
  return d;
}
export function launch(cmd,cwd){
  const env={HOME:cwd,USERPROFILE:cwd,TMP:cwd,TEMP:cwd,TMPDIR:cwd};
  for(const key of ['PATH','SystemRoot','WINDIR','LANG','LC_ALL','PATHEXT'])if(process.env[key])env[key]=process.env[key];
  const p=spawn(cmd[0],cmd.slice(1),{cwd,env,shell:false,stdio:['pipe','pipe','pipe'],windowsHide:true});
  let ended,active,fault,cut=false,buf=Buffer.alloc(0),stderr=0;
  function fail(reason){
    fault??=Error(reason);
    if(active){clearTimeout(active.timer);active.reject(fault);active=null}
  }
  p.on('error',()=>fail('launch'));p.stdin.on('error',()=>fail('stdin'));
  p.stdout.on('error',()=>fail('stdout'));p.stderr.on('data',part=>{stderr+=part.length});
  const done=new Promise(resolve=>p.once('close',(code,signal)=>{
    ended={code,signal};if(active)fail('early-eof');resolve();
  }));
  p.stdout.on('data',part=>{
    if(fault)return;
    if(!active&&!cut)return fail('extra');
    if(buf.length+part.length>cap)return fail('oversize');
    buf=Buffer.concat([buf,part]);
    const at=buf.indexOf(10);
    if(at<0)return;
    if(at!==buf.length-1)return fail('extra');
    if(cut)return;
    clearTimeout(active.timer);active.resolve(buf);active=null;buf=Buffer.alloc(0);
  });
  async function stop(kill=false){
    const premature=!!ended;
    if(!ended){
      if(kill)p.kill('SIGKILL');else p.stdin.end();
      const timer=setTimeout(()=>{fail('shutdown');p.kill('SIGKILL')},timeout);
      try{await done}finally{clearTimeout(timer)}
    }
    if(fault)throw fault;
    if(premature||(!kill&&ended.code!==0)||(kill&&ended.code===0))throw Error('exit');
  }
  return {
    ask(q){
      if(fault)throw fault;
      if(ended)throw Error('early-exit');
      if(active||cut)throw Error('busy');
      return new Promise((resolve,reject)=>{
        active={resolve,reject,timer:setTimeout(()=>fail('timeout'),timeout)};
        p.stdin.write(encode(q));
      });
    },
    async interrupt(q,delay){
      if(active||ended||fault)throw Error('not-running');
      cut=true;
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('write-timeout')),timeout);
        p.stdin.write(encode(q),e=>{clearTimeout(timer);if(e)reject(Error('write'));else resolve()});
      });
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      await stop(true);
      return buf;
    },
    stderr:()=>stderr,
    stop
  };
}

