# MCP for agents

ORDAXIS exposes the same dispatcher to agents as to humans. There is no
agent-only format, no shadow text representation, and no translation layer: a
tool call is `api.call(method, params)` in JSON.

## Transports

* **stdio** — `ordaxis mcp` (newline-delimited JSON-RPC 2.0, the MCP stdio
  transport). This is what an MCP client launches.
* **HTTP** — `POST /mcp` on the workspace port, one message or a JSON array
  (batch). Useful for languages without a process launcher.

`initialize` echoes the client's protocol version (e.g. `2025-06-18`), reports
`serverInfo {name:"ordaxis", version:"5.4.2"}`, and advertises `tools` and
`resources`. Notifications are accepted and produce no response.

## Tools

Names are dotted methods with `_` instead of `.`; the tool description includes
the underlying method.

| tool | parameters | meaning |
| - | - | - |
| `system_info` | — | version, platform, languages, data directory |
| `system_kernel` | — | live tables: values, node kinds, rules, operators, cycle, methods |
| `system_selfcheck` | — | run the twelve conformance checks against the live system |
| `system_registry` | `lang?` | operators with signatures, laws and bilingual docs |
| `graph_list` | — | programs with revision, hash, counts, runnability |
| `graph_read` | `id`, `lang?` | the authoritative graph object |
| `graph_layout` | `id`, `unit?`, `depth?`, `lang?` | the derived DRAKON drawing |
| `graph_view` | `id`, `unit?`, `depth?`, `lang?`, `run?` | progressive observation payload |
| `graph_explain` | `id`, `block`, `lang?` | one icon: rule, type, signature, scope |
| `graph_validate` | `id?`, `program?`, `lang?` | check a stored or candidate program |
| `graph_optimize` | `id`, `apply?`, `author?`, `note?` | traceable mathematics-based constant folding (returns steps/law/hashes) |
| `graph_patch` | `id`, `ops`, `note?`, `author?` | atomic validated edits → new revision |
| `graph_revert` | `id`, `revision` | restore an earlier revision as a new head |
| `graph_delete` | `id`, `confirm`, `trash?` | delete a program + revisions/session references (requires `confirm: true`; `trash: true` keeps a recoverable copy; reserved ids refused) |
| `graph_create` | `id`, `title` | create an empty program (bilingual title required) |
| `graph_diff` | `id`, `from?`, `to?` | structural diff, signature changes and call-site impact |
| `graph_rename` | `id`, `newId?`, `title?` | rename program id/title preserving history |
| `project_info` | — | project id, title, version, updated time |
| `project_export` | `id?`, `title?`, `ids?` | export portable project package with revisions |
| `project_import` | `package`, `conflict?` | validate and import a package (`skip`/`rename`/`replace`) |
| `project_search` | `query`, `programs?`, `limit?` | search programs, units, icons, operators, notes and expressions |
| `project_refactor` | `kind`, `from`, `to`, `programs?`, `apply?` | preview/apply project-wide `rename-unit` or `rename-var-all` |
| `run_start` | `id`, `unit?`, `args?`, `maxSteps?`, `seek?` | start a deterministic run |
| `run_step` | `run`, `n?` | advance and observe |
| `run_finish` | `run`, `maxSteps?` | run to completion or budget |
| `run_state` | `run` | state, values, output, trace, patches |
| `lesson_list` | — | exercises with task text, blanks and checks |
| `lesson_check` | `id` | grade by executing the checks |
| `session_get` | — | the human's saved position |
| `session_put` | `program?`, `unit?`, `depth?`, `lang?`, `note?`, `selected?`, `gentle?`, `theme?` | save the human's position/theme (`minimal`/`dark`/`system`/`contrast`) |

Results are returned as MCP `content` (a JSON text block) **and**
`structuredContent` (the same object), so a client can choose. Failures set
`isError: true` and carry `{code, en, zh}`.

## Graph edits

`graph_patch` takes a list of operations and commits one atomic revision
(`author: "agent"` by default). The full set:

```json
[{"op":"set-op","block":"b3","opName":"int/mul"},
 {"op":"set-lit","block":"b3","arg":"right","value":3},
 {"op":"set-op-at","block":"b7","arg":"value","path":[],"opName":"text/concat"},
 {"op":"set-lit-at","block":"b7","arg":"value","path":[1],"value":3},
 {"op":"set-arg","block":"b3","arg":"left","expr":{"var":"x"}},
 {"op":"set-args","block":"b3","args":{"value":{"lit":0}}},
 {"op":"set-cond","block":"q1","expr":{"op":"int/lt","args":[{"var":"i"},{"var":"n"}]}},
 {"op":"set-ret","block":"r1","expr":{"lit":null}},
 {"op":"add-unit","unit":{"id":"helper","title":{"en":"Helper","zh":"助手"},"params":[{"name":"n","ty":"Int"}],"result":"Int","body":[{"k":"ret","id":"h1","value":{"var":"n"}}]}},
 {"op":"set-params","unit":"helper","params":[{"name":"n","ty":"Int"}]},
 {"op":"set-result","unit":"helper","result":"Int"},
 {"op":"add-component","componentId":"math","program":{...source graph...}},
 {"op":"update-component","componentId":"math","program":{...new source...}, "sourceId":"mathlib","sourceRevision":2},
 {"op":"rename-unit","from":"helper","to":"compute"},
 {"op":"rename-var-all","from":"n","to":"value"},
 {"op":"duplicate","block":"b3","newId":"b3-copy"},
 {"op":"move-block","block":"b3-copy","unit":"helper","after":null},
 {"op":"set-entry","unit":"main"},
 {"op":"remove-unit","unit":"helper"},
 {"op":"insert","unit":"main","after":"b1","block":{"k":"act","id":"a9","op":"core/print","args":{"value":{"lit":"hi"}}}},
 {"op":"insert-before","unit":"main","before":"a9","block":{"k":"act","id":"a8","op":"core/print","args":{"value":{"lit":"before"}}}},
 {"op":"insert-into","owner":"q1","arm":"then","block":{"k":"act","id":"a7","op":"core/print","args":{"value":{"lit":"yes"}}}},
 {"op":"delete","block":"a9"},
 {"op":"wrap","block":"b3","kind":"loop","cond":{"lit":false}},
 {"op":"wrap","block":"b3","kind":"case","cond":{"lit":0},"when":0},
 {"op":"add-arm","block":"s1","when":2},
 {"op":"remove-arm","block":"s1","when":2},
 {"op":"rename-var","unit":"main","from":"x","to":"y"},
 {"op":"set-title","unit":"main","title":{"en":"main","zh":"主过程"}},
 {"op":"set-note","block":"b3","note":null}]
```

Expressions are `{"lit": v}`, `{"var": "x"}` or `{"op": "name", "args": [...]}`.
Every patch is applied to a clone, re-checked, and rejected as a whole if any
rule fails; a rejected patch changes nothing. The diff (`added`, `removed`,
`changed`, `summary`) is returned and the workspace receives an SSE event.

## Resources

```
ordaxis://programs              the program index
ordaxis://program/<id>          one authoritative graph (including system)
ordaxis://registry              the operator registry
```

## A session

```
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}
← {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18",
   "serverInfo":{"name":"ordaxis","version":"5.4.2"},
   "capabilities":{"tools":{},"resources":{}}}}

→ {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"graph_read","arguments":{"id":"start"}}}
← {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{…}"}],
   "structuredContent":{"program":{…},"hash":"5c4b6e…","check":{…}},"isError":false}}

→ {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"graph_patch",
   "arguments":{"id":"start","ops":[{"op":"insert","unit":"sum","after":"s2",
   "block":{"k":"act","id":"s9","op":"core/print","args":{"value":{"lit":"hello"}}}}]}}}
← {"jsonrpc":"2.0","id":3,"result":{"structuredContent":{"revision":2,"hash":"…",
   "diff":{"added":["s9"],"removed":[],"changed":[],"summary":"+s9"},
   "ok":true,"runnable":true},"isError":false}}

→ {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"run_start","arguments":{"id":"start"}}}
…
```

The human workspace is watching the same store: the revision appears immediately
as a new head, the history shows `author: agent`, and the diagram redraws from
the same graph.

## Errors and limits

| situation | result |
| - | - |
| unknown method/tool | JSON-RPC `-32601` / `-32602` |
| missing parameter | `isError` with `E-PARAM` |
| graph rejected by the checker | `isError` with `E-PATCH` and the rule |
| run not runnable | `isError` with `E-NOT-RUNNABLE` and diagnostics |
| unknown run id | `isError` with `E-RUN` |
| derived graph patch | `isError` with `E-DERIVED` |

Runs are kept in memory (the last 24); a run that can patch the store is never
replayed with `seek`, because replaying would apply the same edits twice.

## Security

The workspace binds loopback by default and has no authentication; it is a local
single-user tool. State-changing HTTP requests require JSON content type and a
same-origin Host/Origin check; oversized or excess request bodies are refused. MCP cannot reach any host capability beyond the dispatcher:
there is no filesystem tool, no shell, no `eval`, and no way to add an operator at
runtime. Programs can only edit themselves through the validated patch language.
