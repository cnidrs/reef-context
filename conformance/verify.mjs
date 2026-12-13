import {readdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root=fileURLToPath(new URL('.',import.meta.url));
const load=f=>readFileSync(join(root,f));
const hash=f=>createHash('sha256').update(load(f)).digest('hex');
function inventory(parent=''){
  return readdirSync(join(root,parent),{withFileTypes:true}).flatMap(e=>{
    const name=parent+e.name;
    if(e.isDirectory())return inventory(name+'/');
    assert(e.isFile(),'unexpected file type');return [name];
  }).sort();
}
const files=inventory();
function check(list,expected){
  const names=[];
  for(const line of load(list).toString('utf8').trimEnd().split(/\r?\n/)){
    const m=/^([a-f0-9]{64})  ([a-z0-9_./-]+)$/i.exec(line);
    assert(m&&files.includes(m[2]),'missing or invalid entry in '+list);
    assert.equal(hash(m[2]),m[1],m[2]);names.push(m[2]);
  }
  assert.deepEqual(names,expected);
  return {entries:names.length,sha256:hash(list)};
}
const freeze=check('freeze.sha256',files.filter(f=>!['freeze.sha256','manifest.sha256','handoff.html'].includes(f)&&!f.startsWith('diagnostic/')));
const result={freeze};
if(!process.argv.includes('--freeze'))result.manifest=check('manifest.sha256',files.filter(f=>f!=='manifest.sha256'));
console.log(JSON.stringify(result,null,2));

