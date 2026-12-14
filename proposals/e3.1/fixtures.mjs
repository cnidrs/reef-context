/** Only expands fixed recipes, profile selections and wire defaults. */
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

const load=file=>readFileSync(new URL(file,import.meta.url),'utf8');
export const spec=JSON.parse(load('contract.json'));
export const profiles=Object.keys(spec.profiles);
export const names=readdirSync(new URL('cases/',import.meta.url))
  .filter(f=>f.endsWith('.jsonl')).map(f=>f.slice(0,-6)).sort();
export const digest=b=>createHash('sha256').update(b).digest('hex');
const banks=new Map();
for(const [key,{parts,size,sha256}] of Object.entries(JSON.parse(load('blobs.json')))){
  const bytes=Buffer.concat(parts.map(p=>{
    if(typeof p==='string')return Buffer.from(p);
    if(p.hex)return Buffer.from(p.hex,'hex');
    if(p.series){
      const out=Buffer.alloc(7*p.series);
      for(let i=0;i<p.series;i++)out.write('D'+String(100000+i).slice(-5)+' ',i*7,'ascii');
      return out;
    }
    return Buffer.from(p.text.repeat(p.count));
  }));
  assert.equal(bytes.length,size,key);
  assert.equal(digest(bytes),sha256,key);
  banks.set(key,bytes);
}
export function expand(profile,name){
  assert(profiles.includes(profile)&&names.includes(name),'unknown profile or case');
  const {version:v,hello,expected}=spec.profiles[profile];
  function decode(_,x){
    if(x?.$profile){assert(Object.hasOwn(x.$profile,profile));return x.$profile[profile]}
    if(!x?.$bytes)return x;
    const [key,a,b]=x.$bytes,data=banks.get(key);
    assert(data&&Number.isInteger(a)&&Number.isInteger(b)&&0<=a&&a<=b&&b<=data.length);
    return data.subarray(a,b).toString('base64');
  }
  const rows=[];
  let seq=0,epoch=0;
  function add(id,q,r){
    const common=q.op==='hello'?{at:spec.defaults.at}:spec.defaults;
    const request={v,id,...common,...q},reply={v,id,...r};
    assert.equal(Object.keys(r).length,1);
    assert(Object.hasOwn(r,'ok')!==Object.hasOwn(r,'error'));
    assert(Buffer.byteLength(JSON.stringify(request))+1<=expected.limits.request);
    assert(Buffer.byteLength(JSON.stringify(reply))+1<=expected.limits.reply);
    rows.push({request,reply});
  }
  const greet=()=>add('h'+epoch++,{op:'hello',...hello},{ok:expected});
  greet();
  for(const text of load('cases/'+name+'.jsonl').trimEnd().split('\n')){
    const row=JSON.parse(text,decode);
    if(row.restart){
      assert(['kill','clean'].includes(row.restart));rows.push(row);greet();
    }else add('q'+(++seq),...row);
  }
  return rows;
}
// This digest is a check on the supplied expander, never a restriction on JSON member order.
export const render=steps=>steps.map(s=>JSON.stringify(s)+'\n').join('');

