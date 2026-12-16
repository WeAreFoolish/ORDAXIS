# ORDAXIS Whitelisted Search Engine (first project built entirely on ORDAXIS)

A minimalist, agent-native search engine whose entire runtime engine is the
authoritative ORDAXIS graph `graphs/search.ord.json` (23 units, 433 icons).

* **Custom domain whitelist enforcement:** `net/get` enforces the whitelist on
  every request and redirect; the graph also filters live results through the
  current whitelist, so removing a host immediately filters cached results.
* **Whitelist-bounded crawling:** persisted frontier/visited lists, page cap,
  URL de-duplication, redirect/error logging, and persisted index via
  `host/save` / `host/load`.
* **High-quality content filtering:** `quality` scores title, body length and
  link density; pages below `minQuality` are dropped; `has-dupe` drops duplicate
  content fingerprints; search filters by quality and whitelist before ranking.
* **Full search-engine query syntax:** implicit/explicit `AND`, `OR`, `NOT`,
  quoted `"phrase"`, `-exclude`, parentheses grouping, `site:host`,
  `intitle:word`, `intext:word` (quoted values allowed), and `prefix*` wildcard.
  Ranking combines title/term relevance and quality; results carry snippets,
  score, quality, domain and URL.
* **Agent-native by design:** CLI supports `--json`; `mcp` exposes JSON-RPC 2.0
  tools `search_query`, `search_crawl`, `search_whitelist_list/add/remove`,
  `search_status`; `serve` starts a quiet local page; `demo` runs a one-command
  local corpus walkthrough.
* **Not a fake deliverable:** `src/cli.ts` is transport/render only (runs one
  graph unit through the ORDAXIS machine); no crawl, query parsing, quality or
  ranking code exists outside the graph. The acceptance harness statically checks
  this and verifies the signed declaration matches the graph SHA-256.

## Quick start

```bash
# node 26 on PATH
./projects/search-engine/bin/search demo
# or with your own data dir:
./projects/search-engine/bin/search --data /tmp/search whitelist add 127.0.0.1:8500
./projects/search-engine/bin/search --data /tmp/search crawl --json
./projects/search-engine/bin/search --data /tmp/search search 'drakon OR graph' --json
./projects/search-engine/bin/search --data /tmp/search mcp      # agent tools over stdio
./projects/search-engine/bin/search --data /tmp/search serve    # http://127.0.0.1:8600
```

Use it inside the ORDAXIS workspace/agent dispatcher by importing the graph:
```bash
node --no-warnings src/main.ts import projects/search-engine/graphs --data /tmp/ordaxis-search
# then open program `search` in the workspace or run its units via MCP
```

## Authoritative graph

The committed `graphs/search.ord.json` is the source of truth. If you edit the
graph generator (`generate-graph.ts`) to author a change, regenerate and refresh
the declaration hash:

```bash
node --no-warnings projects/search-engine/generate-graph.ts
# then update Graph SHA-256 in SIGN-OFF.md and run acceptance
```

Units: `config`, `status`, `quality`, `has-dupe`, `enqueue-links`, `crawl`,
`tokenize`, `token-at`, `unquote`, `token-ast`, `parse-or`, `parse-and`,
`parse-unary`, `parse-atom`, `parse-query`, `any-word-starts`, `eval-ast`,
`score-ast`, `first-term`, `snippet`, `top-results`, `search`, `main`.

## Acceptance

```bash
npm run search:acceptance
```

Runs a real local whitelisted corpus + unwhitelisted rogue host and verifies
declaration hash, graph-only host, crawl/quality/dedupe/redirect blocking, all
query syntax forms, live whitelist filtering, MCP agent tools, and optional live
internet reachability (`example.com`). See `SIGN-OFF.md` and
`USER_ACCEPTANCE.md` for the signed declaration and user acceptance record.
