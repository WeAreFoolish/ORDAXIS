# User Acceptance Record — ORDAXIS Search Engine Project

The user is invited to take part in acceptance testing via the async channel
`AskWithUser.txt`. This file prevents "fake deliverable" acceptance by recording
both automated user-path evidence and the human participant checklist/sign-off.

## Automated user-path acceptance (run 2026-12-16)

Command: `node --no-warnings projects/search-engine/acceptance.ts`

Result: **7/7 checks passed**

| Check | Evidence |
| - | - |
| declaration | graph SHA-256 matches `SIGN-OFF.md`; 23 units; ORDAXIS checker ok + runnable; engineer signature present |
| graph-only-host | static check: host has no `net/get`, `net/allowed`, `html/links`, `text/contains`, query/score implementation; it only runs graph units via ORDAXIS kernel |
| whitelist-crawl-quality | added 5 high-quality docs from local whitelisted corpus; spam/low/duplicate pages excluded; rogue redirect blocked on hop; secret page never indexed |
| full-query-syntax | AND/OR/NOT, quoted phrase, `-exclude`, `site:`, `intitle:`, `intext:"phrase"`, `(group)`, `prog*`, quality floor all verified |
| live-whitelist | removing host filtered cached results to 0; blocked crawl returned pages=0 blocked≥1 |
| agent-mcp | initialize/tools/list/tools/call over MCP stdio: `search_query`, `search_crawl`, `search_whitelist_*`, `search_status`; structured results returned |
| internet-access | live `https://example.com/` reachable through the graph's `net/get` (pages 1, errors 0) |

Additional automated evidence: `npm run ui:smoke`, `node scripts/verify.ts`
(including `search-project`, release integrity, scale, refactor checks).

## Human participant checklist (user acceptance testing)

Please run or inspect the following; anything that looks broken or fake is a
blocking finding:

- [ ] Run `node --no-warnings projects/search-engine/acceptance.ts` and confirm 7/7.
- [ ] Run `./projects/search-engine/bin/search demo` (or `serve`) and try at
      least: `drakon`, `drakon OR syntax`, `graph -drakon`,
      `"visual programming"`, `site:127.0.0.1:8500 quality`, `intitle:drakon`,
      `intext:"quality filtering"`, `prog*`.
- [ ] Confirm only whitelisted hosts are fetched; `/spam`, `/low`, `/duplicate`,
      and `/secret` never appear in results; redirect to rogue host is blocked.
- [ ] Add/remove a whitelist host and confirm cached results are filtered
      immediately by the live whitelist.
- [ ] Ask an agent (or use `bin/search mcp`) to call `search_query` and verify
      high-quality structured results are returned.
- [ ] Inspect `SIGN-OFF.md`, `graphs/search.ord.json`, and `src/cli.ts`; confirm
      the engine is built entirely on ORDAXIS and the host is transport only.
- [ ] Record any usability/acceptance issue or your sign-off below.

## Participant sign-off

- Participant name / identifier: ______________________________
- Date: ______________________________
- Accepted:  [ ] Yes   [ ] No (issues logged in AskWithUser.txt)
- Notes: ________________________________________________________

Status at delivery: automated user-path + agent-path acceptance passed and live
internet access verified; human participant sign-off requested in
`AskWithUser.txt` (record the user's response here when received).
