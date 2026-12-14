"""Checks with a second witness. These facts cannot be inferred from cuts.jsonl alone."""
from check import need
import hashlib
import json

def digest(data):
    return hashlib.sha256(data).hexdigest()

def compact(obj):
    return json.dumps(obj,separators=(',',':'),ensure_ascii=False).encode()

def native_id(scope):
    return digest(compact([scope['principal'],scope['project'],scope['run'],
                           scope['visit']+'.'+scope['revision'],1]))

def plan(expected,actual):
    need(len(expected)==len(actual),'slots')
    for left,right in zip(expected,actual):
        need(left['name']==right['name'],'command-name')
        need(left['required'] is right['required'],'required-flag')
        need(set(left['pipes'])==set(right['pipes']),'pipe-membership')
        need(left['pipes']==right['pipes'],'pipe-order')

def command(expected,native_exit,cancelled,observed):
    # Used only with a witnessed row at slot zero. A missing row is a separate state.
    need(native_exit is None,'nullable-exit')
    need(cancelled==([0] if expected=='cancelled' else []),'cancellation')
    need(observed==expected,'outcome')

def registry(scope,observed,identity):
    need(scope==observed and identity==native_id(scope),'scope-binding')

def clock(last_accepted,saved):
    need(type(saved) is int and last_accepted==saved,'global-tick')

def repeat(first,second):
    a,b=first['request'],second['request']
    need(a['id']!=b['id'] and a['op']=='rebuild' and
         {k:v for k,v in a.items() if k!='id'}=={k:v for k,v in b.items() if k!='id'},'repeat-setup')
    for q,row in [(a,first),(b,second)]:
        need(row['reply']['id']==q['id'] and 'ok' in row['reply'],'repeat-response')
    x,y=[row['reply']['ok']['generation'] for row in [first,second]]
    need(type(x) is int and type(y) is int and y==x+1,'repeat-generation')

def parts(expected,observed):
    # Preserve boundaries even when the joined bytes, length and digest agree.
    need(len(observed)==len(expected),'part-count')
    need([r[0] for r in observed]==[r[0] for r in expected],'part-boundary')
    need([r[1] for r in observed]==[r[1] for r in expected],'part-content')

def sweep_claim(projection,described_complete):
    need(projection in ('complete','partial') and
         described_complete is (projection=='complete'),'sweep-claim')

def refusal(exit_code,output,diagnostic):
    need(exit_code==1 and not output and 'inconsistent adapter or engine state' in diagnostic,
         'refusal-reason')

