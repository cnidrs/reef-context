/** Stdio projection for 07-replay only. There is no legacy plan, closure or lease API. */
import {createInterface} from 'node:readline';
import {isDeepStrictEqual as equal} from 'node:util';
import {Run} from './bundle.mjs';

const source='cmd:0:stdout';
let api,token,scope,now=0;
const unsupported=()=>{throw Error('unsupported')};
async function dispatch(q){
  if(q.v!==1||q.handle!=='a'||q.scope?.revision!=='rev'||q.at!==1)unsupported();
  now=q.at;
  if(['begin','attach'].includes(q.op)){
    if(api)unsupported();
    if(q.op==='begin'&&!equal(q.plan,[{name:'step',required:true,pipes:['out']}]))unsupported();
    scope=q.scope;
    const binding={...scope,revision:1};
    api=await Run.connect(process.cwd(),binding,()=>now,q.op==='begin'?q.expires-now:undefined);
    token=api.grant(binding);
    return {};
  }
  if(!api||!equal(scope,q.scope)||q.slot!==0||q.pipe!=='out')unsupported();
  if(q.op==='put'){
    const bytes=Buffer.from(q.bytes,'base64');
    if(!bytes.length||bytes.length>65536||bytes.toString('base64')!==q.bytes)unsupported();
    api.open(token,source);
    api.append(token,source,q.start,bytes);return {};
  }
  if(q.op==='seal'){
    api.seal(token,source,q.length,q.sha256);return {};
  }
  if(q.op==='read'){
    if(q.end-q.start>8192)unsupported();
    const {sealed,length,sha256,data}=api.read(token,source,q.start,q.end);
    if(!sealed)unsupported();
    return {state:'sealed',length,sha256,bytes:Buffer.from(data).toString('base64')};
  }
  unsupported();
}
const translate=new Map([['Conflicting part','conflict'],['Gap before part','gap'],['unsupported','unsupported']]);
try{
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    const q=JSON.parse(line);
    const reply={v:1,id:q.id};
    try{reply.ok=await dispatch(q)}
    catch(e){reply.error=translate.get(e.message)??'legacy_error'}
    process.stdout.write(JSON.stringify(reply)+'\n');
  }
}finally{api?.close()}

