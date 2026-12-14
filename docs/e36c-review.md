# E3.6c · Independent review record

[Dark reading copy](e36c-review.html) · [Catalog experiment](catalog.md) · [Roadmap](roadmap.md) · [E3.7b prerequisites](e37b-assignment.md)

**Decision A: REQUEST CHANGES**

**Decision B: READY WITH PREREQUISITES**

On 13 December 2026 the replacement independent reviewer found that a legal clock value can stop publication. E3.6a remains unaccepted. The catalog still allowed useful recovery in a healthy run after a local failure. That supports the owner’s E3.7a research direction. The [E3.7b assignment](e37b-assignment.md) remains **ON HOLD**.

The original attempt stopped without either decision. It issued no `INCONCLUSIVE` verdict. The completed review fills that gap only. All prior evidence, including failed attempts, remains in place. This is the coordinator’s record of the reviewer’s determinations. No new review, acceptance or implementation authorization is implied.

**Later disposition:** [E3.6e accepted E3.6d](e36e-review.md). The findings below describe E3.6a only.

## One blocker · I-01 and V-01

**I-01 · High.** The [v1 contract](../conformance/contract.html) allows nonnegative logical ticks through 9,007,199,254,740,991. The reviewer sealed the two ASCII bytes `K7` at tick 1 with lease and expiry at that maximum. Both workers published generation 1 at 8,640,000,000,000,000. At **8,640,000,000,000,001**, the next authorized rebuild owed one reply for generation 2. Neither worker was interrupted.

| Reviewer observation | Catalog prototype | Serialized reference |
| --- | --- | --- |
| Second rebuild | Exit 1, `E36_INTERNAL`, no reply | Exit 1, `RangeError: Invalid time value`, no reply |
| Fresh attach at the higher tick, no retry | Ready generation 1, exact `K7` hit at `[0,2)` | Exit 1, inconsistent state, evidence unavailable through the adapter |

The [engine](../typescript/engine.ts) passes the logical tick as the source creation timestamp. The [index writer](../typescript/upstream/src/core/store/fts.ts) converts it to an ISO date whose range is smaller. The catalog had already committed the higher clock. The run rolled back and retained its previous publication. Time cannot move backward, so subsequent nonempty text rebuilds still face the conversion. The failure is a lost required operation. The reviewer found no false success or loss of the prior catalog publication.

**V-01 · High, linked to I-01.** Both layouts share the engine. Their agreement and the existing suites miss the same legal input. The single blocking correction needs a total deterministic display timestamp mapping and an independent expected result that distinguishes the frozen failure from a corrected build. Preserve the serialized control and every original pin. See the [E3.6d correction and re-review criteria](e36d-assignment.md).

## Evidence the reviewer reproduced

| Check | Independent observations | Limit |
| --- | --- | --- |
| Public suites per layout | 32 frozen, 17 supplemental and 14 strict scenarios. All 1,304 requests reached, 35 restarts including 15 forced stops. All 46 available wire digests matched. | No supplemental wire digests. The high-tick probe was separate. |
| [Shared recovery](../verification/catalog/shared/summary.json) | 7/7 schedules, 14 starts and exits, 475 replies to 475 requests, 20 views. | These seven overlap the prototype schedules. |
| [Prototype recovery](../verification/catalog/trial/summary.json) | 28/28 schedules, 66 starts and exits, 1,424 requests, 1,398 replies, 108 selected views. The gap covers 13 held kills and 13 classified exits (6 run, 6 catalog, 1 rollback). | A view observes selected committed state. It cannot establish atomicity across files. |
| Controls | Builder’s 13 interruptions, one rollback and 17 fault controls reproduced. Calibration accepted 12, rejected 55 and caught eight additional rejection classes. | Builder checks overlap the schedules. Calibration includes simulated mutations and real process checks. A missed hook is a harness failure. |

After local damage a freshly authorized worker read south’s complete stream and released the exact citation bytes. Missing, corrupt or ambiguous shared state closed the directory. Successful startup alone would be insufficient. The reviewer checked 59 catalog entries and 54 available run files and saw pending generation 1 before publication and after rollback, then ready generation 2 with both `K7` and `READY7` after commit in a separate ASCII probe.

The catalog commits the clock and all retirements due before dispatch. A later run failure leaves that decision intact. Creation passes through reservation, local initialization and verified activation. A completed local publication may precede a missing reply. The ticket hooks bracket deletion from the wire map after result preparation. They cannot establish native delivery or receipt. The [hold conditions](e37b-assignment.md) spell out the ownership rules still to be confirmed.

## Cost and other findings

At 1, 8 and 32 scopes, combined closed logical lengths increased by 25.30%, 9.70% and 8.27%. At 32 scopes that is 5,122,625 → 5,546,020 bytes, including the catalog identity file. All 32 cleanup obligations remained after denial. Same-tick greetings avoided the measured synchronous JavaScript writes. File lengths and WAL snapshots cannot establish physical traffic or erasure.

The reviewer recomputed 78 summary rows per dataset. All 30 fresh layout records matched the saved ones apart from timing fields. Launch through first exact read includes attach and a size sample. At 32 scopes the difference of medians was +6.410 ms in the [saved measurements](catalog-results.html) and +31.069 ms in the fresh run. Rebuild timing reversed order at eight scopes. Five rounds per size on one Windows host with one 17-byte target cannot rank implementations.

| Nonblocking item | What to retain for qualification |
| --- | --- |
| V-02 · Medium | Selected views and sorted payloads miss some bindings and native rows. Check exact pipe identity, ordered plans, closure, reasons and changed ASCII index rows alongside the wire and Unicode probes. |
| V-03 · Medium | A recomputed transcript digest let an altered generation of 77 pass offline audit. Bind the report to an external digest and replay the live oracle. |
| V-04 · Low | A malformed replacement can fail early. Retain the real WAL fixture with two individually sealed headers and check the specific failure, exit and output. |
| V-05 · Low | Require case and available wire hash equality explicitly. Recompute closed and post-expiry totals and verify observed zero writes from raw records. |
| D-01 · Low | Count 30 layout records as 15 comparisons. The 385 matched positions cover 770 ordinary and 770 metered exchanges, plus 440 separate expiry exchanges. The saved storage totals stand. |

## Provenance and scope

| Identity | Value |
| --- | --- |
| Branch | `research/e36-catalog-pilot` |
| Reviewed revision | `4b76b61dafbc0bda2dfa64f9f74a6c2d18ddddeb` |
| Shared base | `2a42052868d2ae3a39f20c356b8b4929623b82e9` |
| Replacement report ZIP · SHA-256 verified by coordinator | `reef-context-E36c-review.zip` · `c6dea443247743c5a9e5badcb4121ad6662e52a2ab16abf855c7eb35e0ca6562` |
| Report manifest · SHA-256 computed by coordinator | `report/SHA256SUMS` · `4da048247a75233d4094970fc4841b6776d8fb621d9b832a1ae3470abaca8397` |
| Original input packet · SHA-256 reported by reviewer | `reef-context-E36-review.zip` · `89352418179b415e82e2b0eea6dd38dcd838e2fb1a3dc6bc778d19fb771e6a02` |
| [Frozen kit manifest](../verification/e3.6b/manifest.sha256) · SHA-256 reported by reviewer | `41ae1aab06844706b499e7f205f411a403e78d338bb971b44b6d6de13ca30269` |

**Coordinator verification.** The replacement ZIP matched the owner-supplied digest. All 24 listed members matched their SHA-256 values directly in the archive. The manifest itself accounts for the 25th member. The authoritative package remains separate. Under `report/`, see `REVIEW.md` for decisions, `OMO-HANDOFF.md` for closure criteria and `REPRODUCE.md` for methods. The key observations are in `evidence/tick.json`, with the original invocation in `evidence/tick-command.json`. Integrity checks did not execute the package.

**Reviewer verification.** The reviewer used the frozen packet, excluding working-tree documentation and later research from acceptance evidence. The reviewer reports 532 verified inventory entries, 533 matching extracted members, 473 exported candidate files and 403 base files matched to Git, unchanged TypeScript, adapter and conformance trees, matching engine and private module pins, and an offline Windows replay with Node 24.19.0 and Python 3.12.14. Successful parent commands include collection of failing workers. Hashes establish byte identity only. The experimental JavaScript had syntax checks without type or lint certification.

**Limits.** The [five adopted limits](catalog.md) cover one cooperating writer per synthetic Windows directory, observed local worker loss, logical denial before cleanup and recovery of current state. They leave real supervision and permissions, competing writers, power loss, migration, erasure, coherent historical rollback, exhaustive index and interruption checks, universal operation history and external delivery unproved. Production selection remains open.
