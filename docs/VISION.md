# ORDAXIS — Vision, Scope and Current Limits

This is the single canonical statement of product positioning, verified scope
and limitations. README, ACCEPTANCE and USABILITY link here instead of
duplicating claims.

## V5.4.2 positioning

ORDAXIS is a general-purpose visual programming language whose winning strategy
is immediate “idea = algorithm” translation through intuitive graph editing,
simplifying creation, maintenance and large-scale refactoring, and lowering the
barrier from years-long text rewrites to rapid graph-and-test cycles. It also
serves as a social-good initiative for people with bipolar disorder, reducing
cognitive/interaction burden and supporting interrupted work.

## Verified today (traceable to automated checks)

* Graph-native authoring, exact unification checker, explicit CFG machine,
  progressive L0–L3 observability, self-representation and live self-modification.
* Project-wide refactoring/search/diff/rename/component-resync across workspace,
  API, MCP and CLI with atomic multi-program commit and call-site impact.
* Layout fast path + spatial routing + A* fallback; content-hash cache; L0
  six-column wrapping; spatial drawing/overview checkers. The scale acceptance
  check measures 1,000-icon layout, 10,000-icon layout + drawing check, and
  1,000-unit wrapped overview under explicit latency budgets (see `verify.ts`).
* Inter-process store locking with owner/PID liveness (no busy spin, no
  age-based theft), recovery-journal atomic multi-program/import commits,
  immutable API/store boundaries including derived checks/layouts, file
  permission tightening, CSP/frame headers, SSE heartbeat, and real program
  deletion (`graph.delete`, CLI, MCP, workspace, optional trash).
* Node.js **26** baseline with runtime metadata (`system.info.runtime`), Unicode
  golden tests, pinned CI toolchain and deterministic Debian packaging.
* Calm mode, Focus, Aa, notes/resume, interruption-safe active-time budget,
  visual optimizer and refactoring actions, no timers/streaks pressure.

## Not yet claimed / limits

* No completed bipolar-participant study or comparative text-vs-visual
  productivity study; target-user outcome data is **insufficient**. See
  `docs/USABILITY_STUDY.md` for protocol.
* Multi-program scale is a synchronous local JSON store; repositories with tens
  of thousands of programs still need virtualized indexing and worker isolation.
* An earlier search-engine demo was withdrawn from the product after a failed
  delivery/acceptance review; search is a separate workstream and is not claimed
  as an ORDAXIS deliverable.
* A single long-running graph can still occupy the single Node process up to the
  active-time budget; Stop is observed between HTTP step chunks.
* “Large-scale rewrite in a single day” remains a vision to validate on
  representative benchmark projects, not a guaranteed outcome.
