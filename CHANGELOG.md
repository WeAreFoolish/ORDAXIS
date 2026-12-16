# Changelog

## 5.4.2 — 2026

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
- Search-engine project built entirely on ORDAXIS (`projects/search-engine`): whitelist crawling, quality/duplicate filtering, full query syntax (AND/OR/NOT, phrases, fields, grouping, prefix wildcard), FTS ranking/snippets, CLI/MCP/HTTP host, signed declaration and 7/7 user-path acceptance.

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
