# ORDAXIS — Design Rationale and Formative Scenario Review

## Status (V5.4.2)

This document is **design rationale and formative scenario review**, not a
completed human-subject study. There are **no bipolar-participant outcome data
yet**; target-user evidence status is **insufficient data**. The protocol below
defines the measurable study to run before claiming clinical or population-level
effectiveness. Automated workspace checks and scenario walkthroughs verify
product behaviour, not human outcomes.

## Mission and the problem

ORDAXIS doubles as a social-good initiative. One core mission is a tailor-made
programming path for people with bipolar disorder: people with a clear drive to
code who have struggled to learn modern languages because of verbose technical
documentation, counterintuitive code flows, deeply nested structures, and
fragmented toolchains.

The canonical product scope/limits statement is
[docs/VISION.md](docs/VISION.md); privacy/data handling is
[docs/PRIVACY.md](docs/PRIVACY.md). Bipolar disorder can affect energy,
concentration, working memory and the ability to start or resume tasks. A tool that assumes uninterrupted sessions,
punishes interruption, or returns the user to a wall of technical detail adds
friction. ORDAXIS treats resumability, low interaction load and one clear next
action as requirements (characteristic 10), not polish. The V5.4.2 positioning
also targets rapid idea-to-algorithm authoring and project-wide refactoring;
honest scope and limits are documented in `README.md` and `docs/ACCEPTANCE.md`.

## Design principles used

1. **One visible next action.** Opens at L1 with **Next step** primary;
   diagnostics are translated into plain language first.
2. **Small segments are first-class.** One icon is one step; 25-step/Finish are
   optional; no timer, streak, score, or notification pressure. Idle time is
   never charged to a run.
3. **Interruption is normal.** Program, unit, depth, language, selection, note,
   and run step persist. Resume card shows the note and one **Continue** button;
   unsafe replay is refused explicitly. Active-time accounting excludes idle gaps.
4. **Reduce what is on screen.** Focus hides side panels; **Calm mode** hides
   hashes, technical tags, rule/signature panels, optimizer proof lines and
   secondary metadata; **Aa** enlarges text; drawings avoid overlaps/crossings
   (nested fuzz + drawing checks).
5. **No dead ends.** Atomic revisions, Undo, history paging, revision diff,
   component resync, and safe search/rename/refactor actions. Exercises can be
   retried without penalty.
6. **Plain language before formalism.** Inspector shows operator names and
   friendly hints; formal rule/type/signature and optimization law sit under
   **Details** (hidden in Calm mode).
7. **One toolchain.** Launcher/desktop entry, no build step, no runtime
   dependencies, no account; visual optimizer and refactoring avoid requiring a
   terminal.

## Implemented supports and where to verify them

| Barrier | Improvement | Where / evidence |
| - | - | - |
| Overwhelm / sensory load | **Calm mode** toggle (persisted in session/prefs) hides hashes, tags, advanced rule panels, optimizer proof lines, secondary metadata | `public/index.html`, `src/web/app.ts`, `public/style.css`, `src/kernel/store.ts`; UI smoke `calm-mode` |
| Returning after a pause | Resume card displays saved note + one **Continue**; session validated; **active-time budget** ignores idle time | `src/kernel/store.ts`, `src/kernel/api.ts`, `src/kernel/machine.ts`, `src/web/app.ts`; `npm test` fake-clock regression; UI smoke `resume-card` |
| Verbose documentation | Manual structured around a 3-minute start, **Stop here** markers, 5/10/20-minute plans, plain-language glossary; Chinese manual cleaned; README states vision vs limits | `README.md`, `MANUAL.md`, `MANUAL.zh.md`, `docs/ACCEPTANCE.md` |
| Deeply nested structure | Corridor reservation + spatial-index routing + A* fallback; 400-program fuzz zero drawing problems; L0 wraps large unit maps | `src/kernel/layout.ts`, `tests/core.test.ts`, `scripts/verify.ts` scale check |
| Counterintuitive code flows | One-step execution at L1; friendly diagnostics first; **Simplify constants** in Inspector with before→after and law under Details | `src/kernel/validate.ts`, `src/kernel/optimize.ts`, `src/web/app.ts` |
| Refactoring / large edits | Workspace **Search project**, **Rename program**, **Rename unit**, **Duplicate icon**, **Resync component**, history **Compare**/**Older revisions**; API/MCP/CLI cross-program refactor with validation and impact | `src/kernel/patch.ts`, `src/kernel/api.ts`, `src/kernel/diff.ts`, `src/web/app.ts`, `tests/core.test.ts`, `verify.ts` |
| Fragmented toolchain | Debian launcher/desktop entry/CLI wrapper; deterministic `.deb`, readable shipped spec, checksum-verified update | `install.sh`, `packaging/ordaxis.desktop`, `scripts/build-deb.sh`, `src/main.ts`, `verify.ts` |
| Fear of losing work | Atomic revisions, Undo, staged import/atomic replace, seed provenance, crash recovery, project-wide refactor prevalidation | `src/kernel/store.ts`, `src/kernel/api.ts`, tests |
| Context rebuild cost | Quick note phrases, saved selection/unit/depth/language/run step, resume card note, project search and revision diff | manual, UI, `session.get`/`session.put`, `graph.diff` |

## Formative scenario walkthroughs (reproducible)

### Scenario A — First contact (under 3 minutes)

Double-click ORDAXIS or run `./bin/ordaxis-launcher`; L1 opens with **Next step**;
click once; close the tab; reopen and see **Continue** at step 1.
*Evidence:* `verify.ts` `launcher`, `resume`; UI smoke `render`,
`next-stays-calm`, `resume-card`.

### Scenario B — Low concentration moment

Turn on **Calm**; confirm hashes/rule panels/optimizer law lines are hidden and
the drawing remains; press **Focus**; optionally press **Next step** once then
close.
*Evidence:* UI smoke `calm-mode`, `focus-mode`; CSS `.gentle`.

### Scenario C — Leaving in the middle and returning after >60 s

Step a long-running program, leave the workspace idle for >60 s, then continue.
The run must not fault with `E-BUDGET`; the resume card shows the saved note and
step; **Continue** resumes pure runs while unsafe self-modifying/effect runs
refuse silent replay.
*Evidence:* `tests/core.test.ts` fake-clock idle-time regression; `verify.ts`
`resume`; UI smoke `resume`, `resume-degraded`.

### Scenario D — Exercise without punishment

Open Exercise 1, fill the blank, run checks; retry or Undo freely; no score,
attempt count or timeout.
*Evidence:* `verify.ts` `assignment`; UI smoke `exercise-ui`,
`quick-note-font-undo`.

### Scenario E — Large drawing and refactoring

Open a 1,000-icon unit; layout completes quickly with no overlaps/crossings;
open a 1,000-unit project overview at L0; width stays bounded by wrapping.
Search the project, preview/apply a unit rename, compare revisions and resync a
component.
*Evidence:* `verify.ts` `scale`, `refactor`; `tests/core.test.ts` scale and
refactoring regressions; UI smoke search/optimizer/refactor checks.

### Scenario F — Simplifying dense arithmetic without a terminal

Select no icon, press **Simplify constants**; preview shows `int/add(2, 3) → 5`;
apply commits a revision; Undo restores it. In Calm mode the action remains but
formal law lines are hidden.
*Evidence:* `verify.ts` `optimization`; UI smoke `optimize-ui`; `ordaxis optimize`.

## Target-user study protocol (to run; data currently insufficient)

**Recruitment / ethics:** recruit 8–15 adults self-identifying with bipolar
disorder who want to learn programming, with informed consent and ethics
approval; allow participation in short sessions; no pressure to complete tasks;
withdraw anytime. Record only what consent permits.

**Counterbalanced conditions:** ORDAXIS visual workspace vs a gentle text-language
onboarding tutorial; tasks in randomized order across sessions.

**Measures (pre-registered):**

* Time to first successful run and to complete a small algorithm (median/IQR).
* Resume success after a scheduled 10-minute interruption, including whether the
  participant can state what they were doing and the next step (self-report plus
  observed task).
* Perceived cognitive load (NASA-TLX or adapted short scale) and mood/energy
  self-report before/after sessions.
* Error recovery: time and success to recover from an induced type error using
  diagnostics/Undo.
* Accessibility: keyboard-only completion, calm-mode use, readability feedback,
  and whether documentation was skipped or consulted.

**Analysis:** report participant flow, missing data, median/IQR and qualitative
themes; do not claim population efficacy from a small formative sample.

## Limitations and next opportunities

* Target-user outcome data is insufficient; the above study has not been run.
* Current scale evidence covers 1,000–10,000 icon units, 1,000-unit overviews and
  multi-program refactoring in a local single-user store; very large repositories
  need worker isolation and virtualized indexing.
* Gentle mode hides detail via presentation; optional user-controlled checkpoints
  or narration could help return after days while preserving minimal defaults.
