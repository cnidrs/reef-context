# Evidence ownership and recovery

[Project guide](../README.md) · [Dark reading copy](index.html#decision) · [Roadmap](roadmap.md)

## Decision record · 13 December 2026

**Accept E3.2a as the behavioral reference for serialized, local, synthetic v1. Proceed to the E3.4 architecture decision.** The [independent reviewer](e33-review.html) and [OmO](e34a-research.html) worked from separate exports of `6f8fbb692b70dd31758f560f14cf1c41d9af20f8`. The orchestrator verified all 295 candidate files against the Git export. The review leaves automatic recovery and competing writers unproved.

| Question | Owner | Disposition |
| --- | --- | --- |
| Does E3.2a conform within the agreed v1 scope? | Independent E3.3 reviewer | Accepted. Both revised native tests are justified. |
| What can a new reader establish after an interruption? | OmO and independent reviewer | The SQLite state of one run can be consistent while the entire adapter directory remains unavailable. |
| Which change should come next? | Project owner | E3.4b experiment authorized. Keep storage, retry semantics and the Rust design open until the required guarantee is clear. |

## Independent evidence

| Check | Historical build | Frozen E3.2a | Faulty controls caught |
| --- | ---: | ---: | ---: |
| Frozen v1 | 31/32 | 32/32 | 13/13 |
| E3.1 supplemental v1 | 15/17 | 17/17 | 21/21 |
| Independent E3.3 | 7/14 | 14/14 | 25/25 |
| Required requests reached | 1,190 | 1,304 | 59/59 across the checkers |

The independent build reproduced the pinned engine, 15 byte-identical replay reports and all 46 previously passing v1 scenario records. Thirty-five acknowledged restarts included 15 forced stops. The two revised assertions were challenged in both directions against the old and new engine. The checker controls measure the tests’ ability to reject incorrect replies.

Outside that count, 48 additional wire requests matched both control and candidate. Six SQLite failures restored the selected rows across nine tables, including a deferred constraint failure at commit. A held reader saw its earlier snapshot until the read transaction ended. The same process refused a second connection for the same scope. These results cover a serialized writer and an overlapping reader. Separate writing processes remain untested.

The review also demonstrated the difference between a native prepared key and a wire preview. Pending search blocked native delivery. An authorized wire preview could still release a previously sealed range once. Successful publication invalidated outstanding peer previews. After restart a fresh grant could validate a citation, while the old ticket remained invalid.

**Recovery finding.** A failed insertion in the north scope left the selected rows and saved metadata unchanged. Both the north scope and the healthy south scope then refused to reopen. The historical and candidate builds behaved the same. This occurs outside v1’s acknowledged restart model. It is a prerequisite for a wider availability claim.

The [publication handoff](publication.md) contains the build and test pins. The separate review packet includes the independent scripts and data. Its 36-file inventory has SHA-256 `0f14d40402961c88c94714fe1b0f3039ab0969943d1908b38c2739d80623a3c4`. The read-only OmO response has SHA-256 `50892ed31954d63a1d03de20646f402083609fa7464373f4cf3b52859c34b716`.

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

## E3.4a · Options under consideration

OmO traced the frozen source and saved evidence. I verified that all 295 files in its export were unchanged. Its recommendation was to measure the missing interruption cases before choosing a new store. The alternatives solve different problems.

| Option | What it could establish | Remaining risk and cost | When it is worth testing |
| --- | --- | --- | --- |
| Keep the existing marker and snapshot | Preserves the measured refusal on an ambiguous restart. No migration. | One unfinished exchange can block unrelated scopes. Every admitted request rewrites the registry. | Keep as a control while the goal is comparison of acknowledged v1 behavior. |
| Derive duplicate metadata | A consistent engine read could supply generation, accepted part count, readiness and expiry, including while the index is pending. | More native reads, possible rehashing and a downgrade problem if old fields disappear. It cannot reconstruct missing names, cancelled outcomes or global time. | Compare both representations before removing any field. |
| Commit run-specific metadata with the native change | A single run could preserve plan details with creation, cancellation with an exit or the first part with stream creation. | Requires an explicit transaction for each complete transition. Multi-run expiry and the shared registry remain separate. Rolling back a schema change may lose information. | Prototype one irreducible transition when its split causes a demonstrated recovery problem. |
| Record durable operation results | A caller could look up the historical decision for an exact operation after losing a reply. | Needs a stable identity, binding, retention policy and a terminal record committed with the effect it certifies. A result in a separate file recreates the same gap. | Use when a caller must recover a specific historical outcome across retries. |

Combining these approaches remains possible. Moving everything into one database would only ensure a shared commit for writes actually enclosed in one transaction. It would still leave caller receipt, live authority, process-local tickets and external execution outside that commit. The implementation language does not resolve those boundaries.

### Three examples that distinguish the options

1. **Cancellation.** A recorded null exit can represent either unknown execution evidence or a cancelled command. The current adapter stores the distinction separately. An interrupted write can leave the same native row for both histories. A recovery tool must preserve the ambiguity if the distinction is unavailable.
2. **Expiry across scopes.** Consider A and B expiring at tick 10 while C remains active. An exchange at tick 10 can retire A, retire B, advance the clock and only then attempt C. Stopping after A can leave a partly completed sweep. C’s database alone cannot answer whether B retired. Even a greeting or a rejected request can trigger expiry. This is a source-derived schedule to test.
3. **Lost reply.** In [07-replay](../conformance/cases/07-replay.jsonl), the fixture discards the reply to q2, restarts and retries the same part as q4. In contrast, two identical rebuilds intentionally produce two generations. A request ID identifies one exchange. A payload hash cannot distinguish a retry from a legitimate repeat.

### Language for a future recovery report

These labels describe evidence for a specific operation. They do not change the v1 response format.

| Outcome | Minimum evidence |
| --- | --- |
| Committed | Positive evidence links the exact operation to its saved effect and result. State the scope of that commit. |
| Rejected | A correlated terminal rejection establishes that the requested change did not happen. Report any clock or expiry effects separately. |
| Unknown | The evidence cannot resolve the operation. An unchanged-looking record, a marker, silence or a lost reply is insufficient. |
| Unavailable | The store cannot be consulted or served safely. Preserve it and refuse service. The historical operation may still be unknown. |

An operation result would answer a historical question only. Colony would still own assignment authority, Polyp would still enforce the current release decision and Calyx would still supply identity. A stable citation never carries a reusable grant.

## Recommendation for E3.4

**Keep the frozen build as the comparison. First decide whether an unrelated, healthy run must continue after a failed exchange.** If the goal is limited to acknowledged v1 behavior, the current conservative refusal is a viable baseline. If healthy runs must remain available, require evidence that neither the shared clock nor an incomplete expiry sweep can invalidate the apparently healthy run. Moving or deleting the marker alone cannot supply that proof.

I recommend a test-only E3.4b investigation before choosing a schema. Start with the north/south failure and the three-scope expiry schedule. They distinguish a local failure from a directory-wide obligation. Compare command cancellation with unknown execution to expose information lost by deriving metadata. If recovery must also answer what happened to a specific retry, require a stable operation identity and a result committed with its effect. Avoid adding an operation ledger solely to answer current-state queries.

Before an implementation decision, record four explicit choices. Define the unit of exclusive writer ownership, the authoritative commit and caller acknowledgement points, the smallest scope that must refuse service after uncertainty, and whether callers require historical operation answers. Keep v1, optional full-density coverage, E2.4 storage, Rust and memory decisions separate.

## E3.4b · Original experiment brief

**Test scope approved.** Follow the [recovery log](recovery.md) for results. Retain the current refusal behavior as the comparison. Use disposable synthetic copies, an external observer and the existing protocol. Record the exact stop point, the independently visible state, the adapter snapshot and marker, any complete reply and two cold starts. Preserve the untouched control. A missed stop point fails the experiment.

| Stage | Experiment | Evidence needed before proceeding |
| --- | --- | --- |
| 1 · Stored facts | Compare the native and adapter view after each applicable barrier in the 761 frozen and 285 supplemental requests. Add pairs differing only in command names, absent pipes, pipe order, cancellation and clock movement without a run change. | Zero unexplained differences in derivable facts. Identify the pairs that native observations alone cannot distinguish. Check original part boundaries, lengths, digests, readiness, generation, expiry and closure. |
| 2 · Single-run interruptions | Stop after native state creation before plan, stream creation before first append or empty seal, outcome insertion before cancellation metadata, and append before part count publication. Retain the six existing rebuild cuts. | No invented outcome or seal. Every acknowledged observation must survive. Preserve prior state on rollback and refuse uncertain service. |
| 3 · Directory and delivery | Stop at initial snapshot, flush before rename, rename before reply, ticket consumption and retirement. Run the A/B/C schedule above with rebuild, greeting and domain rejection variants. | Detect every incomplete sweep. Distinguish state committed, reply observed and fresh authority. No retired scope, old ticket or ambiguous exchange can resume work. |
| 4 · Cost | Across increasing scope counts measure snapshot bytes, flush and rename calls, native reads, per-operation latency and cold reopen latency. | Report measurements by operation and scope count. Compare with the untouched control on the same machine. Keep these results separate from E2.4 citation storage. |

Calibrate with stale generation, incorrect part counts, omitted cancellation, swapped scopes, reordered pipes, incorrect global time, a false recovery, an incomplete sweep reported as complete and a second rebuild mistaken for a retry. Require detection for the intended reason in each case. Stop if instrumentation changes the transition, a control escapes detection, acknowledged history changes, an unavailable store serves data or the experiment requires a protocol change.

Rollback means setting the disposable experiment aside and retaining its results. Preserve the baseline and every unresolved marker. No migration, automatic repair, new wire operation or deployment is authorized by this brief.
