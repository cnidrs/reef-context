"""Read-only cross-checks against the supplied reference export, independent of any cut producer."""
import json
from pathlib import Path
import sys
from check import need,decode
from facts import digest,repeat,plan

ENGINE='0a9b2ab0b4e8f0ebd7d9564c370eb45fd93dda57d4a45b91f0fb648c7e7bc4d3'
PINS={
    'conformance/manifest.sha256':'e01556af07c71507c9a15a52472cd82123523901059612071652a0851e8b9013',
    'conformance/freeze.sha256':'ea09575ab5bedfaf6afb67cdf8d073922a178c0d989d91bfb5f16f0d890d9570',
    'proposals/e3.1/manifest.sha256':'8f7d072acb6d92748c33c2f24ca97d3ed632303c498d4591d348eff8ed171580',
    'verification/e3.3/manifest.sha256':'0d792fc3337d103b421d654b942d0dd3d14f207dcdffc0327d32e58b399fe142',
    'verification/publication/observations/summary.json':'34b7cd37121d16f7840349c1fd369a5777ae6b0910fb16e3c272d4f213085ce4'
}

def read(root,name):
    return decode((root/name).read_bytes())

def check_reference(root):
    inventory={}
    for rel,pin in PINS.items():
        file=root/rel
        need(digest(file.read_bytes())==pin,'reference-pin',rel)
        if rel.endswith('.sha256'):
            entries=file.read_bytes().decode().splitlines()
            for line in entries:
                sha,path=line.split('  ',1)
                need(digest((file.parent/path).read_bytes())==sha,'reference-file',path)
            inventory[rel]=len(entries)
    obs=root/'verification/publication/observations'
    report=read(obs,'summary.json')
    need(report['engine']==ENGINE,'engine-pin')
    for k,path in [('lock','typescript/package-lock.json'),('source','typescript/engine.ts')]:
        need(report[k]==digest((root/path).read_bytes()),'source',k)
    for name,sha in report['adapter'].items():
        need(sha==digest((root/'adapters/typescript'/name).read_bytes()),'adapter',name)
    # These order checks locate the evidence basis. They cannot prove runtime reachability.
    source=(root/'adapters/typescript/service.ts').read_text(encoding='utf8')
    steps=['const q = envelope(raw)','check(q.at >= this.store.tick','this.store.start()',
           'await this.advance(q.at)','await this.dispatch(q)','if (err instanceof Rejection) this.store.commit()',
           'this.store.commit();\n    return ok']
    indices=[source.index(step) for step in steps]
    need(indices==sorted(indices),'exchange-order')
    store=(root/'adapters/typescript/store.ts').read_text(encoding='utf8')
    need(store.index("writeFileSync(intent, JSON.stringify")<store.index('renameSync(intent, state)'),'flush-order')
    engine=(root/'typescript/engine.ts').read_text(encoding='utf8')
    need('DELETE FROM capture_parts; DELETE FROM capture_streams; UPDATE state_b SET retired=1' in engine,
         'retirement-projection')
    def trace(case):
        rows=[decode(line) for line in (root/'conformance/cases'/(case+'.jsonl')).read_bytes().splitlines()]
        return {r['request']['id']:r for r in rows if 'request' in r}
    q=trace('07-replay')
    need(q['q2']['discard'] is True and q['q2']['request']['op']=='put','lost-reply')
    need({**q['q2']['request'],'id':'q4'}==q['q4']['request'],'part-repeat')
    need([q[k]['reply']['error'] for k in ['q5','q6','q7']]==['conflict','conflict','gap'],'part-conflict')
    raw=b'x'*65535+b'y'
    need(q['q8']['request']['sha256']==digest(raw) and q['q8']['request']['length']==len(raw),'part-digest')
    for i in range(8):
        value=q['q'+str(10+i)]['reply']['ok']
        need(value['sha256']==digest(raw) and value['bytes']=={'$bytes':['part',8192*i,8192*(i+1)]},'read-back')
    q=trace('16-reference')
    repeat(q['q4'],q['q7'])
    need(q['q8']['reply']['error']=='preview','stale-ticket')
    q=trace('05-unknown')
    need(q['q5']['reply']['ok']['values']==['unknown','cancelled'],'cancellation')
    plan(q['q1']['request']['plan'],q['q5']['reply']['ok']['plan'])
    q=trace('28-order')
    order=[(k,p) for k,s in enumerate(q['q1']['request']['plan']) for p in s['pipes']]
    hits=[(h['slot'],h['pipe']) for h in q['q9']['reply']['ok']['hits']]
    need(hits==[x for x in order for _ in range(2)],'hit-order')
    q=trace('18-lease')
    need((q['q15']['request']['at'],q['q16']['request']['at'],q['q16']['reply']['error'])==(8,10,'denied'),'clock')
    q=trace('20-expiry')
    need((q['q4']['request']['at'],q['q5']['request']['at'],q['q5']['request']['op'])==(1,9,'search'),'read-clock')
    # The older observer used a request on restart. Its rows cannot fill the new EOF trials.
    saved=obs/'publication-cuts.json'
    need(digest(saved.read_bytes())==report['runs']['publication-cuts']['sha256'],'cuts-pin')
    old=decode(saved.read_bytes())
    need(old['engine']==ENGINE,'cuts-build')
    seen=set()
    for row in old['cuts']:
        mode,edge=row['mode'],row['edge']
        seen.add((mode,edge))
        prior=dict(generation=1,state='ready' if mode=='repeat' else 'pending',skipped=int(mode=='repeat'),codes=['Q915'])
        post=dict(generation=2,state='ready',skipped=int(mode!='sealed'))
        codes=['Q915','R812'] if mode=='sealed' else ['Q915']
        need(row['prior']==prior and row['writer']==dict(edge=edge,row=post,codes=codes,inTransaction=edge=='before'),
             'prior-or-writer')
        need(row['visible']==(prior if edge=='before' else dict(post,codes=codes)),'reader')
        need(row['forcedExit'] is True and row['reply'] is False and row['bytesVerified'] is True and
             row['metadataGeneration']==1 and row['refusals']==2,'old-interruption')
    need(len(old['cuts'])==6 and seen=={(m,e) for m in ['sealed','mixed','repeat'] for e in ['before','after']},'old-coverage')
    return dict(ok=True,reference='8224a24e584b13ec498de8d71a566cdb89e5ed08',engine=ENGINE,
                manifests=inventory,pins=PINS,adapterFiles=len(report['adapter']),sourceOrder=True,
                fixtureCases=['07-replay','16-reference','05-unknown','28-order','18-lease','20-expiry'],
                oldCuts=6,oldRefusals=12,newTrialsCredited=0,oldCutsSHA256=digest(saved.read_bytes()))

if __name__=='__main__':
    if len(sys.argv)!=2: raise SystemExit('python -B baseline.py REFERENCE_EXPORT')
    print(json.dumps(check_reference(Path(sys.argv[1])),indent=2))

