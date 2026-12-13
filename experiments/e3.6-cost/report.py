from pathlib import Path
import json, sys
from html import escape
from statistics import median
from hashlib import sha256
root=Path(sys.argv[1])
store=root/'verification/catalog/cost'
summary=json.loads((store/'summary.json').read_bytes())
raw=(store/'samples.jsonl').read_bytes()
assert sha256(raw).hexdigest()==summary['records']
data=[json.loads(s) for s in raw.splitlines()]
head="""<!doctype html><html lang="en" style="background:#08151c;color:#ecf6f9;color-scheme:dark only"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark only">
<title>Catalog measurements · reef-context</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#08151c;font:16px/1.55 system-ui,sans-serif;color:#bed3dd}main{max-width:970px;width:calc(100% - 44px);margin:auto;padding:24px 0 56px}
nav,.choice,.legend,.r{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav{padding-bottom:16px;border-bottom:1px solid #29424e}a,.k{color:#84e5ce}a{text-underline-offset:4px}
h1,h2,strong{color:#eff9fb;line-height:1.22}h1{font-size:clamp(29px,5vw,46px);margin:38px 0 12px}h2{font-size:21px;margin:0 0 12px}p{max-width:80ch}
.legend,.choice{justify-content:flex-start}.legend{font-size:14px;margin:16px 0 8px}.k{letter-spacing:.12em;font-size:12px;text-transform:uppercase;font-weight:700}
button,select{background:#102732;border:1px solid #466372;color:#dbeef6;padding:9px 16px;font:inherit;border-radius:7px;cursor:pointer}
button[aria-pressed=true]{background:#174942;color:#b4f9e6;border-color:#71cbb6}button:focus-visible,a:focus-visible{outline:3px solid #f9cc86}
section,aside{padding:23px;border:1px solid #2b4652;background:#0c202b;border-radius:14px;margin:20px 0}
.pair{display:grid;gap:8px}.r{display:grid;grid-template-columns:115px 1fr 116px;font-variant-numeric:tabular-nums;gap:10px}
b{display:block;height:11px;border-radius:2px;background:#76a7dd}.right b{background:#60d2b8}.r span:last-child{text-align:right;color:#e2ecf2}
h3{font-size:15px;color:#c9deeb;margin:22px 0 6px}small{display:block;color:#afc6d0;margin-top:18px}
table{font:14px/1.45 system-ui,sans-serif;width:100%;font-variant-numeric:tabular-nums;border-collapse:collapse}
th,td{text-align:right;border-bottom:1px solid #294450;padding:10px 6px}th:first-child,td:first-child{text-align:left}th{color:#e0f1f6}
@media(max-width:640px){main{width:calc(100% - 28px)}section,aside{padding:14px}.r{grid-template-columns:78px 1fr 98px;font-size:14px;gap:6px}button{padding:9px 12px}table{font-size:13px}th,td{padding:8px 3px}th{overflow-wrap:anywhere}.choice strong{flex-basis:100%}}
@media print{html,body,main{background:#08151c!important;print-color-adjust:exact}}
</style></head><body><main>
<nav><a href="index.html#catalog">← Catalog decision</a><span class="k">reef-context / E3.6</span></nav>
<h1>What changes with a catalog?</h1>
<p>One run holds the same 17-byte stream at every size. The other runs have a plan and no content. Choose the number of scopes to compare the serialized v1 reference with the isolated prototype.</p>
<div class="choice" aria-label="Active scopes"><strong>Scopes</strong>""" + ''.join(f'<button aria-pressed="{str(n==32).lower()}" aria-controls="p{n}" data-n="{n}">{n}</button>' for n in [1,8,32]) + '</div><div aria-live="polite">'
def card(title,a,b,unit):
    values=[a,b]
    rows=''
    for val,lab,cls in [(a,'Reference','left'),(b,'Catalog','right')]:
        rendered=f'{val/1000:,.2f} ms' if unit=='ms' else f'{val:,} {unit}'
        rows+=f'<div class="r {cls}"><span>{lab}</span><b style="width:{val/max(1,*values)*100:.3f}%" aria-hidden="true"></b><span>{rendered}</span></div>'
    return f'<h3>{title}</h3><div class="pair">{rows}</div>'
for n in [1,8,32]:
    groups=[[r for r in data if r['kind']==kind and r['n']==n] for kind in ('control','catalog')]
    def pair(f):return [median(f(d) for d in g) for g in groups]
    def stat(label,key):return pair(lambda d:next(s[key] for s in d['calls'] if s['label']==label))
    hide='' if n==32 else ' hidden'
    head+=f'<div id="p{n}"{hide}><section><h2>Elapsed time · {n} scope'+('s' if n>1 else '')+'</h2>'
    for title,key in [('Same-tick greeting','hello'),('Advance by one tick without expiry','advance'),('Rebuild one search index','rebuild'),('Launch through fresh attachment','attach'),('Launch through exact read','coldRead')]:
        head+=card(title,*stat(key,'us'),'ms')
    head+='<small>Five ordinary trials per layout. Each bar pair has its own scale. Medians include process and filesystem noise. The last two measurements overlap. A file size observation follows attachment before the read.</small></section>'
    head+='<section><h2>Retained storage</h2>'
    for title,f in [('Directory metadata after close, including identity file',lambda d:d['closed']['metadata']+d['closed']['identity']),('Run database files after close',lambda d:d['closed']['runBytes']),('Run database files after all scopes retire',lambda d:d['expiry']['closed']['runBytes'])]:
        head+=card(title,*pair(f),'B')
    head+=card('Combined write-ahead logs after rebuild',*pair(lambda d:next(s['catalogWal']+s['runWal'] for s in d['calls'] if s['label']=='rebuild')),'B')
    head+=f'<small>Both layouts denied all {n} expired scopes in every trial. The catalog still recorded {n} pending cleanup obligation'+('s' if n>1 else '')+'. Logical file lengths exclude shared memory and filesystem overhead. Retained bytes give no evidence of the recoverability or erasure of specific content.</small></section>'
    head+='<section><h2>Same-tick greeting</h2><table><thead><tr><th>Observed at Node</th><th>Reference</th><th>Catalog</th></tr></thead><tbody>'
    for title,k in [('File write bytes','fileBytes'),('Flush requests','flush'),('Renames','rename'),('Explicit commits','commit'),('Statement reads','query')]:
        a,b=stat('hello',k)
        head+=f'<tr><td>{title}</td><td>{a:,}</td><td>{b:,}</td></tr>'
    head+='</tbody></table><small>Separate instrumented trials. The observer sees synchronous JavaScript file calls and explicit SQLite transaction boundaries. SQLite performs its own internal writes and flushes. A zero here cannot establish zero physical I/O.</small></section></div>'
head+='''</div>
<aside><h2>Reproduce the comparison</h2>Windows · Node 24.19.0 · one worker at a time. Each trial compares parsed replies across ordinary and metered runs. Verify the <a href="../verification/catalog/cost/samples.jsonl">raw observations</a> and <a href="../verification/catalog/cost/summary.json">medians</a> with the <a href="../experiments/e3.6-cost/compare.py">saved-record checker</a>. See the <a href="index.html#catalog">method and limits</a> before drawing conclusions about another workload.</aside>
<script>
const choices=document.querySelectorAll("button");
choices.forEach(btn=>btn.onclick=()=>choices.forEach(other=>{
other.setAttribute("aria-pressed",String(btn===other));document.getElementById("p"+other.dataset.n).hidden=btn!==other;
}));
</script>
</main></body></html>
'''
(root/'docs/catalog-results.html').write_bytes(head.encode())
