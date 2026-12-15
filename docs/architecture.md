# Architecture

[Project guide](../README.md) · [Research roadmap](roadmap.md) · [Dark reading copy](index.html#architecture)

## What the model should receive

The product goal is to **protect the orchestrator’s context window for reasoning and decisions**. Keep the active objective, latest confirmed decisions, constraints, unresolved commitments and necessary evidence in view. Handle bulky work outside that conversation using local code or a separate helper session. Return only what changes the next decision, including failures, uncertainty and a way to retrieve more. A small, permitted answer may need no reduction.

The engine below supplies the evidence for that workflow. It does not yet intercept OmO tool results. Polyp and the host must prove that the compact result replaces, rather than accompanies, the raw output or helper transcript. The [handoff and decision retention tests](tool-output.md) are separate from the frozen evidence contract. A brief reminds an agent of an approval requirement; the system accepting the action must still enforce it.

## What must survive a restart

Suppose an engineering run expects three commands. The first exits successfully. A second starts writing its error stream and the process stops before reporting an exit. A fresh reader should find the captured prefix and learn that the workload outcome is unknown. It must never run the command again in an attempt to fill the gap.

If the engine later receives verified command outcomes of `0, 7, 0`, the required failure takes precedence. A successful search or a successful handoff cannot change the execution result.

## Who owns each decision

| Question | Owner | Required observation |
| --- | --- | --- |
| Who is the agent? | Calyx | Pinned identity and approved profile |
| What assignment is current? | Colony | Current attempt, scope and authoritative operation receipts |
| Which work was intended? | Polyp | Expected commands, required slots, lifecycle and finalization |
| What did a command emit? | reef-context | Independent byte streams, coverage, ranges and digests |
| What may cross this handoff? | Polyp | Current audience, purpose, destination, policy and generation |
| What should the agent remember? | Future reef-memory work | Separate design and review, deferred |

The boundary above is the intended integration. The local fixtures use synthetic principals and disposable stores. They cannot establish the identity of a running process or prove that an external service accepted an action.

## One run and the shared clock

The TypeScript fixture keeps one SQLite database per run. The adapter also stores the full directory of active and retired scopes, a shared clock and the parts of a command plan the engine cannot reconstruct. A single request can retire several runs before it acts on its target. This matters even on a domain rejection, because advancing fixture time can still have effects.

Within one database, a publication can commit its search rows and generation together. The [six interrupted rebuilds](interruptions.html) show that a process can exit after that commit and before the adapter records or returns its result. A fresh attachment requires new authority. Consult the [decision brief](decision.md) for the current ownership map and unapproved recovery options.

## Evidence lifecycle

1. **Declare intent.** Establish the run identity and expected commands before work starts. Preserve the distinction between required and optional work.
2. **Capture originals.** Keep stdout and stderr separate. An incomplete prefix remains readable with its actual coverage. Check ordered parts, offsets and seals. Retrying an identical write must not duplicate it.
3. **Record outcomes.** Retain each known exit or interruption independently. Report a required failure when known. Only a confirmed complete set of required successes can justify an authoritative pass.
4. **Derive a search view.** Keep text normalization and tokenization outside the original stream. Use run-scoped searches, precise coverage and bounded responses. A miss in a ranked index cannot prove a byte sequence is absent.
5. **Resolve citations.** Resolve a stable source identity, stream digest and half-open byte range against the original. A preview is a short-lived authorization decision. Recheck it at release, including after regrant or index replacement.
6. **Retire the run.** Block further access. Report retirement separately from file reclamation and verified physical erasure.

## A citation in practice

For a source containing `red\r\nblue` in UTF-8, the half-open range `[5,9)` identifies the four bytes for `blue`. A search index may turn CRLF into LF. The citation still starts at byte 5 of the original. A second run containing identical text must retain its own source identity.

## Adapter boundary

The test runner launches an executable with an isolated working directory and exchanges one JSON request and reply per line. Its fixtures define the caller’s expected observations. The adapter maps those requests to a pinned engine. The independent control calibrates the runner and stays outside the implementation.

The adapter may retain protocol state such as a mapping between a caller’s slot and the engine’s stream identifier. Document which owner persists each fact and the consequences of an interruption between writes. For missing or conflicting evidence, return an explicit error or an unknown result as the protocol allows. Never replay a command to reconstruct a receipt.

Compare each adapter against a named contract version. Preserve the original response transcript when requirements change. Keep a proposed amendment and its test results separate from frozen v1. See the [E3 engineering handoff](e3.md).

## Indexing a run in progress

Suppose a command has finished writing stdout and stderr is still open. Under v1 a successful rebuild publishes the sealed output. A query can return a hit from stdout and must mark the result partial with stderr skipped as open. A caller can still read the acknowledged stderr prefix and verify its digest. It cannot infer that a token is absent from the rest of stderr.

The E3.2a engine reads the stream inventory inside the SQLite replacement transaction. Open streams increment the skipped count. They contribute no tokens or references. Sealed streams retain their original integrity checks. Index contents, coverage count, ready state and generation commit together. The adapter reports each missing or excluded stream in plan order. Only complete coverage with no hit establishes a miss.

A new part or seal changes a ready index to pending in the same transaction as the capture change. Retrying identical content leaves readiness unchanged. Successful publication invalidates the old previews. Rollback preserves the committed state, which can itself be pending. The [interruption experiment](publication.md) distinguishes SQLite visibility from the separate adapter metadata and restart checks.

## Recovery boundaries

Three events matter when a worker stops. SQLite makes a run change visible. The adapter publishes directory metadata by replacing `wire.json`. The caller receives a response. The [E3.4b experiment](recovery.md) examines each event separately.

| Fact to establish | What to inspect | Where the inference ends |
| --- | --- | --- |
| Current captured bytes | Original parts, offsets, seal and digest in a consistent run snapshot | A zero-byte stream could still be open. |
| Identity of the expected work | Full approved command and pipe plan, associated scope and run | A missing stream cannot describe its intended name or position. |
| Cause of an incomplete outcome | Saved cancellation metadata together with the observed command row | A null native exit admits multiple interpretations. |
| Directory expiry | Shared clock plus the disposition of every scope due at that tick | One healthy run cannot prove the sweep completed. |
| Delivery to a caller | An independently observed reply | A visible generation or consumed preview cannot prove delivery. |

For the current adapter, maintain one cooperating writer per directory. Treat an unresolved directory as unavailable. Keep original evidence, including any marker. A new process needs fresh authority. Historical retry lookup, recovery policy and a future schema require an explicit decision.

## Availability when one run fails

The directory clock is shared. A caller with a valid envelope can trigger expiration even if its target operation is denied. A later process must establish every retirement due at that clock before returning evidence.

The [storage comparison](storage.md) examines three designs. In the [E3.6 catalog experiment](catalog.md), the directory commits the clock, full scope identities and logical retirements. Each run commits its plan, command outcomes, captured bytes and publication state. A new run remains unavailable until its initialized database matches the reserved scope. A missing or uncertain catalog blocks access across runs. A missing run file cannot silently turn into an empty run.

For example, if north loses its database, a new worker may attach to south after validating the catalog and south’s own binding. If the shared clock is uncertain, both stay unavailable. Every reader, including an already attached one, must respect catalog eligibility. Retirement permanently denies access even when physical cleanup is pending. The reference adapter retains the shared snapshot and conservative refusal. Neither design can reconstruct the historical result of every interrupted request.

## Comparing implementations

A conforming adapter should be replaceable without changing the external test runner or the meaning of an observation. Test the same required outcomes, restart sequences and negative controls before comparing speed. Keep placement of memory, permission checks and process supervision independent of the database layout.

The first comparison should hold the database, tokenizer, transactions, chunking, framing and query order constant. In a separate experiment, optimize storage or ranking. That separation allows a runtime effect and a schema effect to be measured independently.
