# E3.7b · Engine-owned TypeScript transactions

**To OmO · ISSUED ON HOLD · Do not start.** Codex coordinates the decision. The owner approved the E3.7a research direction. This brief grants no implementation authority.

[Roadmap](roadmap.md) · [Dark reading copy](index.html#e37b) · [E3.5b decisions and E3.6 observations](catalog.md) · [E3.6c record](e36c-review.md)

Use `research/e36-catalog-pilot` at `4b76b61dafbc0bda2dfa64f9f74a6c2d18ddddeb` as the frozen reference. Keep the accepted serialized TypeScript v1 adapter unchanged.

## E3.6c and E3.6e reconciliation

The original attempt stopped without decisions. The [completed replacement review](e36c-review.md) fills that gap and preserves all earlier evidence. For the frozen revision above the independent reviewer issued **A REQUEST CHANGES** on E3.6a and **B READY WITH PREREQUISITES** on readiness to propose E3.7b.

The approved E3.7a research direction stands. The healthy-run recovery evidence supports a transactional directory catalog and one SQLite database per run. The shared date conversion defect blocks acceptance of this implementation. Preserve the serialized v1 control even though it shares the failure. The reviewer considers the storage tradeoff worth weighing now. Under this assignment, **no formal E3.7b decision may be recorded until A passes and B permits advancement**. No E3.7a work resumes.

| Available record | Implication for the approved direction |
| --- | --- |
| The coordinator matched [32 v1](../verification/catalog/catalog/v1.json), [17 supplemental](../verification/catalog/catalog/supplement.json) and [14 strict](../verification/catalog/catalog/review.json) scenarios. Independent Codex prepared the [blind kit](../verification/e3.6b/index.html). The coordinator ran the [28-case replay](../verification/catalog/trial/summary.json). | Retain v1 as the control. A fresh worker verified evidence in a healthy run after a [local failure](../verification/catalog/trial/missing.jsonl). The worker refused service under [shared uncertainty](../verification/catalog/trial/global-ambiguous.jsonl). Keep the transactional directory catalog and per-run SQLite as the preferred research path. Production selection remains open. |
| The [prototype](../experiments/e3.6a/run.mjs) rewrites a pinned bundle in memory to obtain the raw connection. The [catalog](../experiments/e3.6a/catalog.mjs) commits eligibility separately from run effects. | Move run transaction ownership into an explicit engine API. Preserve the separate catalog decision and test the gap between commits. |
| [Paired measurements](catalog-results.html) show larger closed files and longer median startup through first read at all three tested sizes. Cleanup remained pending after retirement. | Carry storage, validation and WAL questions to E3.8. Five trials per size and JavaScript file calls cannot establish general speed or physical I/O. |

## Prerequisites and evidence

[E3.6e](e36e-review.md) returned **A PASS** for the pinned E3.6d correction and **B READY WITH PREREQUISITES**. The correction and independent verification rows below are complete for that candidate only. Retain the separate clock check. The remaining ownership and decision rows require formal reconciliation after E3.6f. V-02 through V-05, D-01 and the inherited verifier diagnostic limitation are nonblocking.

| Prerequisite | Responsible party | Evidence required before advancement |
| --- | --- | --- |
| Correct I-01 and expose V-01 | OmO · Complete | Separate candidate and engine hashes, delta and notices. Independent expected results must fail on the frozen pin and pass across the legal tick boundaries on the correction, preserving the full clock and publication semantics. |
| Verify closure independently | Separately commissioned independent reviewer | Clean rebuild, boundary and restart observations, all public suites, recovery schedules, controls and paired costs on the identified candidate. Issue fresh A and B decisions with remaining conditions and limitations. |
| Commit shared eligibility first | Codex coordinator documents the rule. Independent reviewer checks evidence. | Before dispatch, one catalog transaction advances time and retires the complete due set, including creating entries. Show both sides of that commit on greeting, denial and valid dispatch. A later local failure leaves retirement intact. Shared uncertainty stops all service. |
| Keep creation unavailable until verified | Codex coordinator and independent reviewer | Record reservation, atomic local binding and ordered plan, read-back verification and separate activation. Show unavailable states before activation and fresh authorized access only after agreement. No recreation or automatic activation. |
| Keep compound writes local | Codex coordinator and independent reviewer | Map each run effect to its outer commit or rollback. Show no partial bytes, seal, outcome or reason, closure, changed index or generation. Distinguish savepoint release, publication and reply. |
| Leave lost replies unresolved | Codex coordinator and independent reviewer | Show current state before and after interruption, including a visible effect without delivery. No historical success inference or automatic replay. |
| Keep authority process-local | Codex coordinator and independent reviewer | Show observed exit, old handles and tickets rejected, fresh validation and grant, and a one-use citation in a healthy eligible sibling after local damage. |
| Separate denial from cleanup | Codex coordinator and independent reviewer | Show durable full-scope retirement, withdrawn grants, permanent refusal on reopen and a separate pending cleanup count. Retention does not imply access or erasure. |
| Specify the engine boundary | Codex coordinator | Written scope gives the engine explicit ownership of connection lifetime, initialization, outer transaction, savepoints and commit or rollback. Exclude generated-text edits and raw connection escape. Implementation evidence belongs to the later exit checks. |
| Reconcile the result | Codex coordinator | Bind both new decisions to the corrected revision and evidence. Check every condition against the record, resolve conflicts and record resulting readiness. An open item keeps the gate closed. |

## Conditions for lifting the hold

Codex must record both independent decisions with their reviewed revision and evidence, reconcile any conflicts with the approved direction and document closure of every prerequisite. Decision A concerns only the candidate under review. Decision B concerns readiness to propose E3.7b. Any unresolved condition keeps the hold in force.

| Independent outcome | Coordinator action |
| --- | --- |
| A · PASS | Record acceptance only for the reviewed pin within the tested scope. Apply B separately. |
| A · REQUEST CHANGES | Route the findings to a separate corrective assignment and require independent re-review of the correction. |
| A · INCONCLUSIVE | Identify missing proof and await an independent determination. |
| B · READY | Prepare the formal E3.7b decision if A permits. |
| B · READY WITH PREREQUISITES | List each condition, responsible party and required proof. Verify closure and record the resulting readiness before proceeding. |
| B · HOLD | Resolve the stated blockers and obtain a revised independent readiness decision. |
| Either decision absent | Leave that decision pending. Do not infer a result from test counts or the other decision. |

Once A passes and B permits advancement, record the formal research architecture decision, its alternatives, tradeoffs and rollback path. If the review changes the design, revise this brief before seeking approval. **Only separate, explicit owner authorization of the reconciled implementation scope permits OmO to start.** Even PASS and READY together leave this assignment on hold until then.

## Implementation scope after authorization

1. **Isolate the build.** Work in a disposable offline TypeScript experiment with synthetic Windows stores and one cooperating worker per directory. The parent must observe exit before replacement. Keep the candidate and its build outputs separate. Preserve the [vendor pin](../typescript/source-pin.json), [source and license](../typescript/upstream/), [notices](../typescript/NOTICE.txt), reference build, E3.6 candidate, kits and evidence.
2. **Give the engine ownership.** Implement typed operations at source level. The engine owns the run connection, outer transaction, savepoints and commit or rollback. Remove bundle editing, raw run handles, arbitrary SQL and unrestricted connection callbacks from the adapter. Keep the serialized v1 wire contract.
3. **Separate create and open-existing operations.** Reserve the full scope as creating, initialize its immutable binding and complete ordered plan in one run transaction, verify agreement, then activate. Existing open must validate identity and state before writable use. Refuse missing, damaged, misbound or incomplete runs without creation, migration, repair or automatic activation.
4. **Commit whole effects.** Each compound operation must commit or roll back all its run-local changes together. Cover the ordered plan, part bytes and offsets, stream seals and digests, command outcomes and null-exit reasons, closure, index contents and generation. Stage volatile changes, including cached generation, handles and preview tickets, until the owning outer commit succeeds. Discard staged state on failure. A released savepoint cannot publish state. If commit or rollback is uncertain, discard live state, withhold success and stop the worker.
5. **Preserve directory ordering.** For every valid envelope, commit the shared clock and complete due set together before dispatch, including greetings and domain denials. A later run failure leaves that directory decision intact. Permanently deny retired scopes and invalidate handles and tickets. Track cleanup separately. Withhold all service on shared uncertainty. Allow a healthy run only after proving fault locality and fresh eligibility.
6. **Recover current state.** A confirmed local rollback proves only that transaction’s disposition. It cannot authorize restart, undo committed expiry or restore grants. Require observed exit, fresh validation and fresh authority. Keep ambiguous outcomes unknown. Never replay automatically or revive preview tickets.

## Required exit evidence

| Check | Passing evidence |
| --- | --- |
| Contract | Match all 63 scenarios and 1,304 requests across the three unchanged suites. Preserve exact expected replies, reachability, existing exclusions and rejection behavior. Retain the independent high-tick regression separately. Explain any divergence and stop on a mismatch. |
| Recovery | The [frozen runner](../verification/e3.6b/run.py) pins the old entry and bundle. Freeze a separate harness with its own manifest and explicit candidate engine and entry hashes. Leave the original kit and its pins intact. Map every [recipe](../verification/e3.6b/recipes.json) one-to-one and document the harness diff. Preserve all 28 schedules, including seven shared controls, 13 forced stops and 13 classified refusals. Retain the 66 worker starts and exits, 1,424 requests and 1,398 expected replies. Account for every worker, request, reply and committed view before, during and after interruption. |
| Direct tests | Correlate source locations with observed rows and live state. Prove create/open separation, complete plan persistence, post-mutation rollback, outer commit failure after savepoint release and no early memory publication. Interrupt reservation, initialization and activation. Exercise both sides of expiry, rebuild and ticket consumption. Show exact healthy-run bytes and citation verification after a local failure, plus refusal on shared damage. |
| Negative controls and diagnostics | Preserve all existing positive and negative controls. Demonstrate detection of partial expiry, leaked staged state, wrong PID, missed hooks, false refusals and altered evidence. Require the expected diagnostic, exit and output for each failure. An unrelated crash earns no credit. Run syntax, type and lint checks that cover the changed files. Capture commit, rollback and uncertain outcomes as distinct diagnostics. Report skips, timeouts and unavailable checks separately. |

Freeze a reproducible candidate for independent review. Include source and dependency hashes, commands, tool versions, offline build instructions, transaction boundaries, test-to-requirement mapping, raw sanitized traces, failures, limitations and a SHA-256 inventory. Verify the inventory and reproduce from a clean export.

**Stop** on input drift, an unobservable boundary, unexplained ambiguity, failed checks or any need to weaken a test. Preserve affected stores and traces and report the blocker to Codex. On completion, stop at handoff. Leave optimization, reclamation, portable recovery and any single-database comparison to E3.8. Exclude Rust implementation, Polyp integration, memory, live migration, publication and deployment.
