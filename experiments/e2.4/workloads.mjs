import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

export const sha=b=>createHash('sha256').update(b).digest('hex');
export const scope={principal:'ember',project:'project',visit:'review',revision:1,run:'fixture'};
export const key=sha(JSON.stringify([scope.principal,scope.project,scope.run,scope.visit,scope.revision]));
const pins=[
  'be1807353afde1a0f474763f2b9ed0fe33e689d45c52f30a2a224e015a3d4f1c',
  '8d39097df23eb32a672b62954f9ca3810e91dec5924e9453e2b0286a5bc434a3',
  'd4b1624d477c91ebafd64c35cb1a58a4b2b1ec987dbcf3f8f6f0f90876ef8976',
  '3525ae1731ab3ae5166e6f5faab1c098a422326a86f3e60f377508649e472450'
];

function varied(i){
  let x=0x52454546+i;
  function next(){
    x^=x<<13;x^=x>>>17;x^=x<<5;
    return x>>>0;
  }
  const pick=list=>list[next()%list.length];
  const header=['worker 2167 completed MISMATCH expected 17 received 18\r\n',
    'violetmeadow sample\r\n','quasar status ERROR 42\r\n',
    'compiler error E0425 missing value; adjacent E04250 and XE0425\r\n'][i];
  const lines=[header];
  const bytes=256*1024;
  let length=header.length;
  for(let j=0;length<bytes;j++){
    const ts=new Date(1700000000000+i*3600000+j*170+next()%150).toISOString();
    const service=pick(['ledger','worker','gateway','parser','metrics','cache']);
    const action=pick(['read','insert','flush','refresh','delete','validate','retry']);
    const code=pick([200,200,200,200,201,204,400,429,503]);
    const line=`${ts} ${code<400?'INFO':'WARN'} ${service} req=R${next().toString(16)} path=/api/${action}/${next()%8000} status=${code} elapsed=${next()%900}ms bytes=${next()%65536}\n`;
    lines.push(line);length+=line.length;
  }
  return Buffer.from(lines.join('').slice(0,bytes));
}

export function corpus(name){
  const original=name==='original';
  assert(original||name==='varied256');
  const manifest=JSON.parse(readFileSync('output/candidate/acceptance/evidence-sha256.json')).files;
  if(original)assert.deepEqual(readdirSync('inputs').sort(),manifest.map(f=>f.name).sort());
  const files=original?manifest.map(f=>({...f,data:readFileSync('inputs/'+f.name)})):
    pins.map((sha256,i)=>({name:`svc${i}.log`,data:varied(i),sha256,bytes:262144}));
  for(const f of files){
    assert.equal(f.data.length,f.bytes);
    assert.equal(sha(f.data),f.sha256);
  }
  assert.equal(files.reduce((n,f)=>n+f.bytes,0),original?4623768:1048576);
  return files;
}

export function probes(name){
  const [worker,violet,prior,compiler]=name==='original'?
    ['worker.log','violet.log','prior.log',null]:['svc0.log','svc1.log','svc2.log','svc3.log'];
  return [
    ['MISMATCH',worker,'word'],['mismat',worker,'prefix'],
    ['ismatch',worker,'infix'],['oletmea',violet,'infix'],
    ['mismotch',worker,'typo'],['quasor',prior,'typo'],
    ['nonexistentzzzzz',null,'miss'],['E0425',compiler,'code'],
    ['E0426',null,'code'],['e0425',null,'code'],['E042',null,'code'],
    ['E04250',compiler,'code'],['XE0425',compiler,'code']
  ];
}
