# E3.6f · Integrated clock regression

Run in a fresh short-path Windows export with PowerShell 7.4+, Node 24.19.0 and CPython 3.12 (assertions enabled). Choose a **new**, short private output path outside the export. Use a populated npm cache for the offline install below. The PR workflow fetches the same locked dependencies without lifecycle scripts. All workers use synthetic local stores.

```powershell
Push-Location typescript
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Install failed' }
Pop-Location
pwsh -NoProfile -File verification/e36-clock/check.ps1 -OutputDirectory C:\scratch\reef-check
```

If `python` is a Store alias, pass `-Python` with the full path to the 3.12 interpreter. Stop on failure and keep the private output. The check builds `dist` and `dist-e36d`, runs the independent schedules and the builder boundary and interruption probes, compares 63 public cases per layout including all 46 available wire hashes, and checks the seven reference and 28 candidate recovery schedules. Seven are shared. It also runs the corrected direct engine tests and recovery calibration. It is not a benchmark or a replacement independent acceptance review.

## What must stay distinct

* The [historical verdict](../../docs/e36c-review.md) applies to the original prototype. The [E3.6e acceptance](../../docs/e36e-review.md) applies to the 23 paths in `candidate.sha256`. Of those, 11 are in `overlay.sha256` and 12 are identical copies. The original reference, pilot, vendor selection and kit remain in place. The copied `verification/e3.6d/index.html` describes the original blind kit; use `check.ps1` for this version.
* `clock.py`, `boundary.json` and both inventories are unchanged builder files. `EXPECTED.md` and `independent/` come from the separate E3.6e reviewer. `regression.sha256` binds both sets. The script recreates the reviewer's relative directory layout in the output directory; it imports only the hash and path helpers from `inputs.py`. No review ZIPs are required for these checks.
* A missing generation 2 reply above the calendar limit is **expected only on the two historical workers**. The corrected worker must reply, retain numeric time, and recover the publication without a retry. The [independent expectations](EXPECTED.md) are mandatory because both historical layouts share the defect.
* The independent transcript is `review/oracle.jsonl` under the output directory. Builder logs are under `boundary/` and `cuts/`. The public candidate reports and builder scratch directories are generated under `out/` and `scratch/` in the export. Never commit private logs, generated builds or stores.
