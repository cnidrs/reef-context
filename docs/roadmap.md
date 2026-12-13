# Research roadmap

[Project guide](../README.md) · [Architecture](architecture.md) · [Dark reading copy](index.html#roadmap)

## What is decided

**reef-context** is a dedicated evidence project. It has a shared specification, a TypeScript research path and a planned Rust comparison. Polyp remains the proposed integration owner. **reef-memory** is the reserved name for a separate future effort. No memory implementation is part of this project.

| Stage | Question | Evidence required |
| --- | --- | --- |
| E0 · Original contract | What should a local capture preserve? | Synthetic run, fault and retrieval cases |
| E1 · Upstream baseline | Where can we reuse Context Mode? | Pinned source and a byte-for-byte comparison |
| E2 · TypeScript reference | Can the engine retain originals and build a separate search view? | Reproducible offline build and independent checks |
| E2.3 · Corrections | Can a restart, partial command or dense log mislead a caller? | Reproduction on the baseline, corrected behavior on a separate build |
| E2.4 · Storage | What does repeated citation metadata cost? | Paired writes, reads and page counts with identical evidence |
| E3.0 · Frozen | Can adapters be judged through one interface? | The v1 control passed 32 scenarios and the runner detected 13 deliberate faults. |
| E3.1 · Proposed | Which differences require a contract revision? | Separate v1 clarifications and optional version 2 density rules. Both control profiles passed 17 scenarios each. Ratification is pending. |
| E3.2 · Historical baseline | Can a thin adapter use the real TypeScript engine? | 31/32 frozen scenarios and 15/17 extra v1 scenarios passed. Each first mismatch occurred on a rebuild with open evidence. |
| E3.2a · Accepted within v1 | Can the engine publish sealed sources while another stream is open? | 32/32 frozen and 17/17 supplemental scenarios passed, including all 23 previously unreached requests. Six process interruptions confirmed the observed SQLite boundary. |
| E3.3 · Review complete | Can a separate reviewer reproduce and challenge the adapter? | 14/14 additional scenarios passed. The reviewer accepted the two historical test revisions and reproduced the directory-wide recovery limitation on both builds. |
| E3.4a · Investigation complete | Which facts need to survive writer loss, and who should own them? | OmO identified duplicated metadata, facts the engine cannot reconstruct and expiry effects that cross run databases. |
| E3.4b · Reproduced | Which facts can be recovered from committed evidence alone? | The builder and coordinator reproduced the same 20 forced stops. The [recovery report](recovery.md) also covers 1,046 stored-state comparisons and 15 paired cost trials. |
| E3.4c · Accepted within scope | Do the observations support the stated recovery limits? | The [independent review](e34c-review.html) reproduced 20 interruptions and 1,046 acknowledged exchanges. The report supports an architecture decision under the tested conditions. |
| E3.5a · Comparison complete | Where should state changes commit together? | [OmO’s comparison](e35a-comparison.html) identified when a catalog is worth testing. E3.6 supplies the first prototype measurements. |
| E3.5b · Accepted | Which guarantee justifies a prototype? | [Five owner decisions](catalog.md) authorize an isolated catalog experiment and preserve the current control. |
| E3.6a · Built, awaiting review | Can a healthy run still serve evidence? | [OmO’s adapter](../experiments/e3.6a/) uses a directory catalog and separate run databases. It matched the control across 63 scenarios. The reference remains unchanged. |
| E3.6b · Tests frozen | Can tests distinguish useful availability from unsafe reopening? | [Independent Codex](../verification/e3.6b/index.html) prepared the checks without seeing the build. The coordinator reproduced all 28 schedules against the prototype and all seven shared schedules against the control. |
| E3.6c · Pending | Is the prototype credible within scope? | Independently rebuild, verify where each test actually interrupts execution, inspect the recorded rows and compare [costs and limitations](catalog.md). |
| E4 · Rust comparison | Which implementation best fits a supervised local worker? | A Rust adapter, equivalent outcomes, controlled measurements |
| Later · Polyp | Can the actual worker enforce the same guarantees? | Independently observed ownership, revocation, shutdown and recovery |

**Next step.** Ask an independent reviewer to reproduce E3.6 from the frozen source and kit, then decide whether the availability gain justifies the extra storage and transaction boundaries. Preserve the serialized v1 reference, one cooperating writer and refusal on shared uncertainty. Production migration, Polyp integration and live assignment remain outside the experiment.

## Baseline

The initial Windows research package used 20 synthetic captures totaling 4,623,768 bytes. Its first closed store occupied 18,051,072 bytes. The independent reviewer reproduced all 12 supplied research scenarios. All 22 returned citations were byte-exact on an independent sample, while 7 of 8 search expectations were satisfied. A skipped mixed-binary source accounted for the remaining expectation.

At equal sizes of 1 MiB, the original profiling run produced closed stores of 4,571,136 bytes on repetitive text and 12,017,664 bytes on varied logs. Identifiers and citations accounted for 53.2% of the varied store. Those numbers describe synthetic workloads on one host. They motivate the storage experiment, and do not promise production costs.

## Acceptance before integration

- Interrupt a planned slot after an earlier successful exit. Reopen and distinguish missing execution evidence from missing capture bytes. Preserve known failures.
- Exercise 65,535, 65,536 and 65,537 identifier occurrences. Check repeated and distinct codes, exact raw recovery and an unrelated searchable stream. A known coverage limit must be observable.
- Prepare a result, withdraw access, regrant and attempt to use the old preview. Include concurrent handles and equal bytes in distinct runs.
- Put a word across a chunk boundary. Distinguish a missing ranked suggestion from a verified literal miss. Preserve offsets across CRLF and UTF-8.
- Keep the storage variant separate. Check every mapped citation and exact token against original bytes before comparing latency or size.

## From the E2.3 API to the E3.1 proposal

These observations describe the direct E2.3 API. The E3.2 adapter translates several of them to v1 semantics. The [independent proposal](../proposals/e3.1/index.html) keeps frozen v1 intact and asks for a separate opt-in profile for full identifier coverage. Support for that profile is still undecided.

| Topic | Version 1 proposal | TypeScript research behavior | Recommendation |
| --- | --- | --- | --- |
| High identifier density | Exclude a source from code search at 65,537 occurrences, with a visible reason. Keep literal search available. | The corrective experiment preserves all occurrences through that boundary. | Add a separately declared full-coverage profile and test exact counts and bounded pages. Do not penalize an engine for indexing more when the caller requested full coverage. |
| Successful execution with missing capture | A closed set of successful required exits passes the workload. Evidence remains incomplete. | The corrective experiment withholds a pass until both required streams are sealed. | Keep execution and capture independent. Require both when a consumer needs a fully evidenced success. |
| Exact code boundaries | A non-ASCII neighbor terminates an ASCII code. | In the independent grammar case, the engine found the standalone code but missed the one next to a Unicode letter and reported exhaustive coverage. | Agree on one grammar and test offsets before allowing an exhaustive claim. |
| Interrupted capture | Report the digest of the accepted prefix alongside its open state. | The prefix was readable after reopening, with a null digest. | Expose a verified prefix digest separately from the final seal. |
| Lifetime and ownership | The wire contract observes permissions through handles, leases and preview tickets. | The local experiment limits each scope to a single active handle in a cooperating JavaScript environment. | A production adapter needs an external owner for process-level exclusion and revocation. |

The adapter demonstrated separate execution and capture outcomes, byte-accurate prefix digests, Unicode delimiters and v1 density exclusions in targeted tests. It explicitly declines the proposed `dense-all` profile. Process-level ownership and cross-store crash recovery remain open.

## Storage findings

The separate E2.4 experiment moved repeated stream names and digests from each citation into a per-source mapping. The builder and a separate replay each ran four paired trials per corpus on fresh stores. Both reproduced the same closed sizes and matching evidence for 39,670 reference spans and 26 search probes across the two corpora.

| Synthetic workload | Original layout | Mapped layout | Closed file reduction |
| --- | ---: | ---: | ---: |
| 20 baseline captures | 18,051,072 B | 17,956,864 B | 0.52% |
| 1 MiB of varied logs | 12,017,664 B | 9,084,928 B | 24.40% |

The mapped layout reduced median varied-log indexing time in these trials. Warm search was slightly slower on those logs. Evaluate additional workloads and retrieval latency before considering a migration. The variant remains isolated from the corrective build.

## Fair TypeScript and Rust comparison

1. Fix the contract version and seal a holdout set. Run positive cases and deliberately faulty controls. A test double validates the runner, while a real adapter must earn its own result.
2. Use independent stores, an identical command plan, source order, clock, query schedule, part sizes and output limits. Compare exact bytes and statuses. Define any ranking tolerance in advance.
3. Match SQLite version, tokenizer, schema, transaction boundaries, operating system and filesystem in the parity experiment. Evaluate changes to the database design separately.
4. Alternate fresh processes and record cold start, ingestion, indexing, lookup, exact reads, reindexing and shutdown. Measure peak process memory, journal size, peak disk use and file sizes after closing and retiring a run.
5. Keep raw trials and failed runs visible. Choose a default only after comparing correctness, operational cost and the maintenance burden.
