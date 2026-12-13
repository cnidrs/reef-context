# reef-context

A local evidence engine for [Reef](https://github.com/cnidrs/reef). Recover the original output of an engineering run, follow a search result back to exact bytes and tell which results are incomplete.

[Dark reading copy](docs/index.html) · [Architecture](docs/architecture.md) · [Roadmap](docs/roadmap.md) · [Evidence contract](conformance/contract.html)

**Research stage.** Two parallel tracks are under way. E3.1 reconciles the evidence contract and E3.2 connects the real TypeScript engine to the frozen v1 runner. Both use synthetic data. No live assignment or production access is enabled.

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
| [E3 engineering handoff](docs/e3.md) | Scope, version pins, independent verification and unresolved decisions |
| [Independent spot checks](verification/e3/spot.py) | Standard-library Python client for additional v1 examples over stdio |
| [TypeScript research candidate](typescript/) | E2.3 source, upstream notices, fixtures and original replay |
| [Storage experiment](experiments/e2.4/) | E2.4 disposable layout comparison with paired measurements |
| [Recorded observations](experiments/observations/) | Pinned results and independent checks for both stages |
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

## Reproduce this research branch

The TypeScript candidate exposes a local JavaScript API. It does not yet implement the complete wire contract. The optional suite diagnostic pins the historical E2 bundle. Never substitute a different bundle for its historical pin.

Use PowerShell 7, Node 24 with SQLite FTS5 and dbstat, Git Bash on Windows and a populated npm cache. Run these commands at the repository root. Each verification needs a fresh result directory.

```powershell
pwsh -NoProfile -File experiments/checks/verify-candidate.ps1 -Engine ./typescript -Destination ./results/e23-check
pwsh -NoProfile -File experiments/replay.ps1
```

The first command rebuilds the candidate offline and checks the original 12 research scenarios, six corrective tests, 19 targeted behaviors and six density cases. The second stages a clean copy, generates synthetic inputs and compares the two layouts over 16 fresh stores. Inspect the reported result directory for the exact observations. Large temporary databases are left there for inspection. Use a short checkout path on Windows. The deeply nested replay path used in one trial produced a SQLite file-open error. The default project path succeeded.

The [two interface observations](experiments/observations/interface.json) cover a Unicode-adjacent identifier and a readable prefix without a seal. The [command-only example](experiments/observations/receipt-first.json) demonstrates a closed successful command whose streams are missing. The roadmap records these differences from the independent proposal.

The research files include the [source pin](typescript/source-pin.json), [upstream license](typescript/upstream/LICENSE) and [modification notice](typescript/NOTICE.txt). Preserve the original upstream bytes and attribution.

## Integration boundaries

[Reef Polyp](https://github.com/cnidrs/reef-polyp) owns the intended session, access checks and context assembly. [Reef Colony](https://github.com/cnidrs/reef-colony) owns assignments and their authoritative outcomes. Calyx supplies identity and approved profile information. A search hit can locate a source. A current authorization decision is still required before releasing its bytes.

The name **reef-memory** is reserved for future work. Its implementation is deferred.

## Research lineage

The TypeScript research path evaluates selected [Context Mode 2.2.17 sources](https://github.com/mksglu/context-mode/tree/32e8e36b2e3e3384262e65ee8710a162f15da0bf). The contract suite is independently developed. A future Rust implementation should run the same cases before any performance comparison.
