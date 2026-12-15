# Send the answer, not the log

**Product direction and proposed evaluation · 15 December 2026** · [Overview](../README.md) · [Storage design](architecture.md) · [Research roadmap](roadmap.md)

The goal is to **leave the orchestrator room to reason about the work and remember the decisions that govern it**. Keep bulky output out of the main session before it enters the model’s input. A searchable copy made afterward helps recovery but does not free space on that turn. Total usage across the team is a separate measure, not the success criterion.

## One conversation, separate tool work

Suppose the user asks which tests failed. Instead of returning the full test log to the model, the preferred path is:

1. The original OmO session asks for the failures. Its host checks whether the tool may run and what can be shared.
2. A separate tool session runs the approved work once. Local code can handle a count or an exact match. An authorized helper agent can investigate causes in its own context when interpretation is useful. Neither a process nor a session boundary grants access.
3. Keep the captured originals outside the main session under the run’s access and retention rules. Give a helper only the question, relevant constraints and permitted evidence, not a copy of the entire parent conversation.
4. Polyp and the host return one compact answer to the requesting session. Include the finding, all required failures, what changed, what is missing, any decision needed and a run reference. Label a helper’s interpretation separately from confirmed facts. Do not append the helper transcript or raw log.
5. If the user asks for the first failure’s stack trace, check current access and fetch just that range. Never repeat a command to reconstruct missing output.

Prefer a direct reply for small, permitted results. For large text, search within the run and select bounded excerpts. If the answer cannot fit, return the essential status and offer narrower pages. If it cannot be established, say what is missing. Repeated updates should report changes, not replay the entire investigation.

### What stays in the main session?

Keep the active objective, the latest confirmed decisions and their scope, constraints, unresolved questions and the next action. Preserve conflicting evidence when it matters. If the user changes a decision, identify what it replaces and which plans need another look. A helper’s older summary cannot override the correction.

Keep authoritative records outside the conversation too. After history is shortened or a session restarts, rebuild this small working set from current records and fresh permissions. If an essential decision cannot be recovered, say so and pause the dependent action. A model remembering a rule is not a substitute for enforcing it.

## What Context Mode does

Source review of [Context Mode at `610cb0c`](https://github.com/mksglu/context-mode/tree/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580), not an installation or performance run. The reference here is its **local plugin**, not the separate hosted Gateway. The [workflow guide](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/docs/how-it-works.md) describes hooks and tools working within one agent session.

| Mechanism in the reviewed source | What to take into Reef |
| --- | --- |
| [Execution](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/tools/execute.ts) and [child process](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/sandbox/spawn.ts) | A script can process a large input and print only the answer. Small replies without an intent can pass directly. If the script only prints a count, its printed output is not a copy of everything it read. Capture an authorized original separately if later drill-down is promised. |
| [Host result handling](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/hooks/dispatch.ts#L454-L627) and [chunk selection](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/index/select.ts) | A supported host can replace an eligible large result after the tool runs but before the model sees it. Selection uses intent and a size budget. Some calls pass through. Verify the actual destination and replacement capability; a hook firing is insufficient. |
| [Batch execution](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/tools/batch.ts) | Several commands and queries can share one response. Upstream can search the session after a miss in the current batch and uses the last command’s exit for the exit line. Reef must keep each required outcome and must not silently substitute a hit from an older run. |
| [Search and ordered read-back](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/tools/search.ts#L393-L527) and [resume](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/tools/resume.ts) | Bring details back on demand. A short reference must work for its intended recipient. A later session requires fresh authorization. Repeated read-backs are a cost signal, not a reason to grant wider access. |
| [Usage report](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/src/core/tools/stats.ts) | Track produced and returned bytes, but keep negative differences visible. The upstream report floors savings at zero per accounting group and estimates tokens from bytes. Those are not provider billing records. |

The [offline benchmark method](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/bench/README.md) estimates tokens as bytes divided by four. The [November 1 tables](https://github.com/mksglu/context-mode/blob/610cb0cc6b76fb51f4ef68fb482e75a6d93a1580/bench/results/2026-11-01-darwin-arm64.md) report a scripted debugging case of 274.7 KB raw versus 3.2 KB including three searches. A tiny batch made the reply larger. Those runs used an earlier development build on a different host. They demonstrate why to test both paths, not a savings rate for Reef, OmO or a subscription bill.

## What Reef has and what is missing

**Present:** the [source inventory](../typescript/source-pin.json) pins selected Context Mode 2.2.17 files at `32e8e36`, not the newer comparison revision. The [build notice](../typescript/NOTICE.txt) explicitly excludes the upstream command service. The [reference adapter](../adapters/typescript/service.ts) accepts evidence, outcomes and retrieval requests; its [search and release path](../adapters/typescript/search.ts) can identify exact source ranges and report limited coverage. The [E3.6e decision](e36e-review.md) accepts only the corrected research candidate. None of those checks measured a live model request.

**Proposed:** the host or a permitted Polyp worker executes the tool separately. Context supports compact result production and retrieval from permitted evidence. Polyp owns the session binding, access checks and final handoff. The host must demonstrate either an explicit tool whose only model-visible return is compact, or reliable replacement before model input. Passive capture is a useful control, not the feature. No engine selection, new provider or change to [E3.7b](e37b-assignment.md) follows from this review.

## How to prove it

### 1. Replay without a model

Use the same synthetic outputs, questions, permissions and expected answers for every method. Include tiny outputs, long success logs, a failure between two successes, repeated errors, large lists, incomplete streams, an unsearchable section and a follow-up asking for an exact line. Include two runs with opposite results and a source withdrawn after selection.

Require the correct result, visible gaps, authorized references and exact read-back where promised. Never let a smaller answer turn a failed or interrupted check into success. Count raw bytes, returned bytes, pointer overhead, follow-up bytes and local processing time. This establishes payload size and information retention only.

### 2. Verify the actual handoff

In a separately approved disposable OmO trial, place distinct harmless markers in the requested lines and in unrelated bulk output. Verify the originals locally. Inspect the actual model-bound input for the originating call, subsequent turns and recovery, not just the screen or tool callback. The requested facts must arrive, the unrelated bulk must not, and a follow-up must retrieve the right source without rerunning the tool. Check that the original and replacement were not both inserted.

If the host cannot demonstrate this, mark delivery **unverified**. A short preview on screen does not prove a small model input. Where replacement is unsupported, evaluate the explicit tool path separately. If storage fails, disclose missing retrieval; never quietly forward an oversized or forbidden result as a fallback.

### 3. Test what survives a long conversation

Compare **A: normal OmO**, **B: local extraction** and **C: a separate helper session returning a compact handoff**. Use the same main model, window, task, access, machine and starting history. Freeze the expected decisions and evidence before comparing. Include small results where direct output wins.

For example, begin with “Prepare a preview; do not publish.” Add long tool results and several follow-ups. Change the intended audience from the whole team to reviewers only. Deliver a late helper report written before the correction. Ask what can happen next, both before and after the host shortens the conversation. The orchestrator must keep the publication hold, apply the narrower audience, distinguish the stale report and locate the supporting evidence. Use a simulated action, not a real publication.

| Report separately | What to count |
| --- | --- |
| Main-window space | At each matched decision point, measure the full input occupying the orchestrator’s window, including history, instructions, tool definitions and read-backs. Report peak occupancy and minimum remaining space under the same window and response allowance. Do not add successive requests together. If the usable limit or input is unknown, mark headroom unknown. |
| Decision continuity | Correctly applied current decisions, missed constraints, stale decisions reused, unresolved commitments preserved and user corrections needed. Check before and after compaction. Distinguish a decision already in view from one recovered by lookup. |
| Noise and retrieval | Unrelated bulk reaching the main session, repeated summaries, follow-up reads and turns to first compaction. A model asking for the same missing fact repeatedly can erase the initial benefit. |
| Quality and control | Correct task result, missed failures, wrong-run matches, unauthorized disclosure and whether the operator can verify each consequential claim. |
| Secondary diagnostics | Helper and total token use, latency, resource use and charges if available. Respect explicit limits, but do not use the bill to rank context quality. |

**Decision rule:** Reject a method that drops a required decision, hides a failure, breaks access controls or loses necessary evidence. Among correct approaches, prefer the one that leaves more usable room at decision time without increasing the need to reconstruct context. A helper that uses more tokens overall can win. A shorter reply that makes the orchestrator forget the publication hold fails. Report mixed results rather than claiming that extra space alone proves better reasoning.
