# Evidence ownership and recovery

[Project guide](../README.md) · [Dark reading copy](index.html#decision) · [Roadmap](roadmap.md)

## Decisions under review

The frozen candidate is `6f8fbb692b70dd31758f560f14cf1c41d9af20f8`. On 13 December 2026 the E3.3 reviewer and OmO received separate exports of that revision. The implementation, original tests and recorded results stay frozen while the documentation evolves.

| Question | Decision owner | Evidence needed |
| --- | --- | --- |
| Does E3.2a conform within the serialized, synthetic v1 scope? | Independent E3.3 reviewer | Fresh build, sealed challenges, controls and review of the two revised native expectations |
| What can a new reader establish after an interrupted request? | E3.4a design investigation | Actual transaction order, saved observations and limits of reconstruction |
| Which change, if any, should be made next? | Project owner following review | Smallest discriminating experiment, measurable criteria and rollback |

The [publication handoff](publication.md) records what the orchestrator reproduced. Independent review is in progress. Contract ratification, production recovery, a storage migration, the Rust comparison and memory integration are outside this decision.

## What can a fresh reader know?

[Explore the six recorded interruptions](interruptions.html) with both streams sealed, one stream open or a repeated partial publication. Each pair of trials started with generation 1 and reached the proposed generation 2. At the earlier stop a separate reader saw generation 1. At the later stop it saw generation 2. Both stops left a generation 1 adapter snapshot, the same unfinished marker and no reply. All 12 attempts to reopen the adapter refused service.

Three questions have different witnesses.

| Question | Evidence available today | Remaining limit |
| --- | --- | --- |
| What search view is visible? | A consistent SQLite read of one run’s generation, readiness and references. | Pending rows may belong to an older publication. |
| Did this particular request commit? | The test observer knows where it stopped the process. A normal reader has only the saved state. | The unfinished marker contains no operation identity. Repeating a rebuild advances the generation again. |
| Did the caller receive the reply or bytes? | The test client records a complete response. | A local database commit cannot establish that a caller received it. |

The [transaction observer](../verification/publication/cuts.py) covers the two measured stops. Interruption during initialization, metadata replacement, cleanup or output requires separate evidence. There is no power-loss or multi-writer claim.

## Where the facts currently live

| Fact | Current owner | Implication for a redesign |
| --- | --- | --- |
| Original bytes, part boundaries and seals | SQLite tables in [Captures](../typescript/captures.ts) | Derive the accepted part count from actual parts. Total length alone loses retry boundaries. |
| Generation, readiness, current references and native skipped count | [Run](../typescript/engine.ts), one database per scope | Read a consistent snapshot through an engine API. The wire adapter currently maintains a second generation counter. |
| Full scope identity, command names and pipe order | [Adapter mapping](../adapters/typescript/store.ts) | Native identity is hashed. Required and optional slot lists cannot reconstruct names or pipes that never emitted a byte. |
| Outcomes, closure and cancellation | [Engine commands](../typescript/engine.ts) and [wire evidence](../adapters/typescript/evidence.ts) | A missing row, an unknown exit and cancellation have three different meanings. The native nullable exit loses the last distinction. |
| Search coverage | [Search adapter](../adapters/typescript/search.ts) plus native index | The ordered plan, source states and search mode determine per-source exclusions. A skipped count cannot reconstruct them. |
| Expiry, retired scope identities and time | Per-run rows plus a directory-wide tick and mapping in the adapter | A well-shaped request can expire multiple runs. A transaction in one run file does not cover the directory. |
| Handles, leases, grants and preview tickets | [Session service](../adapters/typescript/service.ts) and the live engine | Require fresh authority after restart. Historical outcomes must never become reusable permissions. |

The [service](../adapters/typescript/service.ts) checks the envelope and clock, writes `wire.next`, processes expiry, dispatches the request, then replaces `wire.json`. Only then can [the stdio writer](../adapters/typescript/main.ts) return a frame. A normal domain rejection also saves the advanced clock. An unexpected interruption can leave one marker blocking the whole directory.

## What the saved traffic tells us

The orchestrator counted requests using the frozen schedules and original [candidate reports](../verification/publication/observations/). These figures describe test traffic. They are unsuitable as latency estimates or production workload forecasts.

| Input | Requests | Passed envelope and clock | Read, receipt or search | Of these, same tick |
| --- | ---: | ---: | ---: | ---: |
| Frozen v1 | 761 | 757 | 276 | 274 |
| Independent E3.3 | 258 | 256 | 85 | 85 |
| Total | 1,019 | 1,013 | 361 | 359 |

Each request past those checks enters the marker and snapshot path. The counts exclude initialization and SQLite operations. For v1 the analysis followed each fixture’s tick and envelope against the passing case lengths. For E3.3 every saved request and reply was matched to the 14 transcript hashes. These are source-based counts of expected calls, with no direct measurement of filesystem writes.

Two cases show why an optimization must consider time. In [18-lease](../conformance/cases/18-lease.jsonl), the denied receipt at q16 still advanced the clock from 8 to 10. In [20-expiry](../conformance/cases/20-expiry.jsonl), search q5 advanced it from 1 to 9. A same-tick read can still open a previously detached database. Verify actual effects at every owner before considering a way to skip metadata writes.
