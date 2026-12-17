# ORDAXIS V5.4.2 — Acceptance Evidence

This document maps each requirement of `ORDAXIS_PRODUCT_SPEC_V5.4.2_EN.txt` to
operable product behaviour and a command that re-derives the evidence. Nothing
below relies on a stale screenshot or a one-off prototype.

## Re-derive everything (hermetic)

```bash
npm test                         # kernel, store, API, MCP, layout, theme/session regressions
npm run lint:controlled          # strict tsc + controlled-TypeScript scan
node --no-warnings src/main.ts self   # live conformance suite
node scripts/verify.ts           # end-to-end acceptance (builds release binary in temp; no tracked writes)
npm run doctor                   # Debian + runtime check
npm run ui:smoke                 # real Chromium workspace + theme checks (when Chromium is installed)
npm run release                  # build dist/ordaxis-linux-x64 + SHA256SUMS locally
```

`scripts/verify.ts` makes missing deliverables and a failing gate a hard failure;
every reported detail is computed from the actual outcome. It verifies the clean
jj working copy (or git checkout in CI), document/type contracts, tests, builds
the release binary twice in temp to assert byte-identical stripped output and
the pinned `release.json` SHA-256/build id, tests cache tamper/re-extraction,
occupied-port launch fallback and clean `serve` error, tests the curl installer
via a local release mirror (case-insensitive checksum, install, uninstall
removing runtime+cache, data retention, mismatch refusal), and asserts that
`release.json` and `dist/` are unchanged by verification. The release number is
read from `package.json` and the baseline spec version from the bundled
`docs/ORDAXIS_PRODUCT_SPEC_V5.4.2_EN.txt` through `src/kernel/version.ts`;
`/health`, MCP `serverInfo`, the self-model, manuals and release metadata all
agree on **5.4.2 / V5.4.2**.

## Vision, scope and current limits

The canonical single-source statement of V5.4.2 positioning, verified scope,
design rationale, unverified claims and scale limits is
[docs/VISION.md](docs/VISION.md). Target-user outcome data remains
**insufficient data**; the study protocol is in [docs/VISION.md](docs/VISION.md).
Privacy and data handling are in [docs/PRIVACY.md](docs/PRIVACY.md). Historical
remediation notes live in [CHANGELOG.md](../CHANGELOG.md).

## Current invariants

* The store uses an inter-process lock with owner PID/token metadata (no
  busy-spin; async HTTP lock wait), revalidates cached records against disk
  head/log signatures, and stages multi-program/import/rename/delete commits
  through a phase-aware recovery journal (preparing → apply → durable committed
  → cleanup). Startup rolls back preparing transactions, rolls forward
  committed ones, and repairs locked heads; crash probes cover each phase and
  legacy journal rollback.
* `graph.read`/store getters return cloned graphs, and cached derived payloads
  (`checkOf`, layout) are serialized snapshots returned independently, so
  mutation through a returned object cannot corrupt store, checks or drawings.
* `graph.delete` (also CLI `ordaxis delete <id> --yes [--trash]`, MCP
  `graph_delete`, workspace Delete program) refuses reserved ids, requires
  explicit confirmation, removes revisions and session references, and can keep
  an explicit recoverable copy under `trash/`.
* `verify.ts` checks the jj/git worktree is clean, release binary builds twice
  reproducibly/stripped and matches `release.json` pin, cache integrity
  re-extracts tampered files with 0700/0600 modes, launch falls back on a busy
  port while serve errors cleanly, curl installer verifies checksum
  case-insensitively and uninstalls runtime+cache while keeping data; docs gate
  checks referenced files, install policy, privacy claims -> real API methods,
  CI/toolchain/lockfile and client/server payload contracts including field
  types/nested shapes (11 interfaces).
* Server-assigned revision authors: HTTP edits are `human`, MCP edits are
  `agent`; data directories are 0700 and files 0600; CSP/frame headers and SSE
  heartbeat/backpressure are enabled.
* Themes: default **Minimal**, plus **Dark geek**, **Follow system** and **High
  contrast**; theme is stored in the session, applied with CSS `color-scheme` +
  `light-dark()`, and switching never changes a program hash. Runtime CSS color
  behavior was checked against MDN reference guidance and verified live in
  Chromium 156 with CDP media emulation; UI smoke tests switching/reload and
  computed colors.

## The ten characteristics

| # | Characteristic | Observable evidence in V5.4.2 |
| - | - | - |
| 1 | Assignment-style visual graph | `graph.patch` fills exercises and builds icons; UI smoke creates a program, unit, parameter, call and action entirely through visual controls and runs it to `42`; workspace refactor/optimizer/search actions provide direct graph editing. |
| 2 | Mathematics-native | Unification/type rules W1–W11 check programs; `graph.optimize` / `ordaxis optimize` / workspace **Simplify constants** fold constants using `OpDef.eval` and record actual block id, expression path, operator, law, signature, before/after and hashes; faulting expressions stay intact; `T-OPT` is in the live rule table and self-model; `verify.ts` executes before/after with identical results. |
| 3 | Progressive observability | `graph.view` at L0–L3 and en/zh returns different payloads with one unchanged identity; L0 wraps large unit sets; L2 drawing checks run on nested fuzz; L3 overlays cursor/values; history is paginated; `graph.diff` exposes structural change and impact. |
| 4 | Turing completeness | The fixed `urm` graph interprets four encoded programs (1211 steps in acceptance); `verify.ts` and `ordaxis self` execute it. Abstract values are arbitrary precision; practical runs enforce explicit resource budgets (§SEMANTICS). |
| 5 | Self-representation + live self-modification | `system` is generated from live tables (including `T-OPT`) and its `conform` unit asserts them against `sys/*` operators; `sys/program-hash` executes; `selfmod` rewrites its own operator/operand and adds an icon in-place, verified by `ordaxis self`. |
| 6 | Human–agent collaboration | Workspace `/api/call`, CLI and MCP (`tools/list`, `tools/call`, stdio and HTTP) share one dispatcher; `project_search`, `project_refactor`, `graph_diff`, `graph_rename`, `graph_delete` are agent tools; agent revisions appear via SSE; entry args validated; reserved `system` rejected. |
| 7 | Controlled TypeScript foundation | `scripts/check-controlled.ts` runs strict `tsc` and scans all `src/`, `tests/`, `scripts/` including the gate itself; subset summary lives in `CONTRIBUTING.md`. |
| 8 | Graph-native unified semantics | Store, checker, layout, machine, patch, diff, API and MCP read the same `ordaxis/graph@1` object. Sanitizer rejects unknown/malformed fields so `programHash == check.hash == layout.hash`; unreachable code rejected; refactoring operations are validated atomically on clones. |
| 9 | Debian-only | User installation is strictly two methods: curl installer (`install.sh`, published repo `https://github.com/WeAreFoolish/ORDAXIS`, SHA-256 verified precompiled binary, desktop entry, `--uninstall` removing runtime+cache) and direct precompiled binary download (`ordaxis-linux-x64`, stripped reproducible Node 26 SEA built by `scripts/build-release.sh`, pinned checksum/build in `release.json`, SHA-256-verified cache). No package-manager or source-checkout install path is advertised. `install.sh` requires exact `ID=debian` + x86_64; glibc 2.28+; tested on Debian sid/forky. |
| 10 | Bipolar-friendly | Default L1, single **Next step**, **Calm mode**, Focus, **Aa**, persistent note/resume card, interruption-safe active-time budget, undo/history/revert, safe replay refusal, plain-language diagnostics, bilingual UI, zero-coding onboarding (`docs/ONBOARDING.md`), switchable Minimal/Dark geek/System/High-contrast themes, visual optimizer/refactor/delete actions, and privacy/data handling. Target-user outcome data is honestly insufficient. |

## Additional bipolar-friendly / vision improvements

1. **Calm mode** hides hashes, technical tags, rule/signature panels, optimizer
   proof lines and secondary metadata; persisted in session/prefs.
2. **Resume card carries the note** and one **Continue** action; run state is
   validated; long idle gaps never fault a paused run.
3. **Visual optimizer and refactoring** remove the terminal/toolchain barrier:
   simplify constants, search project, rename program/unit, duplicate icon,
   resync component, compare revisions and page history from the Inspector.
4. **Themes** let users choose quiet Minimal, sleek Dark geek, automatic Follow
   system or High contrast without changing program meaning.
5. **Plain-language diagnostics first**, formal details under **Details**; no
   timers, streaks, scores or notifications.
6. **Atomic, reversible edits everywhere** including project-wide refactors and
   confirmed deletion with optional trash.
