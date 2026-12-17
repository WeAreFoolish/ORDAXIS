# ORDAXIS — Vision, Scope and Current Limits

This is the single canonical statement of product positioning, verified scope,
design rationale, target-user evidence status and limitations. README,
ACCEPTANCE and ONBOARDING link here instead of duplicating claims.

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
  API, MCP and CLI with atomic multi-program commit and call-site impact; real
  program deletion (`graph.delete`, CLI, MCP, workspace, optional trash).
* Layout spatial index, content-hash cache, L0 wrapping, spatial drawing/overview
  checkers; scale acceptance measures 1,000-icon/10,000-icon layouts and
  1,000-unit wrapped overview under latency budgets.
* Inter-process store locking with owner/PID liveness (no busy-spin, no
  age-based theft), phase-aware recovery-journal transactions (preparing →
  apply → durable committed marker → cleanup; recovery rolls back preparing
  and rolls forward committed; rename/delete/import use the same journal),
  immutable API/store boundaries including derived checks/layouts, 0700/0600
  permissions, CSP/frame headers, SSE heartbeat/backpressure. Crash-phase
  probes are covered in `tests/core.test.ts` and `verify.ts`.
* Switchable workspace themes: **Minimal** (default warm paper), **Dark geek**
  (deep slate + cyan accents), **Follow system** (OS light/dark preference) and
  **High contrast**; persisted in the session. Applied from authoritative MDN
  references for CSS `color-scheme`, `light-dark()` and `prefers-color-scheme`,
  then verified live in Chromium 156 via CDP media emulation + UI smoke:
  <https://developer.mozilla.org/en-US/docs/Web/CSS/color-scheme>,
  <https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/light-dark>,
  <https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme>.
* Two supported installation methods only: the curl installer and the
  precompiled Debian x86_64 binary (Node 26 Single Executable Application built
  by `scripts/build-release.sh`; self-extracting runtime with a SHA-256-verified
  cache). Published at `https://github.com/WeAreFoolish/ORDAXIS`; the installer
  verifies SHA256SUMS case-insensitively and fails closed. No Node.js is
  required for the binary. `launch` retries nearby ports 7788–7817 when 7787 is
  occupied; `serve` reports a clean error. Release builds are stripped,
  deterministic, checked twice by `verify.ts`, and pinned by SHA-256/build id
  in `release.json`; embedded Node/V8/ICU/OpenSSL notices are in
  `THIRD_PARTY_NOTICES.md`. `--uninstall` removes the runtime and cache while
  keeping project data.
* Node.js **26** baseline for source development with runtime metadata, Unicode
  golden tests, pinned CI toolchain/lockfile and contract/docs gates.
* Calm mode, Focus, Aa, notes/resume, interruption-safe active-time budget,
  visual optimizer/refactoring actions, no timers/streaks pressure.

## Design rationale for the bipolar-friendly mission

ORDAXIS treats resumability, low interaction load and one clear next action as
requirements (characteristic 10), not polish. People with bipolar disorder can
experience shifts in energy, concentration and working memory; a tool that
assumes uninterrupted sessions or returns the user to a wall of technical detail
adds friction.

1. **One visible next action.** Opens at L1 with **Next step** primary;
   diagnostics are translated into plain language first.
2. **Small segments are first-class.** One icon is one step; 25-step/Finish are
   optional; no timer, streak, score or notification pressure. Idle time is
   never charged to a run.
3. **Interruption is normal.** Program, unit, depth, language, selection, theme,
   note and run step persist. The resume card shows the note and one
   **Continue** button; unsafe replay is refused explicitly.
4. **Reduce what is on screen.** Focus hides side panels; **Calm mode** hides
   hashes, technical tags, rule/signature panels, optimizer proof lines and
   secondary metadata; **Aa** enlarges text; **High contrast** and **Dark geek**
   support visual preference; drawings avoid overlaps/crossings.
5. **No dead ends.** Atomic revisions, Undo, history paging, revision diff,
   component resync, safe search/rename/refactor actions and confirmed deletion.
6. **Plain language before formalism.** Inspector shows operator names and
   friendly hints; formal rule/type/signature and optimization law sit under
   **Details** (hidden in Calm mode).
7. **One toolchain for users.** Curl installer + precompiled binary; no build
   step, no runtime dependencies, no account; visual optimizer and refactoring
   avoid requiring a terminal.

### Formative scenario walkthroughs (reproducible)

* **First contact:** launch ORDAXIS, L1 opens with **Next step**, click once,
  close the tab, reopen and see **Continue**. Evidence: `verify.ts` binary/install
  checks, `resume`; UI smoke `render`, `next-stays-calm`, `resume-card`.
* **Low concentration:** turn on **Calm**, confirm hashes/rule panels/optimizer
  law lines are hidden while the drawing remains; press **Focus**. Evidence: UI
  smoke `calm-mode`, `focus-mode`.
* **Pause > 60 s:** step a long-running program, leave idle, continue; no
  `E-BUDGET` fault. Evidence: `tests/core.test.ts` fake-clock regression; UI
  smoke `resume`.
* **Exercise without punishment:** open Exercise 1, fill the blank, run checks;
  retry/Undo freely. Evidence: `verify.ts` assignment; UI smoke `exercise-ui`.
* **Large drawing/refactor:** 1,000-icon layout and 1,000-unit overview stay
  bounded; project search/rename/diff/component resync work. Evidence:
  `verify.ts` scale/refactor; tests.
* **Theme switch:** switch Minimal → Dark geek → Follow system → High contrast
  and reload; theme persists and program hash does not change. Evidence: UI
  smoke `theme-*`; Chromium 156 CDP checks.
* **Simplify constants:** preview `int/add(2, 3) → 5`, apply, Undo. Evidence:
  `verify.ts` optimization; UI smoke `optimize-refactor-ui`.

## Target-user study protocol (to run; data currently insufficient)

This document is design rationale and formative scenario review, **not** a
completed human-subject study. There are **no bipolar-participant outcome data
yet**; target-user evidence status is **insufficient data**. The protocol below
defines the measurable study to run before claiming clinical or population-level
effectiveness. Automated workspace checks verify product behaviour, not human
outcomes.

* **Recruitment / ethics:** recruit 8–15 adults self-identifying with bipolar
  disorder who want to learn programming, with informed consent and ethics
  approval; allow short sessions, no pressure to complete tasks, withdraw
  anytime; record only what consent permits.
* **Counterbalanced conditions:** ORDAXIS visual workspace vs a gentle
  text-language onboarding tutorial; tasks in randomized order across sessions.
* **Measures (pre-registered):** time to first successful run and to complete a
  small algorithm (median/IQR); resume success after a scheduled 10-minute
  interruption (self-report + observed task); perceived cognitive load
  (NASA-TLX or adapted short scale) and mood/energy self-report before/after;
  error recovery time/success from an induced type error using diagnostics/Undo;
  accessibility (keyboard-only completion, calm-mode/theme use, readability,
  whether documentation was consulted).
* **Analysis:** report participant flow, missing data, median/IQR and
  qualitative themes; do not claim population efficacy from a small formative
  sample.

## Dogfooding feedback triage (provenance-corrected)

An external AllKnown dogfooding report against `v5.4.2` was reviewed in Audit
Round 5. Its source/tests and AllKnown-side metrics are not present in this
repository, so those claims remain **insufficient data**; its closing “no
ORDAXIS defects” line is also corrected here because items #3/#4/#6/#7 are real
limitations. ORDAXIS-side triage:

| # | Feedback | Status / disposition |
| - | - | - |
| 1 | Unit/icon id regex diagnostics lacked examples | Fixed: W1/W2 diagnostics now include the expected pattern and examples. |
| 2 | No builder/DSL; graph patching verbose | Documented `project.import`/`graph.patch` + `checkProgram` flow; a small builder SDK remains roadmap, not claimed. |
| 3 | `core/get` returns `Any`; record field typos not static | Architectural limitation; record constructors/tests are the current guard; typed records are roadmap. |
| 4 | `net/get` blocks embedding host up to 7 s | Documented in `MANUAL.md`/`docs/SEMANTICS.md`; async/worker host effects are roadmap, not claimed fixed. |
| 5 | No clock/sort/filter/early-return; large icon counts | Determinism tradeoff and single-exit DRAKON decision documented; no casual language expansion. |
| 6 | Derivative apps must import internal kernel paths | Roadmap: stable embedding/SDK export and app-MCP hook; not claimed for V5.4.2. |
| 7 | No `core/remove-key`; `host/load` untyped | Roadmap/quick-win backlog; current guidance is stable keys with defaults, documented in `SEMANTICS`/`MANUAL`. |

## Not yet claimed / limits

* No completed bipolar-participant study or comparative text-vs-visual
  productivity study; target-user outcome data is **insufficient**.
* Multi-program scale is a synchronous local JSON store; repositories with tens
  of thousands of programs still need virtualized indexing and worker isolation.
* A single long-running graph can still occupy the single Node process up to the
  active-time budget; Stop is observed between HTTP step chunks.
* `net/get` uses a synchronous child fetch and blocks the embedding host event
  loop up to 7 s per hop; embedded apps should run it in a worker/separate
  process until async host effects exist (documented in `MANUAL.md` and
  `docs/SEMANTICS.md`).
* “Large-scale rewrite in a single day” remains a vision to validate on
  representative benchmark projects, not a guaranteed outcome.
* The precompiled binary currently targets Debian GNU/Linux x86_64 only (glibc
  2.28+; built and verified on Debian sid/forky; Debian 12 is expected from its
  glibc 2.36 but was not run in a separate clean container here). Public
  installation uses `https://github.com/WeAreFoolish/ORDAXIS`; local release
  mirror verification is automated, while the public GitHub asset download is
  not timed in this environment. Hosted CI status is reported in the delivery
  receipt rather than assumed.
* An earlier search-engine demo was withdrawn after a failed delivery review;
  search is a separate workstream and is not claimed as an ORDAXIS deliverable.
