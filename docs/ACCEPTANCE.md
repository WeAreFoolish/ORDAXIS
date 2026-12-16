# ORDAXIS V5.4.2 — Acceptance Evidence

This document maps each requirement of `ORDAXIS_PRODUCT_SPEC_V5.4.2_EN.txt` to
operable product behaviour and a command that re-derives the evidence. Nothing
below relies on a stale screenshot or a one-off prototype.

## Re-derive everything (hermetic)

```bash
npm test                         # kernel, store, API, MCP, layout, refactor, scale regressions
npm run lint:controlled          # strict tsc + controlled-TypeScript scan
node --no-warnings src/main.ts self   # live conformance suite
node scripts/verify.ts           # end-to-end acceptance (does not mutate release.json/dist)
npm run doctor                   # Debian + runtime + packaging surface
npm run ui:smoke                 # real Chromium workspace checks (when installed)
```

`scripts/verify.ts` makes missing deliverables and a failing gate a hard failure;
every reported detail is computed from the actual outcome. It builds the Debian
package twice into temporary directories, verifies reproducibility, checksum,
file modes and fail-closed update behaviour, and asserts that `release.json` and
`dist/` are unchanged by verification. The release number is read from
`package.json` and the baseline spec version from the bundled
`docs/ORDAXIS_PRODUCT_SPEC_V5.4.2_EN.txt` through `src/kernel/version.ts`;
`/health`, MCP `serverInfo`, the self-model, manuals and release metadata all
agree on **5.4.2 / V5.4.2**.

## Vision, scope and current limits

The canonical single-source statement of V5.4.2 positioning, verified scope,
unverified claims and scale limits is [docs/VISION.md](docs/VISION.md).
Target-user outcome data remains **insufficient data** (see
[docs/USABILITY_STUDY.md](docs/USABILITY_STUDY.md)); privacy and data handling
are in [docs/PRIVACY.md](docs/PRIVACY.md). Historical remediation tables live
in [CHANGELOG.md](../CHANGELOG.md).

## Current invariants

* The store uses an inter-process lock with owner PID/token metadata and no
  busy-spin; cached records revalidate against disk head/log signatures; commits
  are re-read/validated; multi-program commits and project imports (including
  host assets) are staged through a recovery journal and recover/rollback on
  crash, with head repair under the lock.
* `graph.read`/store getters return cloned graphs, and cached derived payloads
  (`checkOf`, layout) are serialized snapshots returned independently, so
  mutation through a returned object cannot corrupt store, checks or drawings.
* `graph.delete` (also CLI `ordaxis delete <id> --yes [--trash]`, MCP
  `graph_delete`, workspace Delete program) refuses reserved ids, requires
  explicit confirmation, removes revisions and session references, and can keep
  an explicit recoverable copy under `trash/`.
* `graph.diff` computes call-site impact over both old and new call edges;
  `graph.rename` updates component source references and the saved session.
* `verify.ts` compares a fresh reproducible `.deb` build against committed
  `release.json`/`dist`, fails if they diverge, and fails if the git worktree is
  dirty; `lint:docs` checks referenced files, privacy claims -> real API methods,
  CI platform/toolchain and lockfile consistency; `lint:contracts` compares the
  duplicated client/server payload interface fields field-by-field.
* Server-assigned revision authors: HTTP edits are `human`, MCP edits are
  `agent`; data directories are 0700 and files 0600; CSP/frame headers and SSE
  heartbeat/backpressure are enabled.

## The ten characteristics

| # | Characteristic | Observable evidence in V5.4.2 |
| - | - | - |
| 1 | Assignment-style visual graph | `graph.patch` fills exercises and builds icons; UI smoke creates a program, unit, parameter, call and action entirely through visual controls and runs it to `42`; workspace refactor actions (rename/duplicate/search/optimize) provide direct graph editing. |
| 2 | Mathematics-native | Unification/type rules W1–W11 check programs; `graph.optimize` / `ordaxis optimize` / workspace **Simplify constants** fold constants using `OpDef.eval` and record actual block id, expression path, operator, law, signature, before/after and hashes; faulting expressions stay intact; `T-OPT` is in the live rule table and self-model; `verify.ts` executes before/after with identical results. |
| 3 | Progressive observability | `graph.view` at L0–L3 and en/zh returns different payloads with one unchanged identity; L0 wraps large unit sets; L2 drawing checks run on nested fuzz; L3 overlays cursor/values; history is paginated; `graph.diff` exposes structural change and impact. |
| 4 | Turing completeness | The fixed `urm` graph interprets four encoded programs (1211 steps in acceptance); `verify.ts` and `ordaxis self` execute it. Abstract values are arbitrary precision; practical runs enforce explicit resource budgets (§SEMANTICS). |
| 5 | Self-representation + live self-modification | `system` is generated from live tables (including `T-OPT`) and its `conform` unit asserts them against `sys/*` operators; `sys/program-hash` executes; `selfmod` rewrites its own operator/operand and adds an icon in-place, verified by `ordaxis self`. |
| 6 | Human–agent collaboration | Workspace `/api/call`, CLI and MCP (`tools/list`, `tools/call`, stdio and HTTP) share one dispatcher; new `project_search`, `project_refactor`, `graph_diff`, `graph_rename` are agent tools; agent revisions appear via SSE; entry args validated; reserved `system` rejected. |
| 7 | Controlled TypeScript foundation | `scripts/check-controlled.ts` runs strict `tsc` and scans all `src/`, `tests/`, `scripts/` including the gate itself, preserving template interpolation code while stripping regex/string literals and rejecting parameter properties. |
| 8 | Graph-native unified semantics | Store, checker, layout, machine, patch, diff, API and MCP read the same `ordaxis/graph@1` object. Sanitizer rejects unknown/malformed fields so `programHash == check.hash == layout.hash`; unreachable code rejected; refactoring operations are validated atomically on clones. |
| 9 | Debian-only | `install.sh` requires exact `ID=debian` and Node 26+, honors `PREFIX`/`DESTDIR`, normalizes modes (docs 0644, dirs 0755); `build-deb.sh` builds deterministically with proper Debian changelog and readable spec; `update --apply` requires matching SHA-256 + package/version identity; verify proves reproducible temp builds, committed-artifact match and fail-closed unverified install; doctor passes. |
| 10 | Bipolar-friendly | Default L1, single **Next step**, **Calm mode** (also hides optimizer proof details), Focus, **Aa**, persistent note/resume card, interruption-safe active-time budget, undo/history/revert, safe replay refusal, plain-language diagnostics, bilingual UI, launcher with no Terminal, visual optimizer/refactor actions without terminal, small-session guidance, and privacy/data handling. Target-user outcome data is honestly reported as insufficient in `docs/USABILITY_STUDY.md`. |

## Additional bipolar-friendly / vision improvements

1. **Calm mode** hides hashes, technical tags, rule/signature panels, optimizer
   proof lines and secondary metadata; persisted in session/prefs.
2. **Resume card carries the note** and one **Continue** action; run state is
   validated; long idle gaps never fault a paused run.
3. **Visual optimizer and refactoring** remove the terminal/toolchain barrier:
   simplify constants, search project, rename program/unit, duplicate icon,
   resync component, compare revisions and page history from the Inspector.
4. **Plain-language diagnostics first**, formal details under **Details**; no
   timers, streaks, scores or notifications.
5. **Atomic, reversible edits everywhere** including project-wide refactors
   (validate all first; per-program new revisions; Undo works), so experiments
   are safe and mistakes are cheap.
