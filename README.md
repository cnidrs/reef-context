# reef-context

A local evidence engine for [Reef](https://github.com/cnidrs/reef). Recover the original output of an engineering run, follow a search result back to exact bytes and tell which results are incomplete.

[Dark reading copy](docs/index.html) · [Architecture](docs/architecture.md) · [Roadmap](docs/roadmap.md) · [Evidence contract](conformance/contract.html)

**Research stage.** The independent suite is a proposed compatibility target for TypeScript and Rust. The current experiments use synthetic data. No live assignment or production access is enabled.

## Why it exists

An agent runs formatting, tests and a final inventory. The commands exit `0, 7, 0`. A useful handoff identifies the failed test, gives a reviewer a bounded citation to its error stream and keeps the previous failure out of a search scoped to a later healthy run.

Three questions need different answers.

| Question | Evidence |
| --- | --- |
| Did the required work succeed? | The expected command set, outcomes and finalization |
| What was captured? | Original stream parts, covered byte ranges, lengths and digests |
| What can I find right now? | Run-scoped search results with explicit coverage and limits |

## Project map

| Component | Purpose |
| --- | --- |
| [Conformance](conformance/) | Shared evidence protocol, fixtures and runnable controls for independent adapters |
| [Runner guide](conformance/handoff.html) | Reproduction steps, fault controls and the original TypeScript diagnostic |
| [Profile](conformance/profile.json) | Wire version, operation fields, limits and error names |
| [Cases](conformance/cases/) | Requests and literal expected replies for reproduction across languages |
| [Architecture](docs/architecture.md) | Capture, custody, exact citations, lifecycle and responsibilities |
| [Roadmap](docs/roadmap.md) | Corrective tests, storage comparison and future Rust work |

## Run the checks

From the repository root, use Node.js 24 to run the independent test harness.

```sh
node conformance/verify.mjs
node conformance/run.mjs --self-test
```

The control uses synthetic data. A successful self-test shows that the harness accepts the expected replies and detects deliberately incorrect ones. Run the same cases against a separate adapter to measure backend conformance.

The frozen suite has **32 scenarios** and **13 fault controls**. The [open decisions](docs/roadmap.md) cover differences between the proposal and the TypeScript research candidate.

```sh
node conformance/run.mjs --node ./path/to/adapter.mjs
node conformance/run.mjs -- ./path/to/compiled-adapter
```

The adapter paths above are examples. The runner sends newline-delimited JSON over standard input and checks each response on standard output. Keep diagnostics on standard error.

## Integration boundaries

[Reef Polyp](https://github.com/cnidrs/reef-polyp) owns the intended session, access checks and context assembly. [Reef Colony](https://github.com/cnidrs/reef-colony) owns assignments and their authoritative outcomes. Calyx supplies identity and approved profile information. A search hit can locate a source. A current authorization decision is still required before releasing its bytes.

The name **reef-memory** is reserved for future work. Its implementation is deferred.

## Research lineage

The TypeScript research path evaluates selected [Context Mode 2.2.17 sources](https://github.com/mksglu/context-mode/tree/32e8e36b2e3e3384262e65ee8710a162f15da0bf). The contract suite is independently developed. A future Rust implementation should run the same cases before any performance comparison.
