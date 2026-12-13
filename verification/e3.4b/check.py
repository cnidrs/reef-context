"""E3.4b blind interchange checker. Reads one file, never launches an adapter."""
import hashlib
import json
from pathlib import Path
import sys

OPS = {
    'init-dir':'init', 'begin-state':'begin', 'first-open':'put', 'empty-open':'seal',
    'cancel-row':'outcome', 'appended':'put',
    'rebuild-before':'rebuild', 'rebuild-after':'rebuild', 'flushed':'rebuild', 'renamed':'rebuild',
    'release-before':'release', 'release-after':'release', 'retire-before':'retire', 'retire-after':'retire',
    'sweep-A':'rebuild', 'sweep-B':'rebuild', 'sweep-pre':'rebuild', 'sweep-post':'rebuild',
    'hello-A':'hello', 'reject-A':'rebuild'
}
# Counts are aggregate native row counts. Only these fields belong to the shared snapshot.
FIELDS = ('generation','index','retired','parts','commands')
SWEEP = {'sweep-A':'A','sweep-B':'AB','sweep-pre':'AB','sweep-post':'AB','hello-A':'A','reject-A':'A'}
REQUIRED = ('op','reached','forced','reply','marker','wireTick','before','after','restarts','disposition')

class Failure(Exception):
    def __init__(self,code,field=''):
        self.code,self.field=code,field
        super().__init__(code,field)

def need(condition,code,field=''):
    if not condition:
        raise Failure(code,field)

def members(pairs):
    result={}
    for key,value in pairs:
        need(key not in result,'duplicate-key')
        result[key]=value
    return result

def invalid_number(_):
    raise Failure('number')

def decode(line):
    try:
        return json.loads(line.decode('utf-8'),object_pairs_hook=members,parse_constant=invalid_number)
    except UnicodeDecodeError:
        raise Failure('utf8') from None
    except (ValueError,RecursionError):
        raise Failure('json') from None

def number(x):
    return type(x) is int and 0<=x<=9007199254740991

def shape(data,labels,side):
    need(type(data) is dict and set(data)==set(labels),'scope',side)
    result={}
    for name in labels:
        v=data[name]
        here=side+'.'+name
        need(type(v) is dict,'snapshot',here)
        for field in FIELDS:
            need(field in v,'missing-snapshot-field',here+'.'+field)
        for field in ['generation','parts','commands']:
            need(number(v[field]),'integer',here+'.'+field)
        need(v['index'] in ('ready','pending'),'index',here)
        need(type(v['retired']) is bool,'retired-flag',here)
        result[name]={k:v[k] for k in FIELDS}
    return result

def sweep_status(after):
    retired=''.join(k for k in 'ABC' if after[k]['retired'])
    return {'A':'partial','AB':'complete'}.get(retired,'invalid')

def transition(case,before,after):
    """Derive the expected post-exit projection from the observed precondition."""
    for key,s in before.items():
        need(not s['retired'],'initial-retired','before.'+key)
        need(s['generation'] or s['index']=='pending','zero-ready','before.'+key)
    expected={key:s.copy() for key,s in before.items()}
    if case=='begin-state':
        expected['A']=dict(generation=0,index='pending',retired=False,parts=0,commands=0)
    elif case in SWEEP:
        for key,s in before.items():
            need(s['parts']>=1,'sweep-setup','before.'+key)
        need(before['C']['generation']==1 and before['C']['index']=='ready','target-setup','before.C')
        actual=''.join(k for k in 'ABC' if after[k]['retired'])
        need(actual==SWEEP[case],'retirement-order','after')
        for key in SWEEP[case]:
            expected[key].update(retired=True,parts=0,commands=0)
        if case=='sweep-post':
            expected['C'].update(generation=2,index='ready')
    elif case!='init-dir':
        a=expected['A']
        if case in ('first-open','empty-open'):
            a['index']='pending'
        elif case=='cancel-row':
            a['commands']+=1
        elif case=='appended':
            need(a['parts']==1,'append-setup','before.A.parts')
            a.update(parts=2,index='pending')
        elif case in ('rebuild-before','rebuild-after','flushed','renamed'):
            need(a['generation']==1,'publication-setup','before.A.generation')
            if case in ('rebuild-before','rebuild-after'):
                need(a['parts']>=1,'mixed-setup','before.A.parts')
            if case!='rebuild-before':
                a.update(generation=2,index='ready')
        elif case in ('release-before','release-after'):
            need(a['parts']>=1,'release-setup','before.A.parts')
        elif case=='retire-after':
            a.update(retired=True,parts=0,commands=0)
        else:
            need(case=='retire-before','unknown-transition')
    for key,s in expected.items():
        for field in FIELDS:
            need(after[key][field]==s[field],'visibility-'+field,'after.'+key+'.'+field)
    return sweep_status(after) if case in SWEEP else None

def evaluate(row):
    case=row['case']
    for key in REQUIRED:
        need(key in row,'missing-field',key)
    need(row['op']==OPS[case],'operation','op')
    # Do not count startup dispositions for trials without a witnessed forced stop.
    need(row['reached'] is True,'barrier','reached')
    need(row['forced'] is True,'worker-stop','forced')
    need(row['reply'] is False,'reply','reply')
    marker={'init-dir':'absent','flushed':'snapshot','renamed':'absent'}.get(case,'pending')
    need(row['marker']==marker,'marker','marker')
    tick=row['wireTick']
    need(tick is None if case=='init-dir' else number(tick),'snapshot-tick','wireTick')
    if case in SWEEP:
        need(tick==1,'sweep-clock','wireTick')
    ids='ABC' if case in SWEEP else 'A'
    pre=shape(row['before'],'' if case in ('init-dir','begin-state') else ids,'before')
    post=shape(row['after'],'' if case=='init-dir' else ids,'after')
    sweep=transition(case,pre,post)
    expected='opened' if case=='renamed' else 'refused'
    need(row['disposition']==expected,'startup','disposition')
    restarts=row['restarts']
    need(type(restarts) is list and len(restarts)==2,'cold-count','restarts')
    for i,r in enumerate(restarts):
        field='restarts.'+str(i)
        need(type(r) is dict and type(r.get('exit')) is int,'cold-exit-type',field)
        # The frozen Node worker exits 1 on this uncaught startup failure.
        need(r['exit']==int(expected=='refused'),'cold-exit',field+'.exit')
        need(number(r.get('stdoutBytes')) and r['stdoutBytes']==0,'cold-stdout',field+'.stdoutBytes')
    label='no-scope' if not post else ','.join(
        k+':'+('retired' if s['retired'] else s['index'])+'@'+str(s['generation']) for k,s in post.items())
    result=dict(case=case,visibility=label,marker=marker,wireTick=tick,startup=expected)
    if sweep:
        result['retirementSweep']=sweep
    return result

def audit(data):
    issues=[]
    seen=set()
    accepted=[]
    extra=[]
    count=0
    lines=data.split(b'\n')
    if lines[-1]==b'':
        lines.pop()
    for line_no,line in enumerate(lines,1):
        count+=1
        case=None
        try:
            row=decode(line)
            need(type(row) is dict,'row')
            name=row.get('case')
            need(type(name) is str and bool(name.strip()),'case')
            case=name if name in OPS else None
            need(name not in seen,'duplicate-case')
            seen.add(name)
            if not case:
                extra.append(line_no)
                continue
            accepted.append(evaluate(row))
        except Failure as f:
            issues.append(dict(line=line_no,case=case,code=f.code,field=f.field))
    for case in OPS:
        if case not in seen:
            issues.append(dict(case=case,code='missing-case'))
    return dict(check='E3.4b minimum interchange',ok=not issues,sha256=hashlib.sha256(data).hexdigest(),
                rows=count,required=len(OPS),matched=len(accepted),unscoredExtraLines=extra,
                accepted=accepted,issues=issues,
                scope='Reported projections only. Inspect raw barriers, worker identity, WAL snapshots, metadata, cold stderr and uninterrupted controls separately.')

def inspect_dir(directory):
    try:
        return audit((Path(directory)/'cuts.jsonl').read_bytes())
    except OSError:
        return dict(ok=False,issues=[dict(code='unreadable-cuts')])

def main(argv):
    if len(argv)!=1:
        print('Usage: python -B check.py PATH_TO_RESULTS_DIR',file=sys.stderr)
        return 2
    result=inspect_dir(argv[0])
    print(json.dumps(result,indent=2))
    return 0 if result['ok'] else 1

if __name__=='__main__':
    sys.exit(main(sys.argv[1:]))

