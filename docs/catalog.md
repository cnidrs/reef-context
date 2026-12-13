# E3.5b · Catalog availability decision

[Dark reading copy](index.html#catalog)

**Accepted by the owner on 13 December 2026 for the E3.6 experiment.** Test a transactional SQLite catalog alongside separate run databases. Keep the accepted TypeScript v1 adapter as the unchanged control. This decision authorizes a disposable prototype and independent test preparation. A production layout remains undecided.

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

OmO builds the isolated E3.6a adapter. Independent Codex prepares and freezes E3.6b against the same public test interface without seeing the implementation. The coordinator checks the packages and runs the frozen checks on a fresh export. E3.6c is a separate independent review.

Compare local rollback and unreadable north, missing or damaged catalog, interrupted creation, mixed expiry at tick 10, publication and ticket consumption. Require fresh authority and a real south read. Check shared failure by observing the actual refusal reason. A timeout, missed boundary or unrelated startup error is inconclusive. Preserve the frozen conformance and recovery evidence. Measure comparable work at 1, 8 and 32 scopes separately from the correctness checks.

## Coordinator measurements

The unchanged control rebuilt from its offline lockfile. Its engine SHA-256 matched the accepted build. The [32 frozen scenarios](../verification/catalog/control/v1.json), [17 supplemental v1 scenarios](../verification/catalog/control/supplement.json) and [14 strict review scenarios](../verification/catalog/control/review.json) passed all 1,304 requests. The prototype must earn its own result against the same inputs.

The [paired measurement client](../experiments/e3.6-cost/run.mjs) uses separate private stores for ordinary and metered workers. It alternates launch order each round, compares every parsed reply and requires a matching exact read after fresh attachment. Each size uses a fixed two-pipe plan per scope and one 17-byte target stream. A same-tick greeting and an advancing greeting are measured separately. After the timed work, a fresh worker advances to tick 100, tries every expired scope and closes. The client measures retained file lengths and checks the catalog’s pending cleanup count.

The [observer](../experiments/e3.6-cost/meter.mjs) records successful synchronous Node file writes, requested flushes, renames, explicit SQLite transaction completions and statement reads. SQLite’s own writes and flushes occur below this interface. File lengths, including write-ahead logs, describe space at observation time. They cannot establish physical write traffic or crash durability. The startup measurement runs from launch through the first exact read and includes the attachment response and one file size sample.

The first control calibration stopped because the client expected a generation from a deliberately denied rebuild. The corrected check validates the denial separately. [Control calibration](../verification/catalog/control/calibration.json) reproduced 470, 2,808 and 10,824 bytes written through the file API for same-tick greetings at 1, 8 and 32 scopes. This calibration carries no prototype credit.

**Rollback.** Set the disposable experiment aside. Keep unresolved stores and original evidence. No live import, deletion of pending markers, automatic replay, Rust port or memory integration is authorized.
