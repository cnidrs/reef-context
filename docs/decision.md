# Evidence ownership and recovery

[Project guide](../README.md) · [Dark reading copy](index.html#decision) · [Roadmap](roadmap.md)

## Decisions under review

The frozen candidate is `6f8fbb692b70dd31758f560f14cf1c41d9af20f8`. On 13 December 2026 the E3.3 reviewer and OmO received separate exports of that revision. The implementation, original tests and recorded results stay frozen while the documentation evolves.

| Question | Decision owner | Evidence needed |
| --- | --- | --- |
| Does E3.2a conform within the serialized, synthetic v1 scope? | Independent E3.3 reviewer | Fresh build, sealed challenges, controls and review of the two revised native expectations |
| What can a new reader establish after an interrupted request? | E3.4a design investigation | Actual transaction order, saved observations and limits of reconstruction |
| Which change, if any, should be made next? | Project owner following review | Smallest discriminating experiment, measurable criteria and rollback |

The [publication handoff](publication.md) records what the orchestrator reproduced. Independent review is in progress. Contract ratification, production recovery, a storage migration, the Rust comparison and memory integration are outside this decision.
