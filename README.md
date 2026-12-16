# Reef Context

**Design goal:** Reef Context reduces the information that large tool outputs consume in your AI agent's active context window, while keeping the original evidence available for precise follow-up questions.

Your lead agent, the *orchestrator*, can only work with so much information at once. That space is called its **context window**. A long test report can crowd out an important instruction you gave earlier. Reef’s plan is to handle the report in a separate session and bring back only what matters for the next decision.

**Can I use it today?** It’s a [Reef](https://github.com/cnidrs/reef) research prototype. The local engine can store, search and retrieve captured output. We haven’t yet demonstrated that the main OmO session stays focused through a long task.

[Example](#did-everything-pass) · [How it works](#how-it-works) · [Sample checks](#try-the-sample-checks) · [Technical guides](#technical-guides)

**Where this fits in [Reef](https://github.com/cnidrs/reef/blob/main/README.md#where-each-part-lives):** Context keeps the original output. Atlas could help locate a relevant run, and Wisdom studies how to shorten it. [Polyp’s proposed bridge](https://github.com/cnidrs/reef-polyp/blob/main/docs/reef-context.md) would check access and prepare the right excerpts for one session. The [TypeScript prototype](typescript/) runs independently. A Rust comparison is planned, not a Cargo package you can build today.

## Did everything pass?

Imagine you tell your agent, **“Check the website, but don’t publish it until I approve.”** The link checker prints a line for each of 1,000 links. The last line says “Report saved.”

Here’s what we want the agent to receive instead of the whole report:

> **One broken link.** The home page loaded. Of 1,000 links checked, 999 worked and `/menu` returned “Page not found.” The report was saved.

Now you can ask **“Which page links to `/menu`?”** With permission, the agent should be able to look up one line in the saved report and answer **“`/about` links to `/menu`.”** There’s no need to check the website again. Even after the link is fixed, the main conversation should still have room for the instruction that matters: **wait for your approval before publishing.**

If the checker stopped after 600 links, the answer should say **“400 links weren’t checked.”** A short answer that hides a failure or a gap is a bad result.

### When does a summary help?

We counted tokens in **synthetic reports**, not in a running Reef product. Both paths include the original instructions and the follow-up question. The summary path also includes the lookup request and the exact line it returned.

![After the follow-up, the summary used fewer tokens for 1,000 links but more for two links.](docs/tool-output.svg)

- **1,000 links:** 7,043 tokens with the full report versus 113 with the summary and lookup.
- **2 links:** 55 tokens with the full report versus 112 with the summary and lookup. Sending the short report directly saved 57 tokens.

These are text counts, not measurements of a live context window, decision recall or billing. [Reproduce the counts in Reef’s research archive](https://github.com/cnidrs/reef/blob/main/docs/research/evidence/log-payload-20261215/README.md).

## How it works

The proposed workflow keeps one conversation and separates the tool work from it:

1. **Do the detailed work separately.** Local code can count failures. A helper agent can investigate a tricky one in its own session.
2. **Bring back what matters.** Give the lead agent the result, what changed, any uncertainty and a way to check the source. Leave the long log and the helper’s conversation behind.
3. **Keep the details within reach.** With permission, retrieve the exact lines from that run when someone asks. Don’t fill the conversation with the rest.

Local extraction can also reduce total model input if it avoids sending the log to any model. A second model reading the log can increase total usage. Measure the raw result versus the returned evidence, the complete lead input at the same decision point and the total across all sessions separately. A reduction above 90% on long repetitive output is a target to test, not a guarantee for a whole conversation. [How we’ll test that](docs/tool-output.md).

## Try the sample checks

If you have a copy of this project and Node.js 24, open a terminal in the project folder and run:

```sh
node conformance/verify.mjs
node conformance/run.mjs --self-test
```

The first command checks the sample files. The second checks the test system itself. It should accept the expected answers **and catch deliberately wrong ones**. These checks don’t run a website test, call a model or measure what stays in a live conversation.

## Technical guides

[Context Mode comparison and decision retention test](docs/tool-output.md) · [How Reef stores records](docs/architecture.md) · [What’s next](docs/roadmap.md) · [Latest verification steps](verification/e36-clock/README.md) · [Offline reading guide](docs/index.html)

<details>
<summary>Research results and open questions</summary>

**E3.2a passed independent review for serialized, local v1 use.** The TypeScript reference passed 63 scenarios across 1,304 requests. Completed streams are searchable while other streams remain open. A failed exchange can still block unrelated runs in the same directory. The [E3.4 decision brief](docs/decision.md) explains the options. The results cover synthetic inputs. Live assignment remains disabled.

The [independent E3.4c review](docs/e34c-review.html) accepted the [E3.4b recovery experiment](docs/recovery.md) within its serialized synthetic scope. In 19 cases both fresh processes refused to open the directory. In the remaining case the snapshot had been renamed but the caller received no reply. Explore [the 20 stop points](docs/recovery.html) and [the storage decision](docs/storage.md). Automatic recovery remains disabled.

**[E3.6e independent review](docs/e36e-review.md) · A PASS for E3.6d · B READY WITH PREREQUISITES.** The corrected catalog publishes searchable evidence beyond the calendar date limit without changing logical time. The [E3.6c request for changes](docs/e36c-review.html) still applies to the frozen E3.6a prototype. Keep the original serialized TypeScript v1 control unchanged.

The preferred research direction is a transactional directory catalog with one SQLite database per run. E3.6f consolidates the accepted research baseline. The formal architecture decision comes after integration. [E3.7b implementation remains ON HOLD](docs/e37b-assignment.md).

### How the example maps to a test

An agent runs formatting, tests and a final inventory. The commands exit `0, 7, 0`. A useful handoff identifies the failed test, gives a reviewer a bounded citation to its error stream and keeps the previous failure out of a search scoped to a later healthy run.

Three questions need different answers.

| Question | Evidence |
| --- | --- |
| Did the required work succeed? | The expected command set, outcomes and finalization |
| What was captured? | Original stream parts, covered byte ranges, lengths and digests |
| What can I find right now? | Run-scoped search results with explicit coverage and limits |

</details>

<details>
<summary>Project map, experiments and independent reviews</summary>

### Project map

| Component | Purpose |
| --- | --- |
| [Conformance](conformance/) | Shared evidence protocol, fixtures and runnable controls for independent adapters |
| [Runner guide](conformance/handoff.html) | Reproduction steps, fault controls and the original TypeScript diagnostic |
| [Profile](conformance/profile.json) | Wire version, operation fields, limits and error names |
| [Cases](conformance/cases/) | Requests and literal expected replies for reproduction across languages |
| [E3.2 baseline](docs/e3.md) | The original rebuild failure, earlier pins and E3.1 contract decisions |
| [E3.2a review handoff](docs/publication.md) | Search during capture, interruption results and the next decision |
| [E3.3 review kit](verification/e3.3/index.html) | Independent scenarios, verification procedure, fault controls and scope |
| [Independent review](docs/e33-review.html) | Formal E3.3 verdict, historical comparison and recovery limits |
| [OmO research](docs/e34a-research.html) | E3.4a read-only investigation of storage ownership, metadata and recovery |
| [Interrupted rebuilds](docs/interruptions.html) | Interactive comparison of the six recorded publication interruptions |
| [Recovery explorer](docs/recovery.html) | Inspect the before and after state of 20 interruptions across capture, publication, delivery and expiry |
| [Recovery tests](verification/e3.4b/index.html) | Independent checks, negative controls and the raw evidence needed for a formal review |
| [E3.4c review](docs/e34c-review.html) | Independent reproduction, decisions and measurement limits |
| [E3.5a storage comparison](docs/e35a-comparison.html) | One database, a transactional catalog or explicit recovery records |
| [Storage decision guide](docs/storage.md) | Availability, expiry and historical lookup choices |
| [E3.5b decision and E3.6 results](docs/catalog.md) | The five adopted limits, coordinator observations and cost comparison |
| [E3.6c review record](docs/e36c-review.html) | Independent decisions, verified report identity, high-tick failure and evidence limits |
| [E3.6d correction](docs/e36d-assignment.md) | Original scope and independent re-review criteria for I-01/V-01 |
| [E3.6e acceptance record](docs/e36e-review.md) | Corrected identities, independent findings, remaining conditions and verification |
| [E3.7b assignment](docs/e37b-assignment.md) | Prerequisites, owner authorization and held implementation scope |
| [Catalog experiment](experiments/e3.6a/) | OmO’s isolated worker, catalog and run transactions, fault tests and interruption controls |
| [E3.6b test kit](verification/e3.6b/index.html) | Frozen schedules, independent observations and portable verification commands |
| [Recovery experiment](experiments/e3.4b/) | OmO’s isolated worker and interruption schedules |
| [Stored-state observer](experiments/e3.4b-observer/) | Coordinator checks for acknowledged requests, raw observations and metadata cost |
| [Review and design decision](docs/decision.md) | Independent verdict, ownership of stored evidence and options for recovering an interrupted operation |
| [Contract proposal](proposals/e3.1/index.html) | E3.1 examples, v1 clarifications and an optional profile for dense identifiers |
| [TypeScript adapter](adapters/typescript/) | E3.2a entry point and mapping between stdio and the pinned engine |
| [Candidate observations](verification/publication/observations/) | Results, comparison with the [baseline](verification/e3/observations/) and direct store observations |
| [Independent spot checks](verification/e3/spot.py) | Standard-library Python client for additional v1 examples over stdio |
| [TypeScript research candidate](typescript/) | Current engine, upstream notices, fixtures and regression tests |
| [Storage experiment](experiments/e2.4/) | E2.4 disposable layout comparison with paired measurements |
| [Recorded observations](experiments/observations/) | Pinned results and independent checks for both stages |
| [Architecture](docs/architecture.md) | Capture, custody, exact citations, lifecycle and responsibilities |
| [Roadmap](docs/roadmap.md) | Corrective tests, storage comparison and future Rust work |

</details>

<details>
<summary>Test an adapter or reproduce earlier experiments</summary>

### Run the checks

After the [sample checks](#try-the-sample-checks), run the same cases against a separate adapter to measure backend conformance. See the [evidence contract](conformance/contract.html) for the expected behavior.

The frozen suite has **32 scenarios** and **13 fault controls**. To evaluate another implementation, substitute its entry point in one of these examples.

```sh
node conformance/run.mjs --node ./path/to/adapter.mjs
node conformance/run.mjs -- ./path/to/compiled-adapter
```

The adapter paths above are examples. The runner sends newline-delimited JSON over standard input and checks each response on standard output. Keep diagnostics on standard error.

### Reproduce E3

Use a short checkout path, Node 24.15 or later in the 24 series, Python 3.10 or newer and a populated npm cache. The adapter checks the [compiled engine digest](verification/publication/pin.json) at startup. In PowerShell from the repository root, run the following commands.

```powershell
Push-Location typescript
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
node build.mjs
Pop-Location
node typescript/node_modules/typescript/bin/tsc --noEmit -p adapters/typescript
node --test verification/e32a/engine.test.mjs verification/e32a/wire.test.mjs
python -B verification/e3/replay.py
node verification/e3.3/verify.mjs
node verification/e3.3/run.mjs --calibrate --node conformance/control.mjs
node verification/e3.3/run.mjs --node adapters/typescript/main.ts
```

These commands returned exit 0 on the candidate. The Python replay runs both v1 suites, controls, backend checks and six interruption trials. It prints a fresh results directory and writes `summary.json` there. The optional `dense-all` handshake returns unsupported. The last three commands check the separate E3.3 kit, calibrate its checker and run the strict challenges. The [review handoff](docs/publication.md) explains the limits of these results.

### Reproduce E2.3 and E2.4

For the historical E2.3 and E2.4 comparison, use a separate export of `d162ef4` from `research/e3-contract-adapter`. The current branch changes the engine and updates two direct engine tests. The frozen v1 suite is unchanged. The optional suite diagnostic has its own historical E2 pin.

Use PowerShell 7, Node 24 with SQLite FTS5 and dbstat, Git Bash on Windows and a populated npm cache. Run these commands at the repository root. Each verification needs a fresh result directory.

```powershell
pwsh -NoProfile -File experiments/checks/verify-candidate.ps1 -Engine ./typescript -Destination ./results/e23-check
pwsh -NoProfile -File experiments/replay.ps1
```

The first command also works on this branch to test the new engine. It rebuilds offline and checks 12 research scenarios, six corrective tests, 19 targeted behaviors and six density cases. The second belongs to the historic storage experiment. It stages a clean copy, generates synthetic inputs and compares the two layouts over 16 fresh stores. Large temporary databases remain in the results directory. Use a short checkout path on Windows to avoid SQLite path limits.

The [two interface observations](experiments/observations/interface.json) cover a Unicode-adjacent identifier and a readable prefix without a seal. The [command-only example](experiments/observations/receipt-first.json) demonstrates a closed successful command whose streams are missing. The [roadmap](docs/roadmap.md) separates these direct engine observations from adapter results.

The research files include the [source pin](typescript/source-pin.json), [upstream license](typescript/upstream/LICENSE) and [modification notice](typescript/NOTICE.txt). Preserve the original upstream bytes and attribution.

</details>

<details>
<summary>How Reef shares records and where the code comes from</summary>

### Integration boundaries

[Reef Polyp](https://github.com/cnidrs/reef-polyp) owns the intended session, access checks and context assembly. [Reef Colony](https://github.com/cnidrs/reef-colony) owns assignments and their authoritative outcomes. Calyx supplies identity and approved profile information. A search hit can locate a source. A current authorization decision is still required before releasing its bytes.

**Private memory** is an independent design responsibility. Context retains run evidence; memory retains permitted experience with correction and deletion rules of its own. Capturing a tool result does not create a memory. The [architecture review](https://github.com/cnidrs/reef/blob/main/docs/architecture/README.md) will examine storage and recovery. No `reef-memory` service is required here.

### Research lineage

The TypeScript research path evaluates selected [Context Mode 2.2.17 sources](https://github.com/mksglu/context-mode/tree/32e8e36b2e3e3384262e65ee8710a162f15da0bf). The contract suite is independently developed. A future Rust implementation should run the same cases before any performance comparison.

</details>
