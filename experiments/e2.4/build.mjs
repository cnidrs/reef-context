import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve,join} from 'node:path';

const candidate=resolve('output/candidate');
const {build}=createRequire(join(candidate,'package.json'))('esbuild');
export const sha=b=>createHash('sha256').update(b).digest('hex');

function mapping(input){
  let source=input;
  function replace(a,b){
    assert.equal(source.split(a).length,2,`expected one anchor: ${a}`);
    source=source.replace(a,b);
  }
  replace('CREATE TABLE refs_b(source INTEGER,ord INTEGER,stream TEXT,start INTEGER,end INTEGER,sha256 TEXT,',
    `CREATE TABLE source_refs_b(source INTEGER PRIMARY KEY,stream TEXT,sha256 TEXT) STRICT;
        CREATE TABLE refs_b(source INTEGER,ord INTEGER,start INTEGER,end INTEGER,`);
  replace('DELETE FROM refs_b; DELETE FROM sources','DELETE FROM refs_b; DELETE FROM source_refs_b; DELETE FROM sources');
  replace('DELETE FROM refs_b; DELETE FROM commands_b','DELETE FROM refs_b; DELETE FROM source_refs_b; DELETE FROM commands_b');
  replace("const insert=db.raw.prepare('INSERT INTO refs_b VALUES(?,?,?,?,?,?)');",
    `const insertSource=db.raw.prepare('INSERT INTO source_refs_b VALUES(?,?,?)');
      const insert=db.raw.prepare('INSERT INTO refs_b VALUES(?,?,?,?)');`);
  replace('for(const {c,start,end} of mapped)insert.run(source,c.ord,id,start,end,sha256);',
    `insertSource.run(source,id,sha256);
        for(const {c,start,end} of mapped)insert.run(source,c.ord,start,end);`);
  replace('insert.run(source,ordinal,id,offset,prevByte,sha256);','insert.run(source,ordinal,offset,prevByte);');
  for(const condition of ['source=? AND ord=?','stream=? AND start=? AND end=? AND sha256=?']){
    replace('FROM refs_b WHERE '+condition,'FROM refs_b JOIN source_refs_b USING(source) WHERE '+condition);
  }
  return source;
}

export async function bundles(proof){
  const input=readFileSync(join(candidate,'engine.ts'),'utf8');
  const baseline=readFileSync(join(candidate,'dist/engine.mjs'));
  assert.equal(sha(baseline),proof.bundle);
  assert.equal(sha(input),proof.engine);
  const banner=baseline.toString().split('\n')[0];
  async function compile(contents){
    const result=await build({
      absWorkingDir:candidate,entryPoints:['engine.ts'],bundle:true,platform:'node',format:'esm',
      target:'node24',outfile:'dist/engine.mjs',write:false,legalComments:'inline',banner:{js:banner},
      plugins:[{name:'isolated-reference-layout',setup(b){
        b.onLoad({filter:/[\\/]engine\.ts$/},args=>{
          assert.equal(args.path,join(candidate,'engine.ts'));
          return {contents,loader:'ts',resolveDir:candidate};
        });
      }}]
    });
    return Buffer.from(result.outputFiles[0].contents);
  }
  assert.equal(sha(await compile(input)),sha(baseline));
  const mapped=await compile(mapping(input));
  assert.notEqual(sha(mapped),sha(baseline));
  const dist=join(import.meta.dirname,'dist');
  mkdirSync(dist,{recursive:true});
  writeFileSync(join(dist,'mapped.mjs'),mapped);
  for(const name of ['NOTICE.txt','LICENSE'])copyFileSync(join(candidate,'dist',name),join(dist,name));
  return {baseline:sha(baseline),mapped:sha(mapped)};
}
