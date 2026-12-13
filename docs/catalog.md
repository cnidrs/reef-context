# E3.5b decision and E3.6 catalog results

[Dark reading copy](index.html#catalog)

**Accepted by the owner on 13 December 2026 for the E3.6 experiment.** Test a transactional SQLite catalog alongside separate run databases. Keep the accepted TypeScript v1 adapter as the unchanged control. This decision authorizes a disposable prototype and independent test preparation. A production layout remains undecided.

**Coordinator result · ready for E3.6c review.** A fresh worker could still read and verify south’s evidence when north was missing, corrupt or bound to the wrong file. When the shared catalog was missing, corrupt or ambiguous, even a greeting failed. The catalog also adds storage and a second commit boundary. [Compare the measurements](catalog-results.html) or [inspect the independent test design](../verification/e3.6b/index.html).

## Five decisions

| Decision | Required behaviour |
| --- | --- |
| Healthy runs may continue | After a proven local fault, a fresh grant must permit attachment, exact reads and citation verification in an unaffected run. Withhold access whenever shared eligibility is uncertain. |
| Logical retirement comes first | Commit permanent denial for every due full scope together with the directory clock. Invalidate handles and preview tickets. Track outstanding cleanup separately. A retained file grants no access. |
| Defer universal history | Recover current state only. A missing reply leaves the caller’s historical outcome unknown. Never resend an ambiguous operation automatically or restore a live grant. |
| Polyp owns writer supervision | One cooperating writer per directory. The synthetic parent serializes launch and waits for actual child exit before a successor starts. Cross-process exclusion and supervisor-loss recovery in Polyp require later work. |
| Local worker loss | Use disposable Windows stores and synthetic input. Exclude power loss, competing writers, production migration, physical erasure, live permissions and deployment. |

## Why a catalog

A failure in north blocked a healthy south in the [accepted recovery experiment](recovery.md). A separate catalog could make directory eligibility decidable while one run remains unavailable. Preserving per-run storage also retains the current isolation of identifiers, indexes and deletion. A single database remains the alternative if the catalog introduces too many transitions or the availability benefit cannot be demonstrated.

The catalog owns full scope identities, immutable file bindings, lifecycle, the shared clock and cleanup obligations. One catalog transaction handles time and the complete due set before dispatch, including a well-formed request that receives a domain denial. Each run owns its full plan, outcomes, original parts, seals, closure, generation and publication. A new run stays unavailable until its initialized identity and plan agree with the catalog. Treat an untrusted catalog as a directory-wide failure. Never recreate missing evidence to satisfy a lookup.

Catalog and run commits are separate. Test the gaps. The [storage comparison](storage.md) explains the transaction constraints. An operation result and delivery of a reply are distinct observations.

## Parallel work and acceptance

OmO built the [E3.6a adapter](../experiments/e3.6a/main.mjs). Independent Codex froze [E3.6b](../verification/e3.6b/index.html) against the public test interface without seeing the implementation. Both worked from separate copies of commit `2a42052868d2ae3a39f20c356b8b4929623b82e9`. The coordinator assembled the two packages, checked the source bytes and ran the following checks on a fresh export. E3.6c remains a separate independent review.

| Check | Observation |
| --- | --- |
| [Seven shared schedules](../verification/catalog/shared/summary.json) | The reference completed 475 exchanges in 14 workers. These are the common cases within the prototype plan. |
| [28 prototype schedules](../verification/catalog/trial/summary.json) | All matched. The parent observed 66 starts and exits, 1,424 requests, 1,398 replies, 13 deliberate interruptions and 13 classified refusals. It captured 108 SQLite views. |
| [Local fault](../verification/catalog/trial/missing.jsonl) and [rollback](../verification/catalog/trial/rollback.jsonl) | The worker refused the damaged run or confirmed rollback. A fresh south grant allowed an exact read and citation verification. Old authority failed. |
| [Shared ambiguity](../verification/catalog/trial/global-ambiguous.jsonl) | A second directory row closed service. Across the three global faults, six attempts ended with the expected catalog diagnostic and no reply. |
| [Creation](../verification/catalog/trial/initialized.jsonl) | An interrupted reservation or initialized run stayed unavailable while south remained useful. After activation, a new grant could open the run even though the caller missed the original reply. |
| [Before expiry commit](../verification/catalog/trial/denied-catalog-before.jsonl) and [after](../verification/catalog/trial/denied-catalog-after.jsonl) | With a greeting, a denied rebuild and a valid rebuild, the held views showed either tick 1 with both scopes live or tick 10 with both retired. C remained usable. The catalog commit alone never advanced C’s generation. |
| [Publication](../verification/catalog/trial/rebuild-after.jsonl) and [ticket use](../verification/catalog/trial/ticket-after.jsonl) | Reopening showed the committed generation. A missing reply stayed historically unknown. Old previews failed after reattachment. No operation was replayed automatically. |

The independent checker’s calibration accepted 12 valid controls and rejected 55 invalid ones. Eight further checks rejected altered records or inventories. An early control run exposed a logging error and the initial reading copy needed a margin correction. The preparation packet preserves those attempts. The coordinator also reproduced OmO’s 13 interruption points, one rollback test and 17 fault tests. These overlap with the independent cases.

OmO’s builder CLI exited successfully. It reported that Windows lacked the Bun child reaper and a sandbox for memory reflection. Reflection ran unsandboxed under the automatic policy. Shutdown reached its time budget and Senpi closed one remaining timer. All 403 supplied files matched their original hashes in each workspace. These checks establish file integrity and observed test worker exits within the experiment. They provide no evidence of operating system isolation for the builder.

### Where the transactions meet

The [catalog](../experiments/e3.6a/catalog.mjs) verifies the directory identity, clock and inventory on open. It selects and retires the full due set in one transaction. It commits a new run as `creating` before initialization. Only a later activation makes the run available. The directory identity file stays beside the catalog directory. Preserve it with the database.

The [run adapter](../experiments/e3.6a/run.mjs) checks the pinned bundle hash, then modifies the loaded code in memory to obtain the same SQLite connection before initialization. It records the full plan and distinguishes cancellation from an unknown exit. It verifies existing bindings, plan and capture data before writable open. The original engine file stays unchanged. The in-memory modification depends on this particular build and needs independent review before reuse.

The external parent observes process exit before starting a new worker. A held test marker identifies the worker, request, operation and boundary. The test parent checks committed rows during the pause and after exit. A missed pause, unexpected diagnostic, timeout or unrelated crash fails the test.

## Coordinator measurements

The unchanged control rebuilt from its offline lockfile. Its engine SHA-256 matched the accepted build. The [32 frozen scenarios](../verification/catalog/control/v1.json), [17 supplemental v1 scenarios](../verification/catalog/control/supplement.json) and [14 strict review scenarios](../verification/catalog/control/review.json) passed all 1,304 requests on both layouts. All 63 scenario records matched. The two suites reporting wire hashes matched on every one of their 46 cases. The [prototype reports](../verification/catalog/catalog/) retain the same case order.

[Explore the cost comparison](catalog-results.html) · [Raw trials](../verification/catalog/cost/samples.jsonl) · [Medians](../verification/catalog/cost/summary.json)

| Scopes | Greeting bytes via Node, reference → catalog | Closed directory metadata, reference → catalog | Launch through exact read, reference → catalog |
| --- | --- | --- | --- |
| 1 | 470 → 0 | 463 → 28,708 B | 161.2 → 174.3 ms |
| 8 | 2,808 → 0 | 2,801 → 28,708 B | 153.5 → 184.9 ms |
| 32 | 10,824 → 0 | 10,817 → 40,996 B | 168.2 → 174.6 ms |

The same-tick greeting replaced two requested flushes and one rename with a catalog transaction. The catalog used an additional 12,288 bytes per run in these closed databases. At 32 scopes the directory metadata and run databases together measured 5,122,625 bytes for the reference and 5,546,020 bytes for the catalog. After expiry, both refused every attachment. All 32 catalog cleanup obligations remained pending. Run database lengths stayed unchanged. This demonstrates the cost of deferred cleanup for this input.

Five paired trials per size covered 385 matched request positions, 1,540 ordinary and instrumented exchanges and 440 additional expiry exchanges. The median greeting and rebuild took less time with the prototype at all three sizes. Launch through the first exact read took longer. Five samples on one Windows host cannot establish a general speed advantage.

The [paired measurement client](../experiments/e3.6-cost/run.mjs) uses separate private stores for ordinary and metered workers. It alternates launch order each round, compares every parsed reply and requires a matching exact read after fresh attachment. Each size uses a fixed two-pipe plan per scope and one 17-byte target stream. A same-tick greeting and an advancing greeting are measured separately. After the timed work, a fresh worker advances to tick 100, tries every expired scope and closes. The client measures retained file lengths and checks the catalog’s pending cleanup count.

The [observer](../experiments/e3.6-cost/meter.mjs) records successful synchronous Node file writes, requested flushes, renames, explicit SQLite transaction completions and statement reads. SQLite’s own writes and flushes occur below this interface. File lengths, including write-ahead logs, describe space at observation time. They cannot establish physical write traffic or crash durability. The startup measurement runs from launch through the first exact read and includes the attachment response and one file size sample.

The first control calibration stopped because the client expected a generation from a deliberately denied rebuild. The corrected check validates the denial separately. [Control calibration](../verification/catalog/control/calibration.json) reproduced 470, 2,808 and 10,824 bytes written through the file API for same-tick greetings at 1, 8 and 32 scopes. This calibration carries no prototype credit.

## Reproduce and review

Use a fresh, short-path Windows export with Node 24.19.0, Python 3.12 and the pinned npm inputs available offline. Use fresh output directories. The saved-record checks work without the build. The [verified inventories](../verification/catalog/inventories.json) record the independent kit, preparation evidence and builder hashes. The [builder inventory](../verification/catalog/sources.sha256) covers the seven prototype modules and 15 supporting inputs.

All nine new JavaScript modules passed Node syntax checks. An auxiliary Bun diagnostic timed out. Its TypeScript checks exclude these JavaScript modules. Lint and type checking remain unverified. The fixture assumes cooperating processes and cannot detect rollback of the whole directory to an earlier consistent state. The observed checks cover selected stored fields and queries. They do not validate every index entry.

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

For a live replay of the synthetic fixture, start in the same clean export.

```powershell
Push-Location typescript
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
node build.mjs
Pop-Location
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

**E3.6c handoff.** Verify the source and independent kit inventories before rebuilding. Corroborate the exact location of each pause, the actual mutation and rollback, the complete persisted plan before activation and the in-memory ticket consumption. Challenge directory-wide refusal, isolation of local damage and eligibility after retirement. Independently recompute the cost comparison. Decide on the experiment and any subsequent design work separately.

**Rollback.** Set the disposable experiment aside. Keep unresolved stores and original evidence. No live import, deletion of pending markers, automatic replay, Rust port or memory integration is authorized.
