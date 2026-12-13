// Standalone test client. The engine and adapter run only in a separate worker.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

export const root=fileURLToPath(new URL('../../',import.meta.url));
export const sha=b=>createHash('sha256').update(b).digest('hex');
export function setup(){
  assert.equal(process.argv.length,3,'supply a new output directory');
  assert.equal(sha(readFileSync(join(root,'typescript/dist/engine.mjs'))),
    '0a9b2ab0b4e8f0ebd7d9564c370eb45fd93dda57d4a45b91f0fb648c7e7bc4d3');
  const dir=resolve(process.argv[2]);
  mkdirSync(dir);
  return dir;
}
export function worker(cwd,instrument=false){
  const hooks=instrument?['--import',new URL('./meter.mjs',import.meta.url).href]:[];
  const child=spawn(process.execPath,['--no-warnings',...hooks,join(root,'adapters/typescript/main.ts')],{
    cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{SystemRoot:process.env.SystemRoot}
  });
  const closed=once(child,'close');
  const frames=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const err=[];
  child.stderr.on('data',b=>err.push(b));
  const timer=setTimeout(()=>child.kill('SIGKILL'),90000);
  return {
    async send(q){
      child.stdin.write(JSON.stringify(q)+'\n');
      const reply=await frames.next();
      assert(!reply.done,'worker exited before reply '+Buffer.concat(err).toString().slice(-500));
      return JSON.parse(reply.value);
    },
    async stop(kill=false){
      if(kill) assert(child.kill('SIGKILL'));
      else child.stdin.end();
      const [code,signal]=await closed;
      clearTimeout(timer);
      if(kill) assert(signal==='SIGKILL'||code!==0);
      else assert.equal(code,0);
      assert((await frames.next()).done,'extra response');
      const stats=Buffer.concat(err).toString();
      if(!instrument) assert.equal(stats,'');
      return stats;
    }
  };
}
