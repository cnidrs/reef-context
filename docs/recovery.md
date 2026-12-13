# Recovery after an interrupted exchange

[Dark reading copy](index.html#recovery)

**[E3.4c accepted this experiment](e34c-review.html) for serialized synthetic worker loss.** A run can reach generation 2 while the adapter still records generation 1. The directory can even reopen before a caller gets a reply. Preserve the original evidence and keep automatic recovery disabled.

The [interactive explorer](recovery.html) follows 20 forced stops. Start with the rebuild just before and just after commit. Then compare the flush and rename. Only the final step allowed the directory to open.

## What survived the stop

[Explore all 20 interruption points](recovery.html) · [Reported cases](../verification/recovery/cuts.jsonl) · [Independent checker output](../verification/recovery/check.json) · [Coordinator trace checks](../verification/recovery/audit.json)

OmO ran one worker per case in a fresh directory. An outside observer waited for the named boundary, examined the store, terminated the worker and compared the reopened SQLite view with the held view. Two fresh adapters then received EOF without a request. Nineteen cases refused both starts. Only the post-rename case opened twice. One interruption happened during initialization, before there was a request. None of the 19 in-flight operations returned a complete reply.

| Observed boundary | What was visible after exit | What remains unknown |
| --- | --- | --- |
| Directory creation | No snapshot or marker. Both starts failed on missing `wire.json`. | An absent marker alone says nothing about initialization. |
| Begin, first append, empty seal | Run state can predate its plan. A zero-byte stream can predate its first part or empty seal. | Intended contents and completion. |
| Outcome, second append | A native null exit preceded the cancellation flag. Two parts existed while the snapshot still counted one. | Why the command ended or whether the caller saw an acknowledgement. |
| Before and after the rebuild commit | SQLite changed from pending generation 1 to ready generation 2. Both had a pending marker and a generation 1 snapshot. | The adapter’s earlier generation cannot decide which native transition happened. |
| Flush and rename | A fully written `wire.next` still blocked startup. Renaming it to `wire.json` allowed startup before reply. | Whether the original caller learned the result. |
| Before and after ticket consumption | Identical persisted state despite opposite in-memory ticket observations. | Whether release reached a caller. A healthy restart separately required fresh authorization and a new preview. |
| Before and after retirement | A committed retirement removed commands and captured parts for that run. The uncommitted retirement left them in place. | Whether the directory snapshot caught up. |

**The directory is the current failure boundary.** A forced uniqueness error during a north rebuild rolled back the selected rows without changing south. Both [new attach attempts](../verification/recovery/controls/north-south.json) still failed because the shared marker remained pending.

A and B both expire at tick 10. The following rows show separate interruptions at that tick. The saved directory clock was still 1 in every row.

| Stop | A | B | C |
| --- | --- | --- | --- |
| After A retired | Retired | Still present | Ready at generation 1 |
| After B retired | Retired | Retired | Ready at generation 1 |
| Before C committed | Retired | Retired | Ready at generation 1 |
| After C committed | Retired | Retired | Ready at generation 2 |

Stopping after A produced identical stored observations for a greeting, a valid rebuild and a rebuild headed for a handle denial. The uninterrupted controls retired both expired scopes in all three cases. Only the valid rebuild advanced C. A reader of C alone cannot decide which work remains due.

## Which metadata can be derived

Five pairs had the same observed native rows and different adapter facts. They varied command names, declarations of absent pipes, unmaterialized pipe order, cancellation versus unknown execution, and global time. A sixth pair materialized both pipes. Their stream IDs then exposed the order. That distinction matters when considering a smaller snapshot.

Native rows can supply current generation, part boundaries, byte counts and seals after a known transition. Preserve the expected plan, scope mapping, cancellation distinction and directory clock as authoritative facts. The evidence does not establish a safe way to reconstruct a missing snapshot or remove an unresolved marker.

## [Implementation decision pending owner direction](storage.md)

Keep a single cooperating writer and preserve directory-wide refusal for v1. If independent review confirms these observations, decide whether unrelated runs must stay available after interruption. If so, require one authority for advancing the clock and tracking every expiration due before serving a run. A change confined to one run database cannot provide that evidence.

Decide separately whether callers need historical answers for a specific operation. In a healthy control two equivalent rebuilds with distinct request IDs advanced the generation twice. Reissuing an ambiguous request could change state again. Historical answers would require stable operation identity and a result persisted with its effect. Do not infer delivery from a clean startup.

This experiment covers forced worker loss on Windows with synthetic data. It leaves competing writers, power loss, production recovery, automatic repair, Rust parity, memory and live assignment outside its scope. Rollback consists of setting aside the experimental directories. Keep unresolved stores and original evidence intact.

## Evidence and handoff

OmO ran the experiment twice. The coordinator replayed the frozen source from a separate Git export. All three runs returned the same 20 records byte for byte. Of the 49 files in each run manifest, five were identical and the other 44 differed only in process IDs. The [builder handoff](../verification/recovery/handoff.json) describes the two OmO runs. The [comparison](../verification/recovery/replay.json) binds the builder and coordinator manifests. The shared SHA-256 of `cuts.jsonl` is `36681a74737c2bcbeeb403f0dafe0d4fd03e43835b25583ff0c262e931243f9e`.

Each run matched 12 pairs of uninterrupted workers with and without the observer. All [14 negative checks](../verification/recovery/negative.json) caught the intended errors. Some checks tested false interpretations of unchanged evidence. Separate controls rejected a missed stop and a stop in the wrong scope. The coordinator cross-checked 94 setup replies and 40 cold starts per matrix against the [raw observations](../verification/recovery/observations/) and [controls](../verification/recovery/controls/). Seven additional alterations tested worker identity, commit phase, the committing run, ticket state, snapshot digest, refusal cause and post-restart state.

The 40 cold starts tested startup only. No request was sent in those processes. The two successful opens establish neither attachment to a run nor permission to retry. A separate stop during an unknown outcome served as a comparison with cancellation. It is outside the 20 scored cases.

**Builder environment.** The OmO CLI exited successfully. It reported an unavailable Bun child reaper on Windows, an exhausted memory shutdown budget, one timer closed by Senpi and memory reflection running without its optional sandbox under the configured automatic policy. These warnings concern the builder session. The test workers had separate exit observations. This experiment makes no claim about harness isolation or general process-tree accounting.

The [independent review](e34c-review.html) used the [frozen kit](../verification/e3.4b/index.html) and a second process controller. It confirmed distinct histories can leave identical observations. This includes cancellation versus unknown, both sides of ticket consumption and the three paths that stop after A expires. The second controller reused the original pause hook and fixture inputs. The [storage guide](storage.md) explains the decision that remains.

| Evidence | Owner | Method |
| --- | --- | --- |
| Acknowledged state | Coordinator | Compare the stored facts after 761 frozen and 285 supplemental v1 requests. |
| Interrupted state | OmO | Pause the adapter at named boundaries. Observe the process, the SQLite commits, the files and two fresh starts. |
| Independent checks | Codex reviewer | Develop the checker and negative controls on a separate export before seeing the experiment. |
| Cost | Coordinator | Measure bytes, flushes, renames, native reads and latency at increasing scope counts. |

All copies start from `8224a24`, with the same executable sources as the accepted `6f8fbb6`. The [experiment brief](decision.md) defines the stop conditions. Use disposable synthetic stores only. Preserve ambiguous markers and withhold automatic recovery, migration and deployment pending a separate decision.

## Independent tests

The [test guide](../verification/e3.4b/index.html) and [manifest](../verification/e3.4b/manifest.sha256) were frozen before the reviewer saw any implementation results. The checker accepted 20 model cases and 20 valid variations. It caught 66 malformed or contradictory sets, 13 further faults requiring a second observation and all 20 missed barriers.

The reviewer’s first self-test accidentally changed both sides of one comparison. The [failed calibration](../verification/recovery/independent/evidence/development.json) records the error. Separating those objects allowed the unchanged comparison to catch the intended one-sided fault. A coordinator replay of the frozen kit matched all four saved reports, including [82 uninterrupted reference exchanges](../verification/recovery/independent/evidence/direct.json) and 18 cold starts. No modeled row or uninterrupted control counts as an interrupted trial.

The combined seal is kept with the evidence. Its original `kit/` path corresponds to `verification/e3.4b/` in this tree. The test compares reported observations. A formal verdict also requires the raw barrier, worker, SQLite and restart evidence.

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

The coordinator repeated the observer and cost checks on a clean export. All state and reply records matched byte for byte. The cost records matched after excluding elapsed times.

## Reproduce locally

Use a fresh, short-path export and leave the output directories absent. Verification used Windows x64, Node 24.19.0, SQLite 3.53.3, Python 3.12.14 and an existing npm cache. Run from the export root in PowerShell. Check each exit before continuing. The test stores stay in that disposable export.

```powershell
Push-Location typescript
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
node build.mjs
Pop-Location

python -B verification/e3.4b/verify.py c4856e94bf3248ce65fe032bd3ae458af261349c16a51faa49ee671d118cca12
python -B verification/e3.4b/baseline.py .
python -B verification/e3.4b/trial.py . trial34
node --no-warnings experiments/e3.4b-observer/observe.mjs state
node --no-warnings experiments/e3.4b-observer/cost.mjs cost
python -B verification/publication/cuts.py

node experiments/e3.4b/run.mjs cuts
python -B verification/e3.4b/check.py cuts
node --no-warnings experiments/e3.4b-observer/audit.mjs cuts
python -B experiments/e3.4b-observer/compare.py cuts
Get-FileHash cuts/cuts.jsonl
```

To inspect the checked-in records without running workers, pass `verification/recovery` to both `check.py` and `audit.mjs`. Regenerate the [interactive view](recovery.html) from those checked records with `node experiments/e3.4b-observer/report.mjs`. The [earlier decision brief](decision.md) stays byte-identical because the experiment verifies its digest.
