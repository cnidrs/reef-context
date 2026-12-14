# Independent oracle · frozen before inspection of builder assertions

Authority: frozen evidence/1 contract §§1–6, profile.json, five E3.5b limits.
Neither layout is the oracle. Synthetic commands never execute. Compare entire
correlated objects, require exactly one LF reply per ordinary request, check exit
and diagnostics separately. Report EOF as missing delivery, never as success.

* L = 8640000000000000; M = 9007199254740991. For a fresh required compile/out
  run seal K7 at 1 (length 2, SHA-256 independently computed over bytes).
  With until = expires = M, expect rebuild(L) → generation 1, rebuild(L+1) →
  generation 2. Losing the latter reply is a failure even if both layouts agree.
  Reopen without another rebuild. A prior handle is denied; attach a new one.
  Require ready generation 2, unchanged plan, null outcome, unknown workload,
  closed false, sealed evidence; read K7, code K7 complete, not limited, no skips,
  sole hit at [0,2) bound to full scope, slot 0, out, original digest.
  Preview ticket equals request ID; release exact read once, reuse → preview.
  On original failure inspect generation 1 instead, never count it as success.
* Additional sequence: publish nonempty ASCII at 0, 1, L−1, L, L+1, M−1
  (also allow repeats); count successes from zero. Include a nonzero offset.
  A lease ending exactly at t is invalid at t. Reject a lower tick as clock.
  At L+1 retire two due scopes even on domain rejection; prove another run
  remains usable. At M no valid lease is possible: sweep all remaining scopes,
  reject access as retired before handle checks, persist across restart. Check
  full directory ticks, identities and cleanup obligations independent of replies.
* Display strings are not wire authority. Preserve ordinary displays, require
  exact numeric ticks where stored. No Date or wall-clock conversion in oracle.
* Change ASCII by sealing a second pipe after generation 1. The accepted seal
  sets pending; the old committed native rows remain until replacement. While
  held before commit, after precommit loss and after post-mutation rollback,
  require old rows and generation 1 pending; after commit require both sources'
  rows, spans and ready generation 2. Directory tick and complete due set must
  survive local rollback. No automatic retry, delivery inference or grant reuse.
