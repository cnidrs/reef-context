# Recovery after an interrupted exchange

[Dark reading copy](index.html#recovery)

**E3.4b is in progress.** Can an operator distinguish a committed native change, an updated adapter snapshot and a reply seen by the caller? All three can happen at different points. Treat an incomplete exchange as unresolved.

## Work split

| Evidence | Owner | Method |
| --- | --- | --- |
| Acknowledged state | Coordinator | Compare the stored facts after 761 frozen and 285 supplemental v1 requests. |
| Interrupted state | OmO | Pause the adapter at named boundaries. Observe the process, the SQLite commits, the files and two fresh starts. |
| Independent checks | Codex reviewer | Develop the checker and negative controls on a separate export before seeing the experiment. |
| Cost | Coordinator | Measure bytes, flushes, renames, native reads and latency at increasing scope counts. |

All copies start from `8224a24`, with the same executable sources as the accepted `6f8fbb6`. The [experiment brief](decision.md) defines the stop conditions. Use disposable synthetic stores only. Preserve ambiguous markers and withhold automatic recovery, migration and deployment pending a separate decision.

## Acknowledged exchanges

The coordinator replayed the two public v1 suites with a separate state model. After each complete reply and before the next request, the observer checked the reply, the adapter snapshot and its checksum, the absence of an unfinished marker and every present run database. Each database check used a fresh read-only SQLite connection with a read transaction. The supplemental cases also matched their golden input hashes.

| Suite | Requests checked | Expected rejections | Cold restarts | Forced stops included | Run databases read |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frozen v1 · 32 cases | 761 | 85 | 16 | 5 | 773 |
| E3.1 v1 · 17 cases | 285 | 7 | 10 | 3 | 264 |

All 1,046 observations matched. Some exchanges have no run yet. Others have multiple runs. The model checked required and optional slots, closure, outcomes, expiry, retirement, original part positions, lengths and digests, seals, readiness, skipped counts and generation. The global clock matched the envelope rules. Native clocks were monotonic and bounded by that clock. An idle run can lag it.

Seven mutations of captured observations failed at the expected comparison. They changed global time, part count, part digest, pipe order, generation, cancellation or scope. The observer checks selected facts. It does not rebuild the search index or prove that a particular caller received a reply.

The [state summary](../verification/recovery/state.json) gives the first detection site and per-case counts. The [request records](../verification/recovery/barriers.jsonl) contain a hash of each parsed reply and observed state. The six earlier [publication cuts](publication.md) also reproduced their saved observations.

## Cost of a shared snapshot

Even a greeting at the same tick rewrote the whole adapter snapshot. Each additional idle scope in this workload added **334 bytes**. A greeting made zero measured SQLite query calls at every size. The rewrite grew with the number of scopes.

| Live scopes | Snapshot | Total metadata written per greeting | Flush requests | Renames | Median greeting | Median cold attach |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 463 B | 470 B | 2 | 1 | 3.28 ms | 240.35 ms |
| 8 | 2,801 B | 2,808 B | 2 | 1 | 2.62 ms | 223.18 ms |
| 32 | 10,817 B | 10,824 B | 2 | 1 | 3.43 ms | 184.40 ms |

Five paired trials per size alternated plain and metered workers on fresh Windows stores. All 355 paired exchanges had equal replies and snapshot bytes. Each pair ended with equal selected native facts. One target stored a 17-byte sealed stream. Other scopes had the same two-pipe plan and no data. The seven extra bytes are the pending marker. A rejected rebuild, a read and a search wrote the same metadata volume as a greeting after publication.

Times are medians from the plain workers, including local IPC. Cold attach starts before launching a new process against an existing directory. OS caches were warm and machine load varied. These samples establish a byte cost. They do not establish a latency trend or measure physical disk writes. The meter counts successful JavaScript flush requests, renames and SQLite statement calls through `get`, `all` and `iterate`. See [all calls and medians by operation](../verification/recovery/cost.json). E2.4 measured a separate citation layout.

An initial setup trial used `READY` as a code query and failed the one-hit assertion because v1 codes require a digit. The recorded pairs use `READY7`. No engine or contract change was needed.
