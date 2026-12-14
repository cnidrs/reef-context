# E3.6a · Transactional catalog prototype

[Dark reading copy](index.html#catalog)

**Historical result: E3.6a was not accepted.** The [E3.6c independent review](e36c-review.html) returned **A · REQUEST CHANGES** for the frozen prototype. [E3.6e accepted the separate E3.6d correction](e36e-review.md), not this build. Both reviews returned **B · READY WITH PREREQUISITES**. [E3.7b implementation remains on hold](e37b-assignment.md).

**What the owner approved.** On 13 December 2026, E3.5b authorized a disposable experiment and independent test preparation. E3.7a retained the transactional directory catalog and per-run SQLite databases as the preferred research direction. The serialized TypeScript v1 adapter remains the control. The production layout is undecided.

**What worked.** When north’s database was missing, corrupt or misbound, the worker refused north and exited. A fresh worker with a new grant could read south’s exact bytes and verify a citation. This demonstrates recovery after restart, not continuous service in the original worker. A missing, corrupt or ambiguous catalog blocked even a greeting.

## Why the passing suites were not enough

The reviewer tested a sealed `K7` stream outside the 63 public scenarios and 28 recovery schedules. Both layouts published generation 1 at tick `8,640,000,000,000,000`. At `8,640,000,000,000,001`, both workers exited without the required generation 2 reply. The lease and scope remained valid. The catalog kept the higher tick and the run retained ready generation 1. Fresh attachment found `K7` at `[0,2)` without another rebuild. The reference refused to reopen.

**One blocker, two findings.** The shared [engine](../typescript/engine.ts) passes a logical tick to the [index writer](../typescript/upstream/src/core/store/fts.ts) as a calendar timestamp. The date conversion cannot represent every [v1 tick](../conformance/contract.html) (I-01). Comparing two implementations that share this code missed the defect (V-01). A correction must preserve logical time and pass a separate test that expects generation 2 independently of either implementation.

## Five decisions

| Decision | Required behaviour |
| --- | --- |
| Healthy runs may continue | After a proven local fault, a fresh grant must permit attachment, exact reads and citation verification in an unaffected run. Withhold access whenever shared eligibility is uncertain. |
| Logical retirement comes first | Commit permanent denial for every due full scope together with the directory clock. Invalidate handles and preview tickets. Track outstanding cleanup separately. A retained file grants no access. |
| Defer universal history | Recover current state only. A missing reply leaves the caller’s historical outcome unknown. Never resend an ambiguous operation automatically or restore a live grant. |
| One cooperating writer | The synthetic parent waits for actual child exit before a successor starts. Polyp is the intended supervisor. Cross-process exclusion and supervisor-loss recovery remain untested. |
| Local worker loss | Use disposable Windows stores and synthetic input. Exclude power loss, competing writers, production migration, physical erasure, live permissions and deployment. |

## Why a catalog

A failure in north blocked a healthy south in the [accepted recovery experiment](recovery.md). A separate catalog could make directory eligibility decidable while one run remains unavailable. Preserving per-run storage also retains the current isolation of identifiers, indexes and deletion. A single database remains the alternative if the catalog introduces too many transitions or the availability benefit cannot be demonstrated.

The catalog owns full scope identities, immutable file bindings, lifecycle, the shared clock and cleanup obligations. One catalog transaction handles time and the complete due set before dispatch, including a well-formed request that receives a domain denial. Each run owns its full plan, outcomes, original parts, seals, closure, generation and publication. A new run stays unavailable until its initialized identity and plan agree with the catalog. Treat an untrusted catalog as a directory-wide failure. Never recreate missing evidence to satisfy a lookup.

Catalog and run commits are separate. A failed run transaction cannot undo committed expiry, and a committed publication cannot prove the caller received a reply. The [catalog schema](../experiments/e3.6a/catalog.mjs) requires `cleanup = 1` for every retired scope. The prototype records pending cleanup but cannot mark it complete while retaining the tombstone. Reclamation is deferred to E3.8. See the [storage comparison](storage.md).

## Parallel work and acceptance

OmO built the [E3.6a adapter](../experiments/e3.6a/main.mjs). Independent Codex froze [E3.6b](../verification/e3.6b/index.html) against the public test interface without seeing the implementation. Both worked from separate copies of commit `2a42052868d2ae3a39f20c356b8b4929623b82e9`. The coordinator assembled the two packages, checked the source bytes and ran the following checks on a fresh export. The independent reviewer subsequently reproduced these results and found a failure outside those scenarios.

| Check | Observation |
| --- | --- |
| [Seven shared schedules](../verification/catalog/shared/summary.json) | The reference completed 475 exchanges in 14 workers. These are the common cases within the prototype plan. |
| [28 prototype schedules](../verification/catalog/trial/summary.json) | All matched. The parent observed 66 starts and exits, 1,424 requests, 1,398 replies, 13 deliberate interruptions and 13 classified refusals. It captured 108 SQLite views. |
| [Local fault](../verification/catalog/trial/missing.jsonl) and [rollback](../verification/catalog/trial/rollback.jsonl) | The worker refused the damaged run or confirmed rollback. A fresh south grant allowed an exact read and citation verification. Old authority failed. |
| [Shared ambiguity](../verification/catalog/trial/global-ambiguous.jsonl) | The replacement fixture closed service but could fail before the row-count check. E3.6c separately confirmed refusal with two sealed headers in a real WAL catalog. Across the three global faults, six attempts ended with the expected catalog diagnostic and no reply. |
| [Creation](../verification/catalog/trial/initialized.jsonl) | An interrupted reservation or initialized run stayed unavailable while south remained useful. After activation, a new grant could open the run even though the caller missed the original reply. |
| [Before expiry commit](../verification/catalog/trial/denied-catalog-before.jsonl) and [after](../verification/catalog/trial/denied-catalog-after.jsonl) | With a greeting, a denied rebuild and a valid rebuild, the held views showed either tick 1 with both scopes live or tick 10 with both retired. C remained usable. The catalog commit alone never advanced C’s generation. |
| [Publication](../verification/catalog/trial/rebuild-after.jsonl) and [ticket use](../verification/catalog/trial/ticket-after.jsonl) | Reopening showed the committed generation. A missing reply stayed historically unknown. Old previews failed after reattachment. No operation was replayed automatically. |

The independent checker’s calibration accepted 12 valid controls and rejected 55 invalid ones. Eight further checks rejected altered records or inventories. An early control run exposed a logging error and the initial reading copy needed a margin correction. The preparation packet preserves those attempts. The coordinator also reproduced OmO’s 13 interruption points, one rollback test and 17 fault tests. These overlap with the independent cases.

OmO’s builder CLI exited successfully. It reported that Windows lacked the Bun child reaper and a sandbox for memory reflection. Reflection ran unsandboxed under the automatic policy. Shutdown reached its time budget and Senpi closed one remaining timer. All 403 supplied files matched their original hashes in each workspace. These checks establish file integrity and observed test worker exits within the experiment. They provide no evidence of operating system isolation for the builder.

### Where the transactions meet

The [catalog](../experiments/e3.6a/catalog.mjs) verifies the directory identity, clock and inventory on open. It selects and retires the full due set in one transaction. It commits a new run as `creating` before initialization. Only a later activation makes the run available. The directory identity file stays beside the catalog directory. Preserve it with the database.

The [run adapter](../experiments/e3.6a/run.mjs) verifies the bundle hash and modifies a copy in memory. The [upstream open routine](../typescript/upstream/src/core/store/db.ts) can create the database and initialize its schema before the adapter starts the outer run transaction on that same connection. File existence is not activation. The transaction covers native run state, binding and the ordered plan. Later transactions keep null exits and their reasons together. Reopening validates the existing binding, plan and capture data before writable use. E3.6c verified this modification only at the reviewed build. E3.7b proposes explicit engine ownership instead.

The external parent observes process exit before starting a new worker. A held test marker identifies the worker, request, operation and boundary. The test parent checks committed rows during the pause and after exit. A missed pause, unexpected diagnostic, timeout or unrelated crash fails the test.

## Coordinator measurements

The unchanged control rebuilt from its offline lockfile. Its engine SHA-256 matched the accepted build. The [32 frozen scenarios](../verification/catalog/control/v1.json), [17 supplemental v1 scenarios](../verification/catalog/control/supplement.json) and [14 strict review scenarios](../verification/catalog/control/review.json) passed all 1,304 requests on both layouts. All 63 scenario records matched. The two suites reporting wire hashes matched on every one of their 46 cases. The [prototype reports](../verification/catalog/catalog/) retain the same case order.

[Explore the cost comparison](catalog-results.html) · [Raw trials](../verification/catalog/cost/samples.jsonl) · [Medians](../verification/catalog/cost/summary.json)

| Scopes | Greeting bytes via Node, reference → catalog | Closed directory metadata, reference → catalog | Launch through exact read, reference → catalog |
| --- | --- | --- | --- |
| 1 | 470 → 0 | 463 → 28,708 B | 161.2 → 174.3 ms |
| 8 | 2,808 → 0 | 2,801 → 28,708 B | 153.5 → 184.9 ms |
| 32 | 10,824 → 0 | 10,817 → 40,996 B | 168.2 → 174.6 ms |

At 32 scopes, closed storage increased from 5,122,625 to 5,546,020 bytes (+8.27%). Of the extra 423,395 bytes, 393,216 came from run files (32 × 12,288 bytes for this fixture) and 30,179 from directory metadata including the identity file. After expiry, both layouts denied every attachment. Run file lengths stayed unchanged even though the reference removed rows and the prototype retained them with 32 pending cleanup obligations. Length alone cannot establish what remains recoverable.

Five paired trials per size yielded 15 layout comparisons (30 layout records) and 385 matched request positions. These cover 770 ordinary and 770 metered exchanges, with 440 additional expiry exchanges. In the saved trials median greetings and rebuilds took less time with the prototype at all three sizes. Launch through the first exact read took longer. In the independent replay the rebuild ordering reversed at eight scopes. Five samples per size on one Windows host cannot establish a general speed advantage.

The [paired measurement client](../experiments/e3.6-cost/run.mjs) uses separate private stores for ordinary and metered workers. It alternates launch order each round, compares every parsed reply and requires a matching exact read after fresh attachment. Each size uses a fixed two-pipe plan per scope and one 17-byte target stream. A same-tick greeting and an advancing greeting are measured separately. After the timed work, a fresh worker advances to tick 100, tries every expired scope and closes. The client measures retained file lengths and checks the catalog’s pending cleanup count.

The [observer](../experiments/e3.6-cost/meter.mjs) records successful synchronous Node file writes, requested flushes, renames, explicit SQLite transaction completions and statement reads. SQLite’s own writes and flushes occur below this interface. File lengths, including write-ahead logs, describe space at observation time. They cannot establish physical write traffic or crash durability. The startup measurement runs from launch through the first exact read and includes the attachment response and one file size sample.

The first control calibration stopped because the client expected a generation from a deliberately denied rebuild. The corrected check validates the denial separately. [Control calibration](../verification/catalog/control/calibration.json) reproduced 470, 2,808 and 10,824 bytes written through the file API for same-tick greetings at 1, 8 and 32 scopes. This calibration carries no prototype credit.

## Reproduce and review

Use a fresh, short-path Windows export of `4b76b61dafbc0bda2dfa64f9f74a6c2d18ddddeb`, not the working tree. Run the blocks in order from the export root in one PowerShell session. Use Node 24.19.0, `python` pointing to Python 3.12 and the pinned npm inputs available offline. Use new output directories and stop on any failed command. The [verified inventories](../verification/catalog/inventories.json) record the independent kit, preparation evidence and builder hashes. The [builder inventory](../verification/catalog/sources.sha256) covers the seven prototype modules and 15 supporting inputs.

All nine new JavaScript modules passed Node syntax checks. An auxiliary Bun diagnostic timed out. Its TypeScript checks exclude these JavaScript modules. Lint and type checking remain unverified. The fixture assumes cooperating processes and cannot detect rollback of the whole directory to an earlier consistent state. The observed checks cover selected stored fields and queries. They do not validate every index entry.

**Saved records only.** No build or worker is needed. The [comparison script](../experiments/e3.6-cost/compare.py) reports rather than enforces case and wire equality. Check `identicalScenarioRecords` for all three suites and confirm 32/32 frozen and 14/14 strict wire digests match. The supplement supplies none.

```powershell
$kit = 'verification/e3.6b'
$pin = '41ae1aab06844706b499e7f205f411a403e78d338bb971b44b6d6de13ca30269'
Get-Content verification/catalog/sources.sha256 | ForEach-Object {
    $expected, $path = $_ -split '  ', 2
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $expected) { throw $path }
}
python -B "$kit/verify.py" $pin --results verification/catalog/trial
python -B "$kit/verify.py" $pin --results verification/catalog/shared
python -B experiments/e3.6-cost/compare.py verification/catalog
```

**Live synthetic replay.** The first three public-suite commands exercise the reference. `suites.mjs` runs those suites against the prototype. The Python kit’s `--control` run covers only the seven shared recovery schedules.

```powershell
Push-Location typescript
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
node build.mjs
Pop-Location
node conformance/run.mjs --node adapters/typescript/main.ts
node proposals/e3.1/run.mjs v1 --node adapters/typescript/main.ts
node verification/e3.3/run.mjs --node adapters/typescript/main.ts
node experiments/e3.6a/suites.mjs
node --no-warnings experiments/e3.6a/cuts.mjs
node --no-warnings experiments/e3.6a/faults.mjs
$root = (Get-Location).Path
python -B "$kit/selftest.py" "$env:TEMP/e36-cal"
python -B "$kit/run.py" $root "$env:TEMP/e36-old" --control
python -B "$kit/verify.py" $pin --results "$env:TEMP/e36-old"
python -B "$kit/run.py" $root "$env:TEMP/e36-new"
python -B "$kit/verify.py" $pin --results "$env:TEMP/e36-new"
node --no-warnings experiments/e3.6-cost/run.mjs "$env:TEMP/e36-cost"
```

**Separate reviewer probes.** Neither block exercises I-01. For the exact setup, use the [E3.6c record](e36c-review.md) to identify the independent report ZIP. Follow `report/REPRODUCE.md` with the original input archive and compare `report/evidence/tick-command.json` with `report/evidence/tick.json`. A successful collection command can record a failed worker.

The kit observes selected rows. The reviewer separately checked stored plans, cancellation reasons and changed ASCII index rows. The kit’s `K7界` case uses the Unicode fallback, so that hit alone cannot prove native index replacement. Ticket hooks bracket wire ticket deletion after result preparation, not delivery. Offline audit alone cannot establish all stored semantics.

**Rollback.** Set the disposable experiment aside. Keep unresolved stores and original evidence. No live import, deletion of pending markers, automatic replay, Rust port or memory integration is authorized.
