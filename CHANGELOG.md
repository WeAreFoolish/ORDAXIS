# Changelog

## 5.4.2 — 2026 (Round 6)
- Round 6 audit fixes: phase-aware recovery journal (preparing → apply →
  committed → cleanup; roll-forward committed, rollback preparing; rename/delete
  journaled; durable fsync journal writes; crash-phase tests), reproducible
  stripped Node 26 SEA release (strip runtime before injection, fixed staging
  path, per-file SHA-256 cache manifest, verified cache re-extraction and
  0700/0600 modes, old-cache cleanup, uninstall removes cache + case-insensitive
  checksum, pinned sha256/build in `release.json`, `THIRD_PARTY_NOTICES.md`),
  clean `EADDRINUSE` handling with launch port fallback 7787–7817, onboarding
  quote fixed to `add · int/add` + label UI test, type-level contract gate
  (11 interfaces incl. nested shapes), stronger verify/CI failure probes.
- Migrated VCS from Git to Jujutsu (jj) with Git backend pushed to GitHub.
- Added the 90-second ORDAXIS promo film production (attributed to Shenfeng Lab)
  under `Marketing collateral​/ORDAXIS-Promo/`.
- Open-source preparation: entropy/self-audit pass, GitHub push, GitHub release
  with precompiled binary + SHA256SUMS + notices.

## 5.4.2 — 2026
- Round 5 UI/UX + housekeeping: switchable themes (Minimal default, Dark geek
  dark-mode aesthetic, Follow system, High contrast) persisted in session and
  built with CSS `color-scheme`/`light-dark()` (MDN references for `color-scheme`,
  `light-dark()` and `prefers-color-scheme`; verified live in Chromium 156 via
  CDP media emulation and UI smoke); two-method installation only (curl installer
  with SHA-256 verification + Node 26 SEA precompiled binary built by
  `scripts/build-release.sh`, placeholder repo URL
  `https://github.com/WeAreFoolish/ORDAXIS`); dedicated zero-coding
  `docs/ONBOARDING.md`; removed Makefile, uninstall script, `.deb`/build-deb,
  packaging/bin launchers, capture/duplicate browser/contract scripts and
  duplicate docs (PROJECTS, USABILITY_STUDY, CONTROLLED_TS, CODE_OF_CONDUCT,
  `.node-version`), consolidating them into CONTRIBUTING/VISION/ARCHITECTURE.

- Baseline integrated with `ORDAXIS_PRODUCT_SPEC_V5.4.2_EN.txt`.
- Active-time execution budget excludes idle time between user actions.
- Project-wide refactoring: search, rename-unit/var-all, program rename,
  duplicate/move icons, component resync, structural revision diff with
  call-site impact, history pagination, visual optimizer action.
- Scale-aware layout spatial index, content-hash layout cache, L0 wrapping;
  drawing and overview checkers are spatial-indexed for large graphs.
- Inter-process store lock + cache revalidation + atomic multi-program commits;
  immutable clone boundaries for graph objects; file permissions tightened.
- V5.4.2 mission notes represented and live-verified by the self-model (`sys/spec`).
- Node 26 baseline, governance files, CI, privacy/data policy, CSP/SSE hardening.
- Round 3 audit fixes: inter-process store lock/cache revalidation, immutable
  clone boundaries/content-hash layout cache, cross-program/session rename
  updates, diff impact over old/new call edges, atomic multi-program commits,
  spatial drawing/overview checkers, release-artifact freshness gate, Node 26
  declarations/CI, self-model live spec/mission table, privacy/data retention,
  transport-assigned authors, CSP/frame headers and SSE heartbeat/backpressure.
- Search demo withdrawn from the product after a failed delivery/acceptance
  review; search is now a separate workstream and is not claimed here.
- Round 4 audit fixes: real `graph.delete` API/CLI/MCP/UI with confirmation,
  reserved-id refusal, session cleanup and optional trash; immutable derived
  cache responses; lock owner/PID liveness without busy-spin; recovery journal
  for atomic multi-program/import commits (including assets) with startup
  rollback; Debian/Node 26 CI with npm lockfile; truthful docs gate checking
  referenced files, privacy claims, CI/toolchain and clean git verification;
  search-project claims/scripts/tests removed; legacy-install doctor warning,
  uninstall in package, Debian dependency/preflight documentation.

## 5.4.1 — 2026

- Round 1 remediation: release deliverables, program-hash operator, sibling-loop
  layout routing, null-prototype runtime maps, strict sanitizer/hash identity,
  checksum-verified updates, HTTP CSRF/body-limit hardening, reserved ids,
  seed provenance/atomic imports, resource budgets, entry argument validation,
  traceable constant folding, canonical JSON, patch decoding, verification gates,
  unreachable-code rejection, version consolidation, calm mode/resume notes.

## 5.3.0 — prior baseline

- Initial graph-native programming system with DRAKON silhouettes, exact
  checker, self-representation, live self-modification, project packages,
  components, MCP/API/CLI dispatcher and Debian launcher.
