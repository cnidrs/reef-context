# What has to commit together?

[Dark reading copy](index.html#storage)

**E3.5a is complete. E3.4c is in review.** [OmO compared three alternatives](e35a-comparison.html) against the [recorded interruptions](recovery.md). Independent Codex is testing the evidence separately. Both received the same 399 source and evidence files from `e26034d522b8574338f49c8f6ad734d01dbc1c2a`. The reviewer also has the sealed packet with both repeat runs.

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

No new storage schema, automatic repair or writer recovery is enabled. Preserve the current reference and all unresolved stores.
