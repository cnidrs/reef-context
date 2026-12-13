# Publishing search results during capture

[Project guide](../README.md) · [Dark reading copy](index.html#publication) · [Previous E3 results](e3.md)

**Ready for independent E3.3 review.** OmO delivered the E3.2a candidate. A separate Codex session froze its challenges using only the original requirements and historical export. The orchestrator reproduced the candidate results below. The independent session has yet to evaluate the candidate.

## The decision under review

Can a reviewer trust the results for finished streams while another stream is still being captured? The E3.2a candidate must make a sealed source searchable, preserve the other stream’s original bytes, and state which sources are missing from the search. The E3.3 reviewer used a separate export of `d162ef4` to prepare the tests.

In the [two-stream replay](../verification/publication/observations/open_stream-adapter.json), stdout contained `freshwater` and stderr was still open. After writer loss, generation 1 returned `water` at bytes [5,10) in stdout, identified stderr as open and reported partial coverage. Direct reads verified both streams and digests. Sealing stderr and rebuilding produced generation 2 with complete coverage.

## What changed and what passed

The [engine](../typescript/engine.ts) reads the inventory and replaces the search data within one SQLite transaction. It counts open streams as skipped and indexes the eligible sealed bytes. The [adapter](../adapters/typescript/search.ts) reports the exact skipped sources in plan order. The [pinned build](../verification/publication/pin.json) has the same dependency lock as the baseline. The storage comparison stays separate.

| Evidence | Historical E3.2 | E3.2a replay |
| --- | --- | --- |
| [Frozen v1](../verification/publication/observations/v1-adapter.json) | 31/32 scenarios, 748 requests reached | 32/32, all 761 requests |
| [E3.1 supplemental v1](../verification/publication/observations/proposal-v1-adapter.json) | 15/17 scenarios, 275 requests reached | 17/17, all 285 requests |
| [E3.3 strict challenges](../verification/publication/observations/kit-result.json) | [7/14, 167 requests reached](../verification/publication/observations/kit-old.json) | 14/14, 258 replies matched, nine restarts including seven forced exits |
| [Independent calibration](../verification/publication/observations/kit-control.json) | Same frozen control | 25/25 deliberately altered replies identified |
| [SQLite observations](../verification/publication/observations/publication-cuts.json) | [Two sealed-only trials](../verification/publication/observations/calibration.json) | Six interruptions across sealed, mixed and repeated publication |

All 46 previously successful v1 scenario records matched their historical results. The three corrected cases reached 13, six and four additional requests respectively. The [replay summary](../verification/publication/observations/summary.json) records the optional `fold` and version 2 `dense-all` dispositions separately. The adapter supports neither capability.

The focused [engine tests](../verification/e32a/engine.test.mjs) and [wire tests](../verification/e32a/wire.test.mjs) passed all five cases. The engine tests include a SQLite failure after writing the replacement and before commit. Both ready and pending starting states survived rollback. The [backend probe](../verification/publication/observations/engine-probe.json) completed 39 exchanges. The independent Python client passed six scenarios, and a [read-only store check](../verification/publication/observations/stored-bytes.json) matched the original two parts, digest and citation.

## Two historical assertions changed

OmO preserved the original native tests and reported both conflicts. The orchestrator reproduced them before changing the research branch. Both old assertions required an exception for an open source. The original build passed those checks. On the corrected engine the original scenario suite stopped at C06, and five of six E2.3 tests passed. The [comparison](../verification/publication/observations/comparison.json) records both original expressions, source hashes, locations and reruns.

The revised [C06 check](../typescript/verify.mjs) requires a real, non-exhaustive publication with no hits, the original unsealed prefix and unchanged readiness after a rejected seal. The revised [planned-command test](../typescript/e23.test.mjs) requires a searchable sealed sibling, exclusion of open bytes, preservation of incomplete command state, rollback of conflicting capture and a pending index after real progress. No frozen v1 or E3.1 expectations changed.

The rerun passed 12 research scenarios, six corrective tests, 19 targeted checks and six density cases. The historical source and failed evidence remain available at the baseline revision and in the comparison record.

## Reading a result

Consider a log with completed stdout and an unfinished stderr. A command may already have exited. A successful search does not settle the command outcome. A successful exit does not guarantee that stderr has finished arriving.

| Event | What a v1 reader may conclude |
| --- | --- |
| Rebuild while stdout is sealed and stderr is open | The new generation is ready. It can cite stdout. A search is partial and must identify open stderr. |
| Rebuild with every source open | The generation advances. A valid search reports partial coverage even if it returns zero hits. |
| Retry an identical part or reject a conflicting write | The existing generation and readiness remain valid. |
| Accept a new part or a new seal | The index is pending. The generation number stays unchanged until the next successful rebuild. |
| Rebuild after the last seal | Eligible streams are searchable together. Earlier preview tickets cannot release bytes. A stable reference may be validated again. |

## Interruption experiment

[Compare the recorded states before and after commit](interruptions.html) for each of the three stream configurations.

The [outside observer](../verification/publication/cuts.py) starts a real adapter in a disposable directory. A [test-only Node preload](../verification/publication/pause.mjs) pauses the writer just before or just after the SQLite commit of generation 2. It records the proposed generation, transaction state and indexed codes. The production source has no pause switch.

An independent SQLite connection checks the visible generation, code references, original parts and seals before and after forced writer exit. The observer checks that no reply was returned, then starts two fresh adapter processes without instrumentation. It verifies the exact refusal reason and rechecks both stores. Only the designated barrier counts as an interruption. A startup error or a missed pause fails the test.

The original E3.2 build supports the sealed-only calibration. The outside reader saw generation 1 before commit and generation 2 after commit. In both cases the last acknowledged adapter metadata still showed generation 1 and the in-flight marker remained. Both fresh adapter processes refused service on each trial.

The E3.2a trials repeated the same observation with all sources sealed, one source open and a repeated publication of an already ready partial view. Each row is a separate pair of forced exits. The first two schedules had accepted new capture since generation 1.

| Schedule | Interrupted before SQLite commit | Interrupted after SQLite commit, before adapter acknowledgement |
| --- | --- | --- |
| Both streams sealed | Generation 1 pending | Generation 2 ready, both sources indexed |
| One stream open | Generation 1 pending | Generation 2 ready, one skipped |
| Repeat a partial publication | Generation 1 ready, one skipped | Generation 2 ready, one skipped |

Each of the six processes left its earlier adapter metadata and a pending marker. All 12 fresh starts refused to serve the ambiguous state. A [separate timing diagnostic](../verification/publication/observations/kit-interrupt.json) varies when the client interrupts a request. Its timings cannot identify a specific SQLite phase.

## What the result means

SQLite can retain a consistent prior or new generation after process loss. The adapter records metadata separately in `wire.json` and tracks an unfinished exchange in `wire.next`. A surviving marker can block the entire directory. Keep the evidence and investigate the interrupted operation. Deleting the marker would discard the warning without establishing which operation completed.

The fixture uses an isolated, cooperating writer, explicit time, local SQLite and synthetic inputs. A forced process stop does not establish power-loss durability. Reader observations do not establish safe competing writers. Recovery across the two stores, live task admission and external permissions remain separate design questions.

## Independent review handoff

Use the [reproduction commands](../README.md) and [sealed review kit](../verification/e3.3/index.html) in a fresh short-path export. The tested source commit is `d67a36a3383ea8c50a960445551081da3c51ceec`. The next commit carries the independent kit and observations. The [builder inventory](../verification/publication/observations/builder.sha256) covers the changed production files, two focused tests and local bundle. The [report inventory](../verification/publication/observations/reports.sha256) pins the recorded outputs. Verification used Node 24.19.0 and Python 3.12.14 on Windows x64.

| Input | SHA-256 |
| --- | --- |
| Compiled engine | `0a9b2ab0b4e8f0ebd7d9564c370eb45fd93dda57d4a45b91f0fb648c7e7bc4d3` |
| Independent kit manifest | `0d792fc3337d103b421d654b942d0dd3d14f207dcdffc0327d32e58b399fe142` |
| Independent historical evidence manifest | `9c94cd927646bb17f6e99ddde3d085c7fb6195a650276572344fd3247f0bd7e0` |

The reviewer should independently reconstruct the candidate, assess the two native expectation changes, challenge publication and ticket behavior, and state which recovery claims the evidence supports. Keep formal acceptance, contract ratification and future implementation choices separate.
