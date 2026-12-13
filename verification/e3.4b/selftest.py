"""Only in-memory models. No synthetic cut file is ever installed as evidence."""
from copy import deepcopy
import json
import check
import facts

def snapshot(g=0,index='pending',n=0,k=0,dead=False):
    return dict(generation=g,index=index,retired=dead,parts=n,commands=k)

def models():
    cases=[]
    def row(name,op,old,new,mark='pending',tick=3,start='refused',exit_code=1):
        cases.append(dict(case=name,op=op,before=deepcopy(old),after=deepcopy(new),marker=mark,wireTick=tick,
            reached=True,forced=True,reply=False,disposition=start,
            restarts=[dict(exit=exit_code,stdoutBytes=0) for _ in range(2)]))
    a=lambda s:{'A':s}
    blank=a(snapshot())
    pending=a(snapshot(1,'pending',2,1))
    ready=a(snapshot(2,'ready',2,1))
    row('init-dir','init',{}, {},'absent',None)
    row('begin-state','begin',{},blank,tick=0)
    row('first-open','put',blank,blank)
    row('empty-open','seal',a(snapshot(1,'ready')),a(snapshot(1)))
    row('cancel-row','outcome',ready,a(snapshot(2,'ready',2,2)))
    row('appended','put',a(snapshot(1,'ready',1,1)),pending)
    row('rebuild-before','rebuild',pending,pending)
    row('rebuild-after','rebuild',pending,ready)
    row('flushed','rebuild',a(snapshot(1,'ready',2,1)),ready,'snapshot')
    row('renamed','rebuild',pending,ready,'absent',4,'opened',0)
    row('release-before','release',ready,ready)
    row('release-after','release',pending,pending)
    row('retire-before','retire',ready,ready)
    row('retire-after','retire',ready,a(snapshot(2,'ready',dead=True)))
    base=dict(A=snapshot(n=1,k=1),B=snapshot(2,'ready',2,2),C=snapshot(1,'ready',3,1))
    one=dict(base,A=snapshot(dead=True))
    two=dict(one,B=snapshot(2,'ready',dead=True))
    done=dict(two,C=snapshot(2,'ready',3,1))
    row('sweep-A','rebuild',base,one,tick=1)
    row('sweep-B','rebuild',base,two,tick=1)
    row('sweep-pre','rebuild',base,two,tick=1)
    row('sweep-post','rebuild',base,done,tick=1)
    row('hello-A','hello',base,one,tick=1)
    row('reject-A','rebuild',base,one,tick=1)
    return cases

def encode(rows):
    return b''.join(facts.compact(x)+b'\n' for x in rows)

def run():
    original=models()
    wire=encode(original)
    good=check.audit(wire)
    summary={r['case']:r for r in good['accepted']}
    check.need(good['ok'] and len(summary)==20,'invalid-model')
    for k in ['sweep-A','sweep-B','sweep-pre','sweep-post','hello-A','reject-A']:
        facts.sweep_claim(summary[k]['retirementSweep'],k in ('sweep-B','sweep-pre','sweep-post'))
    check.need(sum(x['startup']=='refused' for x in summary.values())==19,'startup-model')
    flexible=deepcopy(original[::-1])
    for r in flexible:
        r['extra']={'hint':'unscored'}
        r['restarts'][0]['extended']=True
        for v in r['before'].values():
            v['details']={'changed':True}
        if r['case'] in ('rebuild-before','rebuild-after'):
            r['before']['A']['index']='ready'
            if r['case']=='rebuild-before':
                r['after']['A']['index']='ready'
    alternate=check.audit(encode(flexible).replace(b'\n',b'\r\n').rstrip())
    check.need(alternate['ok'] and alternate['matched']==20,'legal-variation')
    failed=[]
    def negative(label,blob,want):
        result=check.audit(blob)
        codes=[f['code'] for f in result['issues']]
        check.need(not result['ok'] and codes==[want],'escaped-or-wrong-reason',label+str(codes))
        failed.append(dict(test=label,detected=codes[0]))
    def change(name,path,value,want):
        rows=deepcopy(original)
        v=next(x for x in rows if x['case']==name)
        chain=path.split('.')
        for elem in chain[:-1]:
            v=v[int(elem) if elem.isdecimal() else elem]
        if value is ...:
            del v[chain[-1]]
        else:
            v[chain[-1]]=value
        negative(name+' '+path+' '+repr(value),encode(rows),want)
    for args in [
        ('init-dir','wireTick',0,'snapshot-tick'),('init-dir','marker','pending','marker'),
        ('begin-state','after.A.commands',1,'visibility-commands'),
        ('begin-state','after.A.parts',None,'integer'),
        ('first-open','after.A.parts',1,'visibility-parts'),
        ('empty-open','after.A.index','ready','visibility-index'),
        ('cancel-row','after.A.commands',1,'visibility-commands'),
        ('appended','after.A.parts',1,'visibility-parts'),
        ('appended','after.A.index','ready','visibility-index'),
        ('appended','before.A.parts',0,'append-setup'),
        ('rebuild-before','after.A.generation',2,'visibility-generation'),
        ('rebuild-after','after.A.generation',1,'visibility-generation'),
        ('rebuild-after','after.A.index','pending','visibility-index'),
        ('rebuild-before','before.A.generation',0,'publication-setup'),
        ('rebuild-after','after.A.parts',True,'integer'),
        ('rebuild-before','after.A.generation',1.0,'integer'),
        ('flushed','marker','pending','marker'),('flushed','disposition','opened','startup'),
        ('renamed','marker','snapshot','marker'),('renamed','disposition','refused','startup'),
        ('renamed','restarts.1.exit',1,'cold-exit'),
        ('release-before','reply',True,'reply'),('release-after','after.A.commands',0,'visibility-commands'),
        ('release-after','after.A.parts',0,'visibility-parts'),
        ('retire-before','after.A.retired',True,'visibility-retired'),
        ('retire-after','after.A.parts',1,'visibility-parts'),
        ('retire-after','after.A.commands',1,'visibility-commands'),
        ('retire-after','after.A.generation',0,'visibility-generation'),
        ('sweep-A','after.B.retired',True,'retirement-order'),
        ('sweep-B','after.B.retired',False,'retirement-order'),
        ('sweep-B','after.C.generation',2,'visibility-generation'),
        ('sweep-pre','after.C.generation',2,'visibility-generation'),
        ('sweep-post','after.C.generation',1,'visibility-generation'),
        ('sweep-post','after.C.parts',2,'visibility-parts'),
        ('sweep-A','wireTick',10,'sweep-clock'),
        ('hello-A','op','rebuild','operation'),('reject-A','op','hello','operation'),
        ('reject-A','after.C.retired',True,'retirement-order'),
        ('sweep-A','before.C',...,'scope'),('sweep-B','after.B',...,'scope'),
        ('hello-A','before.A.parts',0,'sweep-setup'),
        ('sweep-pre','before.C.index','pending','target-setup'),
        ('sweep-post','after.A.retired',1,'retired-flag'),
        ('sweep-post','after.A.commands',...,'missing-snapshot-field'),
        ('init-dir','reached',False,'barrier'),('release-after','reached',1,'barrier'),
        ('retire-before','forced',False,'worker-stop'),('reject-A','reply',0,'reply'),
        ('flushed','wireTick',None,'snapshot-tick'),('renamed','wireTick',-1,'snapshot-tick'),
        ('appended','marker','other','marker'),('hello-A','restarts',[],'cold-count'),
        ('sweep-A','restarts.0.exit',0,'cold-exit'),('sweep-B','restarts.1.exit',True,'cold-exit-type'),
        ('release-before','restarts.1.stdoutBytes',1,'cold-stdout'),
        ('release-before','disposition','inconclusive','startup'),('cancel-row','before',...,'missing-field')
    ]:
        change(*args)
    swapped=deepcopy(original)
    row=next(x for x in swapped if x['case']=='sweep-A')
    row['after']['A'],row['after']['B']=row['after']['B'],row['after']['A']
    negative('B retired before A',encode(swapped),'retirement-order')
    negative('duplicate trial',wire+encode(original[:1]),'duplicate-case')
    negative('missing trial',encode(original[:-1]),'missing-case')
    negative('bad JSON',wire+b'{\n','json')
    negative('empty line',wire+b'\n','json')
    negative('bad encoding',wire+b'\xff\n','utf8')
    negative('array',wire+b'[]\n','row')
    negative('duplicate nested key',wire+b'{"other":{"x":1,"\\u0078":2}}\n','duplicate-key')
    negative('non-finite number',wire+b'{"x":NaN}\n','number')

    # Negative controls requiring facts not carried by a cut row.
    scope=dict(principal='p',project='o',run='A',visit='v',revision='r')
    slot=dict(name='build',required=True,pipes=['err','out'])
    def rebuild(i,g):
        return dict(request=dict(op='rebuild',scope=scope,id=i),reply=dict(id=i,ok=dict(generation=g)))
    claims=[]
    def calibration(label,fn,valid,bad,expected):
        fn(*valid)
        try:
            fn(*bad)
        except check.Failure as e:
            check.need(e.code==expected,'wrong-reason',label)
            claims.append(dict(test=label,detected=e.code))
        else:
            raise check.Failure('escaped',label)
    for name,field,value in [('pipe-order','pipes',['out','err']),('pipe-membership','pipes',['err']),
                         ('command-name','name','run'),('required-flag','required',False)]:
        calibration(name,facts.plan,([slot],[slot]),([slot],[{**slot,field:value}]),name)
    calibration('omitted cancellation',facts.command,('cancelled',None,[0],'cancelled'),
                ('cancelled',None,[],'unknown'),'cancellation')
    calibration('swapped binding',facts.registry,(scope,scope,facts.native_id(scope)),
                (scope,scope,facts.native_id(dict(scope,run='B'))),'scope-binding')
    calibration('denial clock',facts.clock,(10,10),(10,8),'global-tick')
    calibration('rebuild deduplicated',facts.repeat,(rebuild('a',1),rebuild('b',2)),
                (rebuild('a',1),rebuild('b',1)),'repeat-generation')
    chunks=[(0,b'ab'),(2,b'cd')]
    calibration('wrong part count',facts.parts,(chunks,chunks),(chunks,[(0,b'abcd')]),'part-count')
    calibration('same bytes split differently',facts.parts,(chunks,chunks),
                (chunks,[(0,b'a'),(1,b'bcd')]),'part-boundary')
    calibration('changed acknowledged bytes',facts.parts,(chunks,chunks),
                (chunks,[(0,b'ax'),(2,b'cd')]),'part-content')
    partial=summary['sweep-A']['retirementSweep']
    calibration('partial called complete',facts.sweep_claim,(partial,False),(partial,True),'sweep-claim')
    calibration('unrelated startup crash',facts.refusal,(1,b'','inconsistent adapter or engine state'),
                (1,b'','unrelated process exit'),'refusal-reason')
    return dict(kind='MODEL ONLY',ok=True,canonicalCases=len(summary),variationCases=alternate['matched'],
                canonicalSHA256=good['sha256'],rowFaults=len(failed),secondWitnessFaults=len(claims),
                rowDetections=failed,secondWitnessDetections=claims)

if __name__=='__main__':
    print(json.dumps(run(),indent=2))

