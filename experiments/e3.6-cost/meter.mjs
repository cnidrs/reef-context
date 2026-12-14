// Synthetic cost observer. Count successful calls at the Node API boundary only.
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {DatabaseSync,StatementSync} from 'node:sqlite';

const empty=()=>({fileBytes:0,flush:0,rename:0,commit:0,query:0});
let counts=empty();
function wrap(obj,key,observe){
  const original=obj[key];
  obj[key]=function(...args){
    const result=Reflect.apply(original,this,args);
    observe(args);
    return result;
  };
}
wrap(fs,'writeFileSync',([name,data,opts])=>{
  counts.fileBytes+=Buffer.byteLength(data);
  if(opts?.flush===true)counts.flush++;
});
wrap(fs,'renameSync',()=>counts.rename++);
syncBuiltinESMExports();
for(const op of ['get','all','iterate'])wrap(StatementSync.prototype,op,()=>counts.query++);
const exec=DatabaseSync.prototype.exec;
DatabaseSync.prototype.exec=function(sql){
  const before=this.isTransaction;
  const value=Reflect.apply(exec,this,[sql]);
  if(before && !this.isTransaction && /^\s*(?:COMMIT|END|RELEASE)\b/i.test(sql))counts.commit++;
  return value;
};
wrap(process.stdout,'write',()=>{
  process.stderr.write(JSON.stringify(counts)+'\n');
  counts=empty();
});
