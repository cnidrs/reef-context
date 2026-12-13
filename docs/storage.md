# What has to commit together?

[Dark reading copy](index.html#storage)

**[Independent Codex accepted E3.4b](e34c-review.html) within its tested scope.** [OmO compared three alternatives](e35a-comparison.html) against the [recorded interruptions](recovery.md). The evidence is ready for an architecture decision. Only the current implementation has been measured. Keep that reference unchanged until the owner chooses the required guarantees.

## What was independently verified

| Check | Outcome | Limit |
| --- | --- | --- |
| Rebuild and replay | All 14 formal replay steps passed. All 20 interruption records were identical to the original. | The forced stops involved a serialized synthetic worker on Windows. |
| Separate controller | A Python parent and WAL reader reached all 20 stops in fresh workers and verified the held, terminated and twice-reopened state. Eight additional altered traces were rejected. | The pause hook and synthetic requests were shared. Startup with no request cannot establish successful attachment. |
| Acknowledged state | The Python client matched all 1,046 reply and state hashes across 49 scenarios, including 92 expected rejections. | Selected native facts were checked. The ledger excludes the full search index and the separately bounded native clock. |
| Cost | All non-timing fields matched for 355 paired exchanges. Each extra idle scope added 334 bytes to the measured snapshot. | Five pairs per size do not establish a latency trend. JavaScript call counts cannot establish physical disk traffic. |

The reviewer found one wording issue. The [14 negative checks](../verification/recovery/negative.json) include incorrect interpretations of unchanged evidence. The [recovery report](recovery.md) now says so. No implementation change was required.

## The choice turns on retirement

Imagine two runs expire while a third is still healthy. A transactional catalog could record the new clock and both retirements in one commit. Access to both runs would end immediately. Removing their stored bytes might take longer. **May the healthy run continue during that interval?**

The current contract tests permanent denial of access. It leaves physical cleanup outside the test. If denial is sufficient, a catalog deserves a trial because it can retain existing per-run databases. If every relevant deletion must finish first, a single database can put retirement and all affected rows in the same transaction. Neither approach establishes physical erasure of storage media.

| Layout | What commits together | What could still stop a healthy run |
| --- | --- | --- |
| Current control | One run changes locally. A separate snapshot then records directory state. | A single unfinished exchange can block the directory. |
| One database | Clock, due retirements, run changes and metadata can commit together. | An unavailable database affects everyone. A long rebuild holds the shared writer. |
| Per-run files with a catalog | The catalog commits time and eligibility. Each run separately commits the complete local effect. | An untrusted catalog or unknown expiry set blocks service. A failed run can be isolated only after those shared facts are established. |
| Per-run files with explicit recovery records | Each participant commits evidence of its own effect. A coordinator records which obligations remain. | Missing participant evidence can leave a global operation unresolved. More records need retention and reconciliation. |

These choices can overlap. A catalog still needs explicit state for incomplete creation and cleanup. Persisting a historical answer to every operation is a separate requirement. A lost reply after a rebuild is the first example to test if callers need that capability. A receipt must bind the operation and its inputs to the local commit. It cannot establish delivery to the caller.

## Decisions to keep separate

| Question | Evidence needed |
| --- | --- |
| Can we rely on the experiment? | Independently reproduce the baseline, validate the stop points and challenge the observer against deliberately wrong histories. |
| Should a healthy run remain available after another run fails? | Show how to exclude an uncertain run while enforcing every expiration due at the directory clock. |
| Must a caller learn the historical outcome of a lost request? | State which operations need a durable identity and how their result is committed with their effect. |
| Which storage design deserves a prototype? | Compare correctness first, then writer contention, bytes written, restart cost, implementation effort and reversibility. |

## Shared comparison cases

Use the current directory and snapshot as the control. Compare one SQLite database, per-run databases with a transactional catalog, and per-run databases with explicit recovery records. Hold the public v1 contract, input order and clock fixed. Keep measurements of the current implementation separate from predictions about new designs.

1. Stop while A and B are expiring at tick 10. Can C serve a query before every due run is accounted for?
2. Force a write failure in north. What positive evidence permits south to open?
3. Stop after publishing a generation but before replying. Can a caller distinguish that operation from a later rebuild?
4. Interrupt preview release on either side of ticket consumption. Which evidence survives and which authority must be renewed?

## What the source rules out

**Sharing an existing run database by changing its path.** [Run](../typescript/engine.ts) rebuilds or retires a run by clearing whole tables. Its identifier query applies a limit within a database that currently represents one run. [Capture keys](../typescript/captures.ts) repeat across runs. A shared file would need run-specific keys, deletion, index replacement and filtering before any result limit. Test identical pipe names and identifiers in two runs and confirm that rebuilding or expiring either leaves the other unchanged.

**Counting a local write as a cross-file commit.** The [pinned schema](../typescript/upstream/src/core/store/schema.ts) enables write-ahead logging (WAL). SQLite documents [one writer per WAL database](https://www.sqlite.org/wal.html#concurrency) and [separate atomicity for attached WAL files](https://www.sqlite.org/lang_attach.html). A catalog and a run file need an explicit rule for the interval between their commits. A shared file avoids that particular interval but introduces shared writer contention.

**Reusing an old commit probe without checking its position.** Captures use a savepoint. Its [release commits only when it closes the outermost transaction](https://www.sqlite.org/lang_savepoint.html). If a future prototype wraps the exchange in a larger transaction, pause at both the inner release and the outer commit. Verify visibility using another connection.

**Rolling back all time on rejection.** Under the [v1 contract](../conformance/contract.html), a well-shaped request can expire other runs even when its own handle is denied. Preserve the time transition in that case. A backward tick or malformed envelope does not advance the clock. The contract tests logical retirement. Physical deletion and proof of receipt are separate questions.

## Recommended decision for E3.5b

Keep the current implementation as the serialized v1 reference. For a **disposable availability experiment**, I recommend the following assumptions for owner review. They describe a proposed test and do not change the current contract.

| Choice | Proposed limit | Reason to revisit it |
| --- | --- | --- |
| Availability | Permit an unaffected run only after establishing that the fault is local and the shared directory state is sound. | If every run may wait for operator reconciliation, the existing control may suffice. |
| Retirement | Commit permanent denial for the full scope before serving other runs. Track cleanup separately. Close or invalidate outstanding handles and previews, including in any already open worker. | If cleanup must finish first, compare a single database before adding a catalog. |
| History | Test current-state recovery first. Leave a lost reply unresolved. Preserve fresh grants and single-use tickets. | If a caller must identify a particular rebuild or retry safely, define stable operation identity, binding and retention first. |
| Ownership | Keep one cooperating writer per directory under an external supervisor. Verify exclusive ownership before reopening. | A second writer or failed supervisor needs separate lifecycle tests. The in-process active set cannot prove exclusion across processes. |
| Failure model | Interrupt a local worker on a synthetic Windows store. | Power loss, deployment and physical erasure require different evidence. |

### Smallest comparison that would change the decision

Pair the unchanged reference with one catalog prototype. Use the same inputs, scope count and explicit clock. Keep a single database as the alternative if the team needs synchronous cleanup. Require the following before treating the catalog as an improvement.

1. **Prove useful availability.** Roll back north and separately make its run file unreadable. Attach to south with fresh authority, read exact known bytes and verify a citation. A successful process start alone earns no credit.
2. **Refuse unsafe access.** Interrupt before and after advancing the catalog clock and retiring A and B. Exercise a greeting, a denied rebuild and a valid rebuild. Include an unreadable catalog, a missing run binding and an incomplete creation. No scope may reopen on an unproven identity or an incomplete global decision.
3. **Keep evidence distinct from delivery.** Preserve command plans, pipe order, cancellations, part boundaries and seals. Refuse a stale preview after restart. An ambiguous rebuild must never trigger an automatic second publication.
4. **Measure the same work.** At 1, 8 and 32 scopes compare metadata bytes, commit and flush counts, WAL size and latency through a successful attach and read. Retain all timings and compare the same v1 cases and negative controls. Include the cost of incomplete cleanup.

Stop if a required boundary cannot be witnessed, another scope changes unexpectedly, or availability depends on deleting an unresolved marker. Keep experimental data separate. No import of live stores or production migration is proposed.

## Provenance and limits

The review covers the 399 files supplied at `e26034d522b8574338f49c8f6ad734d01dbc1c2a`. The reviewer verified all 531 sealed packet entries. The coordinator separately confirmed Git ancestry and regenerated the source ZIP with the same SHA-256 as the pinned archive. All 399 files in OmO’s read-only export matched after the comparison.

- The E3.4c review manifest covers 22 files. Its SHA-256 is `8826e9f34d709c793abf3846b615ccafe8db5cc2595c65a2cd5403ad45ea6137`.
- The original OmO response has SHA-256 `9f349455ff4f6617103a4f1c15c2ff4aff47aa600c2007c21175f437efe81adb`. The [reading copy](e35a-comparison.html) includes linked references with three end-of-file ranges shortened.

OmO exited successfully. Its Windows CLI reported that memory reflection ran without sandbox support under the automatic policy, the shutdown wait reached its time limit, Senpi closed one timer and the Bun child reaper was unavailable. The file comparison checks the final export contents. It makes no claim of process isolation.

No new storage schema, automatic repair or writer recovery is enabled. Preserve the current reference and all unresolved stores.
