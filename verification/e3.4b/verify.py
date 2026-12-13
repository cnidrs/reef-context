"""Verify the portable kit and repeat its calibrations without a reference checkout."""
from pathlib import Path
import hashlib
import json
import sys

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main(args):
    root=Path(__file__).resolve().parent
    index=root/'manifest.sha256'
    pin=sha(index)
    if len(args)>1 or args and args[0].lower()!=pin:
        raise SystemExit('Unexpected kit manifest pin')
    files=sorted(p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file() and p!=index)
    if index.read_bytes().decode('ascii').splitlines()!=[sha(root/f)+'  '+f for f in files]:
        raise SystemExit('Kit inventory or content mismatch')
    import check
    import selftest
    result=selftest.run()
    if (result['canonicalCases'],result['variationCases'],result['rowFaults'],result['secondWitnessFaults'])!=(20,20,66,13):
        raise SystemExit('Incomplete model coverage')
    # Even otherwise perfect projections with an unobserved edge must never score.
    rows=selftest.models()
    for row in rows:
        row['reached']=False
    failed=check.audit(selftest.encode(rows))
    if failed['ok'] or failed['matched'] or [f['code'] for f in failed['issues']]!=['barrier']*20:
        raise SystemExit('Missed barrier accepted')
    print(json.dumps(dict(manifest=pin,files=len(files),modelCases=result['canonicalCases'],
        legalVariations=result['variationCases'],rowFaults=result['rowFaults'],
        secondWitnessFaults=result['secondWitnessFaults'],missedBarriersRejected=20,
        actualCutTrials=0),indent=2))

if __name__=='__main__':
    main(sys.argv[1:])

