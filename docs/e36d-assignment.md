# E3.6d · Correct logical-time publication

**Completed · Accepted within scope.** [E3.6e](e36e-review.md) closed I-01/V-01 on the isolated E3.6d candidate. The following is the original assignment, not an instruction to repeat it. E3.7b remains **ON HOLD**.

[Dark reading copy](e36c-review.html#correction) · [E3.6c record](e36c-review.md) · [E3.7b gate](e37b-assignment.md) · [Roadmap](roadmap.md)

## Approved builder scope

If authorized, use the verified E3.6c handoff and a separate offline candidate based on `4b76b61dafbc0bda2dfa64f9f74a6c2d18ddddeb`. Keep the frozen source, serialized reference, upstream bytes and attribution, original packets, test expectations, harnesses, manifests, pins and prior results intact. Use fresh private synthetic Windows directories per layout with one cooperating writer and observed exit before replacement.

1. **Establish the failure.** Follow `report/REPRODUCE.md` and compare with `evidence/tick-command.json` and `evidence/tick.json` under that report. At tick 1 begin one required `compile` slot with pipe `out`. Set lease and expiry to 9,007,199,254,740,991. Put `Szc=` at offset zero and seal the two bytes `K7` with their SHA-256. Rebuild at 8,640,000,000,000,000 and then 8,640,000,000,000,001. On the frozen prototype expect generation 1 then exit 1 without reply. Reattach at the second tick without retry and observe ready generation 1.
2. **Constrain the change.** Define and document a deterministic mapping over the full legal domain for any required display timestamp. Preserve the exact authoritative tick, ordering, expiry, lease and generation semantics. Do not clamp fixture time, reject valid ticks, use wall time, disguise an exception as success, replay silently or change the historical control. Exclude the transaction API redesign.
3. **Freeze a separate candidate.** Supply source and dependency identities, exact delta and notices, candidate entry and engine SHA-256 values, tool versions, offline build and replay instructions and an inventory. If a pin requires a verifier variant, version and hash it separately, map the original cases one-to-one and disclose the full difference. Never repin in place.
4. **Stop at handoff.** Provide raw synthetic observations separately, including failed attempts, diagnostics, exit and request accounting, costs and limitations. Stop on drift, missing permission or inputs, unexpected failures, unobservable boundaries or any need to weaken expectations. Preserve affected stores and traces privately. No acceptance or follow-on work belongs to the builder.

## E3.6e · Independent re-review criteria

**Independent review completed.** The reviewer verified the inventories, rebuilt from clean exports and checked the source and verifier differences. The criteria below require literal contract expectations independent of either engine. Additional probes stay outside the frozen suite totals.

| Check | Required evidence |
| --- | --- |
| Discriminating regression | A separately pinned expected-result vector fails on the frozen candidate for I-01 and passes on the new pin. Exercise nonempty sealed searchable text with valid leases at 8,640,000,000,000,000, 8,640,000,000,000,001 and 9,007,199,254,740,990. |
| Replies and recovery | Each authorized rebuild returns exactly one correlated reply and advances once. Require generations 1 and 2 in the original sequence. Reopen before any further rebuild, reject old authority, reattach and confirm ready generation 2, exact bytes, SHA-256, code hit at `[0,2)` and one-shot citation release with reuse denied. |
| Logical time and eligibility | Inspect the full committed clock, reject backward time and verify the complete due set. Show useful access to a healthy sibling at a high tick below expiry. At 9,007,199,254,740,991 verify permanent denial, including after restart, with cleanup accounted for separately. |
| Interrupted publication | Change indexed ASCII content. Observe before and after the outer commit and after forced post-mutation rollback, including reopened rows, spans, generation and readiness. Preserve the prior publication on rollback and the committed catalog decision throughout. Leave missing replies unknown and never replay automatically. |
| Unchanged gates | Rerun both layouts on all 63 public scenarios and 1,304 requests each, with exact case arrays and all 46 available wire hashes. Reproduce the seven shared and 28 prototype schedules, builder interruptions, rollback, fault controls, checker calibration and negative controls. Reconcile replies, held views and exits against the [recorded counts](e36c-review.md). |
| Cost and audit | Repeat the paired protocol at 1, 8 and 32 scopes, five rounds per size, ordinary and metered. Recompute costs from raw records, disclose differences and distinguish timing from logical lengths and observed calls. Carry V-02 through V-05 and D-01 forward as nonblocking qualifications. |

The independent report must identify the reviewed revision and digests, supply reproducible evidence and limitations, address I-01/V-01 together and return separate decisions on A (acceptance) and B (readiness and any remaining conditions). Preserve E3.6c as the verdict on its own pin. Return to the [coordinator’s outcome rules](e37b-assignment.md) and stop. Neither the correction nor a favorable re-review authorizes E3.7b, production changes, Rust, Polyp or memory work.
