/** Read-only integrity check. Optional second root is a snapshot with conformance/. */
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {spec,profiles,names,digest,expand,render} from './fixtures.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const hash=(dir,name)=>digest(readFileSync(join(dir,name)));
function inventory(dir,prefix=''){
  return readdirSync(join(dir,prefix),{withFileTypes:true}).flatMap(entry=>{
    const name=prefix+entry.name;
    if(entry.isDirectory())return inventory(dir,name+'/');
    assert(entry.isFile(),'unexpected file type');
    return [name];
  }).sort();
}
function verify(dir,list,pin,full){
  const raw=readFileSync(join(dir,list)),sha256=digest(raw);
  if(pin)assert.equal(sha256,pin,list);
  const files=inventory(dir).filter(f=>f!==list);
  const entries=raw.toString('utf8').trimEnd().split('\n').map(row=>{
    const match=/^([0-9a-f]{64})  (.+)$/.exec(row);
    assert(match&&files.includes(match[2]),'missing manifest entry');
    assert.equal(hash(dir,match[2]),match[1],match[2]);return match[2];
  });
  assert.equal(entries.length,new Set(entries).size);
  if(full)assert.deepEqual(entries,files);
  return {entries:entries.length,sha256};
}
const result={proposal:verify(root,'manifest.sha256',null,true)};
const pins=JSON.parse(readFileSync(join(root,'golden.json')));
assert.deepEqual(Object.keys(pins),names);
result.transcripts=0;
for(const name of names)for(const p of profiles){
  assert.equal(digest(render(expand(p,name))),pins[name][p],name);
  result.transcripts++;
}
if(process.argv.length>2){
  assert(process.argv.length===4&&process.argv[2]==='--snapshot','usage: node verify.mjs [--snapshot ROOT]');
  const snapshot=resolve(process.argv[3]),base=join(snapshot,'conformance');
  result.v1=verify(base,'manifest.sha256',spec.base.manifest,true);
  result.freeze=verify(base,'freeze.sha256',spec.base.freeze,false);
  const inputs=JSON.parse(readFileSync(join(root,'observations.json'))).sha256;
  for(const [name,pin] of Object.entries(inputs)){
    assert.equal(hash(join(snapshot,'experiments','observations'),name),pin,name);
  }
  result.observations=Object.keys(inputs).length;
}
console.log(JSON.stringify(result,null,2));

