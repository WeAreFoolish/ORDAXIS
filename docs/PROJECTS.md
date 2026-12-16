# Projects, packages, and components

ORDAXIS stores programs in a data directory. A **project package** (`.ordpkg`)
is a single portable JSON document that carries a project's metadata and every
program with its full revision history. It is the supported way to move work
between machines, keep a backup, or bring an existing workspace under
maintenance.

## Package format (`ordaxis/project@1`)

```json
{
  "format": "ordaxis/project@1",
  "id": "my-project",
  "title": { "en": "My project", "zh": "我的项目" },
  "version": "5.4.2",
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "assets": [],
  "programs": [
    {
      "id": "helper",
      "title": { "en": "Helper", "zh": "助手" },
      "revisions": [
        {
          "rev": 1,
          "hash": "sha256 of canonical graph",
          "time": "ISO timestamp",
          "author": "seed | human | agent | graph | system",
          "note": "why this revision exists",
          "summary": "added / changed icons",
          "program": { "format": "ordaxis/graph@1", "...": "..." }
        }
      ]
    }
  ]
}
```

Rules enforced on import:

* `format` must be `ordaxis/project@1`; `programs` must be a non-empty list.
* Program ids are valid and unique (the reserved id `system` is rejected); titles contain English and Chinese.
* Every revision is a well-formed graph under the current checker (drafts are
  allowed, errors are not), its internal id matches the program id, and when a
  `hash` is present it must equal the canonical SHA-256 of the graph.
* The whole package is validated before any program is written; a malformed
  package changes nothing.

`assets` is a reserved list of small text assets for future use; current
projects do not create external assets.

## Import, export, conflict handling

CLI:

```bash
ordaxis export my.ordpkg                      # all programs in the data dir
ordaxis export two.ordpkg --ids a,b --title "Two programs"
ordaxis import my.ordpkg --conflict skip      # skip | rename | replace
ordaxis import ./existing-graphs-folder       # folder of *.ord.json graphs
ordaxis import ~/.local/share/ordaxis         # an existing data directory
```

API / MCP (same dispatcher):

* `project.info` — current project id, title, version, updated time.
* `project.export` — `{ id?, title?, ids? }` → package object.
* `project.import` — `{ package, conflict? }` → `{ imported, skipped, renamed, replaced }`.

Workspace UI: **Import project**, **Export project**, and **Embed component**
buttons appear in the Inspector's program card (no icon selected).

Conflict modes when a program id already exists:

* `skip` (default) — keep the existing program untouched.
* `rename` — import as `id-2`, `id-3`, … and recompute revision hashes with the
  new internal program id.
* `replace` — stage the replacement, swap atomically with rollback, and replace the stored program and its revisions with the package.

An existing data directory can also be imported by passing its folder path; the
CLI reads its `programs/` store without seeding extra programs. A folder of
`*.ord.json` files is accepted as a single-revision-per-program project.

## Components / subgraphs

Any program can be embedded into another graph as a reusable **component**. The
authoritative graph still has one flattened unit list; the component reference
is recorded in `Program.components` for provenance and overview labels:

```json
"components": [
  {
    "id": "math",
    "title": { "en": "Math library", "zh": "数学库" },
    "source": { "id": "mathlib", "hash": "…", "revision": 3 },
    "units": ["math--double", "math--gcd"]
  }
]
```

Embedding rules (`graph.patch` operation `add-component`; use
`update-component` with the current source graph to resync an embedded copy):

* `{ "op":"add-component", "componentId":"math", "program": <source graph>, "title?": … }`
* Source units become `<componentId>--<unitId>`; block ids become
  `<componentId>.<blockId>`; internal calls are rewritten to the qualified ids;
  nested components are prefixed recursively. Icon/unit id collisions are
  rejected and the result is checked before commit.
* Call the embedded unit like any other unit: `{ "k":"call","unit":"math--double", … }`.
* The Inspector **Embed component** button embeds another stored program via
  this same patch operation, and **Resync component** calls `update-component`
  with the source program's current graph, so humans and agents use one
  mechanism.
* `project.refactor` previews/applies project-wide `rename-unit` or
  `rename-var-all` with validation; `project.search` finds text across programs;
  `graph.diff` reports structural revision changes and call-site impact;
  `graph.rename` renames a program id/title preserving history. `graph.patch`
  also supports `duplicate` and `move-block`.

## Hierarchy and observation levels

`L0` is the whole-project map (including component labels), `L1`–`L3` are detail
levels for the selected unit. Scale comes from the unit/component/package
hierarchy, not from adding more display enum values: any number of units and
components can be embedded and opened from the unit bar or the L0 map, and whole
projects travel as packages.
