# What has to commit together?

[Dark reading copy](index.html#storage)

**E3.4c and E3.5a are running in parallel.** Independent Codex is reviewing the [interrupted exchanges](recovery.md). OmO is comparing storage options without changing code. Both received the same 399 source and evidence files from `e26034d522b8574338f49c8f6ad734d01dbc1c2a`. The reviewer also has the sealed packet with both repeat runs.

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

No new storage schema, automatic repair or writer recovery is enabled. Preserve the current reference and all unresolved stores.
