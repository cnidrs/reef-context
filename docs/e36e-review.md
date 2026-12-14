# E3.6e · Independent reacceptance of E3.6d

**A · PASS for the identified E3.6d candidate only. B · READY WITH PREREQUISITES for the E3.7b research decision.** This is a reconciliation of the independent report dated 13 December 2026, not a new review. [E3.6c](e36c-review.md) still records REQUEST CHANGES for E3.6a at `4b76b61dafbc0bda2dfa64f9f74a6c2d18ddddeb`. Neither that commit nor the serialized reference contains the accepted fix.

## What passed

The [corrected worker](../experiments/e3.6d/main.mjs) published generation 2 at tick 8,640,000,000,000,001. Both original workers failed there. After restart the corrected worker returned the original bytes and citation at generation 2 without replay. The [publication helper](../typescript/publication-time.ts) limits only the ISO display. It restores exact numeric creation and access ticks inside the existing transaction. The independent reviewer made the update affect zero rows: publication failed, the prior index survived and the earlier catalog retirement and clock change stood.

I-01 is closed on this candidate. V-01 is closed **only with the separate clock regression**: agreement with the reference alone cannot detect a shared defect. Independent expectations covered 0, 1, both sides of the date boundary, repeated publication at the last live tick and permanent expiry at 9,007,199,254,740,991. Maximum time permits no live lease.

| Independent observations | Result |
| --- | --- |
| Offline reconstruction | Two builds matched the engine, entry and modified in-memory module. |
| Public suites per layout | 63/63 scenarios, 1,304 requests, 46/46 available wire hashes. |
| Recovery | 28/28 corrected schedules, including seven shared with the reference. 66 starts and exits, 108 selected views. The 1,424 requests produced 1,398 replies, 13 deliberate stops and 13 classified refusals. |
| Additional checks | 40/40 builder boundary replies, three direct engine tests, 17 builder fault controls, 12 positive and 55 negative calibration controls. Nine separate reviewer fixtures recorded 155 requests, 147 frames and 23 exits. |

The reviewer reproduced the [original storage totals](catalog-results.html): 5,122,625 → 5,546,020 closed bytes at 32 scopes (+8.27%). All 30 layout records across four datasets matched except timings. Launch through first read changed by +8.762 ms in the builder run and −18.610 ms in reacceptance (differences of medians). Five pairs per size on one synthetic Windows host cannot rank implementations. Ordinary ticks do not measure the extra high-tick update.

## Evidence identities

The candidate is identified by file hashes, not by the later integration commit. The original archives, machine-specific logs and disposable stores stay outside the repository. Verify externally supplied ZIP hashes before using the reports.

| Artifact | SHA-256 |
| --- | --- |
| `reef-context-E36d-builder.zip` | `0f4aa9cab3794e0379e309c97b5da23e3bed7819a571b50da261f1fa6db5e664` |
| `reef-context-E36e-review.zip` | `b2c800f6c0d7acba54e9e804e9e18aef7e7899d29004e1965433373479609e9a` |
| `review/SHA256SUMS` (107 payloads) | `e8f300a31acdd15a35eb146d6c831928ba707be7beeacd07490b2ba4164c43b2` |
| [Candidate inventory](../verification/e36-clock/candidate.sha256) (23 files) | `654fd2ab70e9d29652c7cc9be57e38b35247ad74588654203c2a44b4b9b42f97` |
| Corrected engine | `7001af131749eac9f06b24392e4400416273e7a90b5191925c0129d2d5db63cb` |
| Worker entry | `6b1099b9e6d3f9a354417963fc75fdd890be84e249dc626899ab58f470294b37` |
| [Recovery manifest](../verification/e3.6d/manifest.sha256) | `589243f906df25d71d85a237156fdaed061d1c9d48a8a60663d3fff5f1aed6d6` |
| [Independent expectations](../verification/e36-clock/EXPECTED.md) | `2efe39db38c98af7132070b522cc91b9a7c19e5de95923dfaa7dfe8301621edd` |

## Remaining conditions

The [E3.7b register](e37b-assignment.md) records the remaining coordination work. E3.6f preserves the tested baseline; it does not select a production layout or authorize implementation. After merge, document the ownership rules, alternatives, costs and rollback path on a separate branch. Seek explicit owner review and authorization before implementation.

Retain the supplemental store and ASCII checks (V-02), externally pinned results and live checks (V-03), real duplicate-header control (V-04), explicit comparison assertions (V-05), and separate measurement denominators (D-01). The inherited broad exception handler recorded an injected exception as a failure; its diagnostic detail remains limited. Full lint certification, concurrent writers, power loss, real permissions, physical reclamation and delivery guarantees are outside this acceptance.

[Integrated verification](../verification/e36-clock/README.md) · [Roadmap](roadmap.md)
