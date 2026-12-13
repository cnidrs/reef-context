# Publishing search results during capture

[Project guide](../README.md) · [Dark reading copy](index.html#publication) · [Previous E3 results](e3.md)

## The decision under review

Can a reviewer trust the results for finished streams while another stream is still being captured? The E3.2a candidate must make a sealed source searchable, preserve the other stream’s original bytes, and state which sources are missing from the search. The E3.3 reviewer prepares additional tests on a separate export of `d162ef4` before seeing the candidate.

## Reading a result

Consider a log with completed stdout and an unfinished stderr. A command may already have exited. A successful search does not settle the command outcome. A successful exit does not guarantee that stderr has finished arriving.

| Event | What a v1 reader may conclude |
| --- | --- |
| Rebuild while stdout is sealed and stderr is open | The new generation is ready. It can cite stdout. A search is partial and must identify open stderr. |
| Rebuild with every source open | The generation advances. A valid search reports partial coverage even if it returns zero hits. |
| Retry an identical part or reject a conflicting write | The existing generation and readiness remain valid. |
| Accept a new part or a new seal | The index is pending. The generation number stays unchanged until the next successful rebuild. |
| Rebuild after the last seal | Eligible streams are searchable together. Earlier preview tickets cannot release bytes. A stable reference may be validated again. |

## Interruption experiment

The [outside observer](../verification/publication/cuts.py) starts a real adapter in a disposable directory. A [test-only Node preload](../verification/publication/pause.mjs) pauses the writer just before or just after the SQLite commit of generation 2. It records the proposed generation, transaction state and indexed codes. The production source has no pause switch.

An independent SQLite connection checks the visible generation, code references, original parts and seals before and after forced writer exit. The observer checks that no reply was returned, then starts two fresh adapter processes without instrumentation. It verifies the exact refusal reason and rechecks both stores. Only the designated barrier counts as an interruption. A startup error or a missed pause fails the test.

The original E3.2 build supports the sealed-only calibration. The outside reader saw generation 1 before commit and generation 2 after commit. In both cases the last acknowledged adapter metadata still showed generation 1 and the in-flight marker remained. Both fresh adapter processes refused service on each trial.

## What the result means

SQLite can retain a consistent prior or new generation after process loss. The adapter records metadata separately in `wire.json` and tracks an unfinished exchange in `wire.next`. A surviving marker can block the entire directory. Keep the evidence and investigate the interrupted operation. Deleting the marker would discard the warning without establishing which operation completed.

The fixture uses an isolated, cooperating writer, explicit time, local SQLite and synthetic inputs. A forced process stop does not establish power-loss durability. Reader observations do not establish safe competing writers. Recovery across the two stores, live task admission and external permissions remain separate design questions.
