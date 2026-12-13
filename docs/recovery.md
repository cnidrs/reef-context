# Recovery after an interrupted exchange

[Dark reading copy](index.html#recovery)

**E3.4b is in progress.** Can an operator distinguish a committed native change, an updated adapter snapshot and a reply seen by the caller? All three can happen at different points. Treat an incomplete exchange as unresolved.

## Work split

| Evidence | Owner | Method |
| --- | --- | --- |
| Acknowledged state | Coordinator | Compare the stored facts after 761 frozen and 285 supplemental v1 requests. |
| Interrupted state | OmO | Pause the adapter at named boundaries. Observe the process, the SQLite commits, the files and two fresh starts. |
| Independent checks | Codex reviewer | Develop the checker and negative controls on a separate export before seeing the experiment. |
| Cost | Coordinator | Measure bytes, flushes, renames, native reads and latency at increasing scope counts. |

All copies start from `8224a24`, with the same executable sources as the accepted `6f8fbb6`. The [experiment brief](decision.md) defines the stop conditions. Use disposable synthetic stores only. Preserve ambiguous markers and withhold automatic recovery, migration and deployment pending a separate decision.
