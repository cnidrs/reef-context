// Opt-in meter for the overhead trials only. Count successful JS calls, not OS I/O.
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {StatementSync} from 'node:sqlite';
import {resolve} from 'node:path';
const marker=resolve('reef-v1','wire.next');
const blank=()=>({bytes:0,snapshot:0,flush:0,rename:0,query:0});
let tally=blank();
const wrap=(obj,key,observe)=>{
  const original=obj[key];
  obj[key]=function(...args){
    const result=Reflect.apply(original,this,args);
    observe(args);
    return result;
  };
};
wrap(fs,'writeFileSync',([file,data,options])=>{
  if(file!==marker)return;
  const size=Buffer.byteLength(data);
  tally.bytes+=size;
  if(data!=='pending')tally.snapshot+=size;
  if(options?.flush===true)tally.flush++;
});
wrap(fs,'renameSync',([from,to])=>{
  if(from===marker&&to===resolve('reef-v1','wire.json'))tally.rename++;
});
syncBuiltinESMExports();
for(const op of ['get','all','iterate'])wrap(StatementSync.prototype,op,()=>tally.query++);
wrap(process.stdout,'write',()=>{
  process.stderr.write(JSON.stringify(tally)+'\n');
  tally=blank();
});
