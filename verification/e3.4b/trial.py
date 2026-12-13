"""Optional direct controls on the pinned, uninstrumented, prebuilt historical adapter.
Use a new private scratch directory. No interrupted exchange is retried or repaired.
"""
from base64 import b64encode
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import threading

from baseline import check_reference,ENGINE,read
from check import need,decode
import facts
from facts import native_id,digest,compact

def scope(letter):
    return dict(principal='research',project='water',run=letter,visit='visit',revision='rev')

def key(letter):
    s=scope(letter)
    return compact([s[f] for f in ['principal','project','run','visit','revision']]).decode()

def snapshot(folder,labels):
    store=folder/'reef-v1'
    need(not (store/'wire.next').exists(),'marker-on-clean-exchange')
    saved=read(store,'wire.json')
    need(saved['sha256']==digest(saved['body'].encode()),'wire-checksum')
    wire=decode(saved['body'].encode())
    need(list(wire['rows'])==[key(k) for k in labels],'wire-order')
    native={}
    for k in labels:
        path=store/native_id(scope(k))/'context.db'
        with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True)) as db:
            db.execute('BEGIN')
            need(db.execute('PRAGMA journal_mode').fetchone()==('wal',),'journal-mode')
            need(db.execute('PRAGMA quick_check').fetchall()==[('ok',)],'sqlite-integrity')
            db.row_factory=sqlite3.Row
            rows=lambda sql:[dict(r) for r in db.execute(sql)]
            state,=rows('SELECT * FROM state_b')
            mapping=wire['rows'][key(k)]
            need(state['id']==native_id(scope(k)),'native-identity')
            if mapping is not None:
                facts.registry(scope(k),mapping['scope'],state['id'])
                need(mapping['generation']==state['generation'] and mapping['expires']==state['expires'],'counter')
            plan=rows("SELECT value FROM meta WHERE key='reef.workload'")
            native[k]=dict(state=state,plan=decode(plan[0]['value'].encode()) if plan else None,
                commands=rows('SELECT slot,exit,required FROM commands_b ORDER BY slot'),
                streams=rows('SELECT id,size,sha256 FROM capture_streams ORDER BY id'),
                parts=rows('SELECT id,pos,hex(data) AS bytes FROM capture_parts ORDER BY id,pos'),
                codes=rows('SELECT token,stream,start,end,sha256 FROM codes_b JOIN refs_b USING(source,ord) ORDER BY stream,start'))
    return dict(wire=wire,checksum=saved['sha256'],native=native)

def execute(entry,folder,exercise):
    folder.mkdir()
    cmd=['node',str(entry)]
    process=subprocess.Popen(cmd,cwd=folder,stdin=-1,stdout=-1,stderr=-1)
    timeout=threading.Timer(40,process.kill)
    timeout.daemon=True
    timeout.start()
    log=[]
    def ask(op,k=None,at=1,handle=None,ok=None,error=None,**more):
        q=dict(v=1,id='q'+str(len(log)+1),at=at,op=op,**more)
        if k: q.update(scope=scope(k),handle=handle or k)
        process.stdin.write(compact(q)+b'\n')
        process.stdin.flush()
        line=process.stdout.readline(16385)
        need(line.endswith(b'\n') and len(line)<=16384 and b'\r' not in line,'reply-frame',q['id'])
        reply=decode(line)
        log.append(dict(request=q,reply=reply,frameSHA256=digest(line)))
        expected=dict(v=1,id=q['id'])
        if error: expected['error']=error
        else: expected['ok']=ok or {}
        need(json.dumps(reply,sort_keys=True)==json.dumps(expected,sort_keys=True),'reply-value',q['id'])
        return log[-1]
    try:
        labels,data=exercise(ask,folder)
        out,err=process.communicate(timeout=12)
        need(process.returncode==0 and out==b'','clean-eof')
    finally:
        timeout.cancel()
        if process.poll() is None:
            process.kill()
            process.communicate()
        (folder/'exchanges.json').write_bytes(compact(log)+b'\n')
    last=snapshot(folder,labels)
    starts=[]
    for _ in range(2):
        child=subprocess.run(cmd,cwd=folder,input=b'',capture_output=True,timeout=12)
        need(child.returncode==0 and child.stdout==b'','clean-reopen')
        need(snapshot(folder,labels)==last,'cold-change')
        starts.append(dict(exit=child.returncode,stdoutBytes=len(child.stdout)))
    return dict(exchanges=log,snapshots=data,cold=starts)

def run(root,work):
    check_reference(root)
    entry=root/'adapters/typescript/main.ts'
    need(digest((root/'typescript/dist/engine.mjs').read_bytes())==ENGINE,'prebuilt-engine')
    work.mkdir(exist_ok=False)
    greeting=read(root,'conformance/profile.json')
    hello={k:greeting[k] for k in ['contract','limits']}
    controls={}
    def three(ask,folder):
        for letter in 'ABC':
            expires=30 if letter=='C' else 10
            ask('begin',letter,until=expires,expires=expires,plan=[dict(name='sample',required=True,pipes=['out'])])
            chunks={'A':[b'A1'],'B':[b'B',b'2'],'C':[b'C',b'3']}[letter]
            pos=0
            for chunk in chunks:
                args=dict(slot=0,pipe='out',start=pos,bytes=b64encode(chunk).decode())
                ask('put',letter,**args)
                if letter=='C' and pos==0:
                    ask('put',letter,**args)
                pos+=len(chunk)
            ask('seal',letter,slot=0,pipe='out',length=pos,sha256=digest(b''.join(chunks)))
            ask('outcome',letter,slot=0,value=0)
        ask('rebuild','C',ok={'generation':1})
        start=snapshot(folder,'ABC')
        facts.clock(1,start['wire']['tick'])
        for i,k in enumerate('ABC',1):
            n=start['native'][k]
            expected=[(0,b'A1')] if k=='A' else [(0,k.encode()),(1,str(i).encode())]
            facts.parts(expected,[(r['pos'],bytes.fromhex(r['bytes'])) for r in n['parts']])
            need(n['state']['expires']==(30 if k=='C' else 10) and n['state']['retired']==0,'initial-state')
            need(n['commands']==[dict(slot=0,exit=0,required=1)],'initial-command')
            need(n['streams']==[dict(id='pipe:00:0:out',size=2,sha256=digest((k+str(i)).encode()))],'initial-stream')
            need(start['wire']['rows'][key(k)]['parts']=={'pipe:00:0:out':len(expected)},'saved-parts')
        if mode=='hello':
            terminal=ask('hello',at=10,ok=hello)
        elif mode=='denied':
            terminal=ask('rebuild','C',at=10,handle='wrong',error='denied')
        else:
            terminal=ask('rebuild','C',at=10,ok={'generation':2})
        after=snapshot(folder,'ABC')
        facts.clock(10,after['wire']['tick'])
        for k in 'AB':
            old=start['native'][k]
            new=after['native'][k]
            need(after['wire']['rows'][key(k)] is None and new['state']==dict(old['state'],retired=1),'retirement')
            need(new['plan'] is None and all(not new[x] for x in ['commands','parts','streams','codes']),'residue')
        old=start['native']['C']
        now=after['native']['C']
        need(old['state']['generation']==1 and old['state']['state']=='ready','C-ready')
        expected=dict(old['state'],generation=2,last_tick=10) if mode=='published' else old['state']
        need(now==dict(old,state=expected),'target-change')
        result=dict(before=start,after=after,terminal=terminal['reply'])
        if mode=='published':
            again=ask('rebuild','C',at=10,ok={'generation':3})
            facts.repeat(terminal,again)
            repeated=snapshot(folder,'ABC')
            need(repeated['native']['C']['state']==dict(expected,generation=3),'repeat-state')
            result['repeat']=repeated
        return 'ABC',result
    for mode in ['hello','denied','published']:
        controls[mode]=execute(entry,work/mode,three)
    pairs={}
    def one(ask,folder):
        pipes={'order':['err','out'],'absent':['out']}.get(variant,['out','err'])
        plan=[dict(name='other' if variant=='name' else 'sample',required=True,pipes=pipes)]
        value='cancelled' if variant=='cancel' else 'unknown'
        tick=7 if variant=='clock' else 1
        ask('begin','A',plan=plan,until=10,expires=10)
        ask('outcome','A',slot=0,value=value)
        ask('close','A')
        receipt=ask('receipt','A',ok=dict(plan=plan,values=[value],closed=True,workload='unknown',
                sources=[dict(slot=0,pipe=p,state='absent',length=None,sha256=None) for p in pipes],
                evidence='missing',generation=0,index='pending'))
        ask('hello',at=tick,ok=hello)
        state=snapshot(folder,'A')
        facts.clock(tick,state['wire']['tick'])
        row=state['wire']['rows'][key('A')]
        facts.plan(plan,row['plan'])
        native=state['native']['A']
        need(native['plan']==dict(required=[0],optional=[],closed=True),'closure')
        cmd,=native['commands']
        facts.command(value,cmd['exit'],row['cancelled'],receipt['reply']['ok']['values'][0])
        return 'A',state
    for variant in ['anchor','name','absent','order','cancel','clock']:
        pairs[variant]=execute(entry,work/variant,one)
    anchor=pairs['anchor']['snapshots']
    for k,record in pairs.items():
        if k=='anchor':continue
        current=record['snapshots']
        need(current['native']==anchor['native'] and current['wire']!=anchor['wire'],'pair',k)
    records=[*controls.values(),*pairs.values()]
    return dict(kind='direct uninterrupted reference controls',ok=True,engine=ENGINE,
        exchanges=sum(len(v['exchanges']) for v in records),workers=len(records),coldStarts=sum(len(v['cold']) for v in records),
        comparedPairs=5,creditedCuts=0,controls=controls,pairs=pairs)

if __name__=='__main__':
    if len(sys.argv)!=3: raise SystemExit('python -B trial.py BUILT_REFERENCE NEW_PRIVATE_SCRATCH')
    print(json.dumps(run(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve()),indent=2))

