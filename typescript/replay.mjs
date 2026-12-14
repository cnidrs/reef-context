// Self-contained replay after a locked, scripts-disabled npm ci.
import {spawnSync} from 'node:child_process';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {readFileSync,existsSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const here=dirname(fileURLToPath(import.meta.url));
process.chdir(here);
const target=process.argv[2]?resolve(process.argv[2]):join(mkdtempSync(join(tmpdir(),'context-check-')),'observations');
assert.ok(!existsSync(target),'Use a new path');
mkdirSync(target);
const temp=mkdtempSync(join(tmpdir(),'rc-exercise-'));
const home=join(temp,'home');mkdirSync(home);
const input=join(temp,'generated');
const env={};
for(const k of ['PATH','SystemRoot','ProgramFiles','ProgramFiles(x86)','ProgramW6432','ComSpec','PATHEXT','SystemDrive','WINDIR'])if(process.env[k])env[k]=process.env[k];
Object.assign(env,{TEMP:temp,TMP:temp,TMPDIR:temp,HOME:home,USERPROFILE:home,LOCALAPPDATA:join(home,'local'),APPDATA:join(home,'roaming'),GIT_CONFIG_NOSYSTEM:'1'});
const pin=JSON.parse(readFileSync('source-pin.json'));
for(const row of pin.gitBlobs){
 const bytes=readFileSync(join('upstream',row.path));
 const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(hash,row.blob,row.path);
}
const runs=[];
function step(label,...args){
 const child=spawnSync(process.execPath,args,{env,timeout:120000,encoding:'utf8',maxBuffer:4194304});
 const text=(child.stdout||'')+(child.stderr||'');
 writeFileSync(join(target,label+'.log'),text);
 if(child.status!==0){console.error(text.slice(-1400));throw Error(label+' failed '+(child.error?.message??child.status))}
 console.log(label,'ok');
 runs.push({label,args:args.map(x=>x===input?'<inputs>':x===target?'<results>':x),exit:child.status});
}
step('fixtures','acceptance/evidence.mjs','--write',input);
step('typecheck','node_modules/typescript/bin/tsc','--noEmit');
step('build','build.mjs');
step('builder-tests','--test','captures.test.mjs');
step('baseline','baseline.mjs',input,target);
step('candidate','verify.mjs',input,target);
step('search','compare.mjs',input,target);
step('timings','measure.mjs',input,target);
const get=name=>JSON.parse(readFileSync(join(target,name+'.json')));
assert.equal(get('candidate').bundle,get('measurements').bundleSHA256);
assert.equal(get('candidate').contractHash,createHash('sha256').update(readFileSync('contract.json')).digest('hex'));
assert.equal(get('candidate').checks.length,12);
assert.equal(get('upstream').cases.length,20);
assert.equal(get('search-comparison').adapted,18);
assert.equal(get('search-comparison').basic,13);
writeFileSync(join(target,'replay.json'),JSON.stringify({node:process.version,platform:process.platform,upstream:pin.commit,blobs:pin.gitBlobs.length,runs},null,2)+'\n');
console.log('Results at',target);
