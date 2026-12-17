# Architecture

ORDAXIS is a small system with one authoritative object: the program graph. Every
other component is a pure function of it or a transport to it.

```
            human                    agent
              │                        │
        workspace (browser)      MCP (stdio / HTTP)
              │                        │
              └──────────┬─────────────┘
                         │  JSON: api.call(method, params)
                 ┌───────▼────────┐
                 │   dispatcher   │  src/kernel/api.ts
                 └───────┬────────┘
      ┌──────────────┬───┴────┬──────────────┐
      │              │        │              │
   checker         store    layout         machine
  validate.ts    store.ts  layout.ts     machine.ts
      │              │        │              │
      └──────────────┴────┬───┴──────────────┘
                          │
                     graph object  (ir.ts, cfg.ts, ops.ts)
                          │
                 values, types, rules
```

There is no second program representation: the browser does not parse graphs, the
machine does not read the drawing, and MCP does not translate to a text language.

## Modules

| file | responsibility |
| - | - |
| `src/kernel/value.ts` | six value shapes (including records), BigInt, canonical JSON, SHA-256 |
| `src/kernel/types.ts` | type terms, instantiation, unification, occurs check |
| `src/kernel/ir.ts` | program/unit/block/expression types, navigation, canonical form |
| `src/kernel/ops.ts` | the operator registry: signatures, laws, bilingual docs, total meaning |
| `src/kernel/rules.ts` | rule ids, machine steps, node kinds, value shapes, API method table, characteristics |
| `src/kernel/net.ts` | whitelist matching, URL normalisation, redirect-checked fetching |
| `src/kernel/net-fetch.ts` | one request in a short-lived child (the synchronous bridge) |
| `src/kernel/html.ts` | title, visible text and absolute links from HTML |
| `src/kernel/validate.ts` | W1–W11, typing, definite assignment, totality, diagnostics |
| `src/kernel/cfg.ts` | flattening to the explicit control-flow graph, graph analysis |
| `src/kernel/layout.ts` | deterministic DRAKON silhouette, overview, corridor/A* routing, drawing-quality checks |
| `src/kernel/optimize.ts` | traceable mathematics-based constant folding |
| `src/kernel/diff.ts` | structural program diff and call-site impact preview |
| `src/kernel/version.ts` | single release version source (reads package.json) |
| `src/kernel/machine.ts` | the state machine: frames, cursor, effects, self-patching |
| `src/kernel/patch.ts` | atomic graph edits and the in-graph patch encoding |
| `src/kernel/store.ts` | revision log, sessions, seed programs, lock/owner + recovery-journal atomic writes/import, project package export/import, delete/trash, quarantine |
| `src/kernel/model.ts` | the self-model graph, generated from the live tables |
| `src/kernel/conformance.ts` | the twelve checks behind `ordaxis self` |
| `src/kernel/api.ts` | the single dispatcher (30 methods) |
| `src/transports/http.ts` | workspace, `/api/call`, `/mcp`, SSE, static assets |
| `src/transports/mcp.ts` | MCP JSON-RPC (tools/resources) over stdio and HTTP |
| `src/main.ts` | CLI (`launch`, `serve`, `mcp`, `run`, `validate`, `view`, `layout`, `patch`, `self`, `doctor`, `registry`, delete/export/import) |
| `src/web/app.ts` | the workspace client (served with types stripped) |
| `public/` | HTML shell and CSS |
| `src/i18n/{en,zh}.json` | every interface string, exactly two languages |

## Host capabilities

The machine is synchronous; records and lists are values; the host is reachable
only through explicit effects.

* **Records** are a sixth value shape: finite text-keyed maps, structural
  equality, JSON parse/stringify, and record operators. They are what make page
  metadata, task boards and persisted state readable graphs.
* **`net/get`** enforces a caller-supplied whitelist before the request and on
  every redirect. The kernel follows redirects itself (a child performs one
  request without redirects) and returns a record `{ok, status, url, body, type,
  blocked, error}`. A blocked host or redirect is a normal result, not an
  exception.
* **`host/save` / `host/load`** persist one named value as JSON under
  `<dataDir>/host/`, atomically, with a restricted name; the workspace uses the
  store directory.
* **HTML reading** (`html/title`, `html/text`, `html/links`) is pure, total string
  processing — no browser and no scripts.

Network access is an explicit effect and is not part of the deterministic claim.
Programs can persist fetched values through `host/save`/`host/load` and compute
over the recorded values; there is no implicit network use in the workspace, the
checker or the machine.

## Execution path of a workspace action

1. The browser calls `POST /api/call` with a method and parameters.
2. `Api.call` validates parameters and dispatches to the kernel.
3. A read (`graph.view`) runs the checker (memoized by program hash), derives the
   layout, and returns a payload whose `hash` is the program's identity.
4. A write (`graph.patch`) parses the operations, clones the graph, applies them,
   re-checks the candidate, and only then commits a revision. The HTTP layer
   broadcasts an SSE event so every open workspace reloads the new revision.
5. A run (`run.start`) creates an in-memory machine attached to the store; a
   self-patch from inside the graph calls the same store commit path with
   `author: "graph"`.

## Projects, packages and components

A portable project package (`ordaxis/project@1`, `.ordpkg`) contains project
metadata plus every program with its revisions and metadata. `project.export` /
`project.import` (dispatcher, MCP, CLI, UI) validate the entire package before
writing and support skip/rename/replace conflicts; `Store` keeps project-level
metadata in `project.json`. A program can embed another program as a component:
`unit` ids are namespaced as `<component>--<unit>`, block ids as
`<component>.<block>`, calls are rewritten inside the source, provenance is kept
in `Program.components`, and the flattened units remain authoritative for
execution and drawing. The L0 overview labels component units; L1–L3 remain the
detail levels of the selected unit.

## Store

```
$ORDAXIS_DATA (default ~/.local/share/ordaxis; precompiled binary runtime cache: ~/.cache/ordaxis/<version>-<build>)
  programs/<id>/head.json          current program
  programs/<id>/rev/000N.json      every revision, append-only
  programs/<id>/log.jsonl          {rev, hash, time, author, note, summary}
  session.json                     program, unit, depth, language, note, selected, last run
```

Writes use a temporary file, fsync and `rename`, so a crash cannot leave a
half-written head. Multi-program/import/rename/delete transactions stage
directories/files, write a journal with an explicit `preparing` or `committed`
phase, apply the renames, fsync the committed marker, then clean up backups.
Recovery rolls back only `preparing` journals and rolls forward (cleanup only)
`committed` journals; legacy journal arrays are treated as `preparing`.
Revisions are immutable; `graph.revert` copies an old revision forward as a new
head. The seed programs in `graphs/` are copied on first start. An untouched
single-revision seed is upgraded when the bundled seed changes; invalid
human/agent-authored histories are preserved, while legacy seed/graph-only
histories are migrated and quarantined. Valid programs with user/agent/graph
revisions are left alone.

`author` is one of `seed`, `human`, `agent` or `graph`. The workspace shows the
author in the history; an agent's edit is not a different kind of object.
Bundled seeds carry an explicit `origin.json` marker, so imported single-revision
seed-authored work is never mistaken for an untouched bundled seed. Imports are
staged and swapped atomically; commits write revision, log, then head and recover
head/log consistency on load. The reserved id `system` is rejected centrally.

## Layout

`layout()` reads the structured graph and places icons deterministically:

* one vertical spine per sequence; a question's **yes** arm steps into a side
  column and rejoins; **no** continues down the spine;
* a loop's body occupies a side column, its `loop end` bar sits under the body,
  and the return line runs in reserved/outer corridors, with top/bottom channel
  and grid-A* fallback routes when heuristic corridors are blocked;
* routing uses a spatial cell index for box/segment queries and a direct-route
  fast path, and layout results are memoized per program object by unit/lang/depth;
* L0 overview wraps units at six columns so very large unit sets stay bounded;
* history reads are paginated (`historyLimit`/`historyOffset`/`historyTotal`);
* a case fans out into side columns and rejoins once;
* an arm is stacked below any earlier arm in the same column (occupancy map), so
  two sibling arms can never overlap;
* branch tails returning to a merge step outside their column before going back,
  so a tail never cuts through a sibling icon;
* return icons are terminal, as in DRAKON; the shared unit exit is drawn only for
  an ill-formed fall-through unit, which W5 rejects.

`drawingProblems()` checks the result mechanically: icons do not overlap, no flow
segment passes through an unrelated icon, and proper crossings away from a
shared endpoint/merge are reported (deduplicated). These checks run in
`ordaxis self` and in the test suite.

## Optimization

`optimizeProgram()` performs constant folding over pure expressions whose
arguments are all literals. It evaluates only through `OpDef.eval` (the same
formal law the registry publishes), leaves any faulting expression untouched so
fault semantics are preserved, records each step with the actual block id,
expression path, operator/law/signature and before/after text, and re-checks the
optimized graph before exposing it. `graph.optimize`, MCP, `ordaxis optimize`
and the workspace **Simplify constants** action expose it; `apply` commits a
revision. The self-model publishes the `T-OPT` transformation rule.

## Refactoring, search, diff and component resync

`graph.patch` supports `rename-unit`, `rename-var-all`, `duplicate`,
`move-block` and `update-component` in addition to the Round 1 operations.
`project.refactor` previews or atomically validates/applies project-wide
`rename-unit`/`rename-var-all` changes across selected programs; `project.search`
searches programs, units, icons, operators, notes and expressions; `graph.diff`
reports structural unit/block/signature changes and affected call sites;
`graph.rename` renames a program id/title while preserving history and updating
revision identities. The workspace exposes optimize, search, program/unit
rename, icon duplicate, component resync, revision diff and history paging.

## Client

`src/web/app.ts` is a single typed module. The HTTP server serves it by calling
`stripTypeScriptTypes` (Node 26) on every request, so the browser receives
JavaScript generated from the same source that `tsc` type-checks. There is no
build step and no generated client artifact to drift.

The client holds view state only: current program, unit, depth, selection, the
run id and the last run state. It does not validate, patch, lay out or execute
anything locally; it renders the payload and sends operations.

Rendering is SVG: a `<g>` world with pan/zoom, DRAKON shapes per node kind, and
orthogonal flow polylines with arrow markers. Progressive depth is a server
parameter: L0 returns the call graph, L1–L3 the silhouette with increasing
labels, and L3 the client overlays the live cursor, resolved values, counts and variables
from the run state and follows the frame that is actually running (the call
stack is shown in the run bar). The animated parts are limited to a small toast fade; the rest is
static, to keep the surface calm.

## Self-model

`selfModel()` is a pure function of the live kernel tables. It emits a normal
`ordaxis/graph@1` program with eleven units: `main`, `values`, `kinds`, `rules`,
`operators`, `machine`, `methods`, `units`, `spec`, `same`, `conform`. Every live
concept is one icon whose title is the fact and whose note is its bilingual
explanation. The `conform` unit receives the described tables and compares them
with live introspection, using a graph loop (`same`) that compares each complete
description line with the live line using `core/eq`; reaching the end means every
assertion held. The program is listed in
`graph.list` with `derived: true`, is read-only through `graph.patch`, and can be
run, stepped and inspected like any other program.

## Transport and security

* The server binds `127.0.0.1` by default; there is no authentication because the
  product is a local, single-user workspace.
* State-changing POSTs require `Content-Type: application/json` and a same-origin
  `Host`/`Origin` (blocking simple cross-origin form posts and DNS rebinding).
  Request bodies are limited to 4 MiB, at most 16 uploads run concurrently, and
  an over-limit stream is ignored and answered `413`. Only known static files are
  served; there is no path traversal surface.
* The program language has no host escape: operators are a closed registry, and
  the only self-edit path is the validated patch language.
* MCP stdio uses newline-delimited JSON-RPC 2.0; `/mcp` accepts one message or a
  batch. Errors carry a code and a bilingual message; tool failures use
  `isError` so an agent can distinguish a rejected edit from a transport error.
* The workspace is Debian-only by policy. User installation supports only the
  curl installer and the precompiled Debian x86_64 binary (`scripts/build-release.sh`
  strips a copy of Node 26 then injects a deterministic SEA with a fixed staging
  path and per-file SHA-256 manifest; output is reproducible and pinned in
  `release.json`; `install.sh` verifies `SHA256SUMS` case-insensitively, checks
  `/etc/os-release` and creates the desktop entry). The binary verifies/repairs
  its cache at startup (0700/0600), cleans older version/build caches, and
  `--uninstall` removes runtime+cache while preserving project data.
  `THIRD_PARTY_NOTICES.md` carries Node/V8/ICU/OpenSSL licenses. `launch`
  retries nearby ports 7788–7817 on `EADDRINUSE`; `serve` reports a clean error.
  No package-manager or source-checkout install path is shipped.
* Themes are CSS variables using `color-scheme` + `light-dark()` (Minimal,
  Dark geek, Follow system, High contrast), persisted in the session; switching
  never touches a program revision.

## Limits (deliberate)

* The mathematical value universe has arbitrary-precision integers and
  unbounded lists, while practical runs enforce explicit per-value budgets
  (`VALUE_LIMITS`: 1,000,000 integer bits, 1,000,000 text bytes, 200,000 list
  items, 100,000 record keys, 500,000 value nodes) in addition to the step budget,
  output-byte budget and active-execution time guard. Idle time between user
  steps is never charged to a run.
* There is no concurrency inside a program: one cursor per frame, one active
  frame chain. This keeps the semantics and the drawing readable.
* There are no floats or nulls as values, and records are finite maps rather than
  arbitrary objects; faults are outcomes, not values.
* Network access is synchronous through a short-lived child. This is adequate for
  a local crawl or a handful of pages; it is deliberately not a high-throughput
  crawler.
* A run whose program is patched by another author keeps its snapshot; the
  workspace shows it as stale and offers a reset. Only self-patches are adopted
  live, because they happen inside the running machine.
