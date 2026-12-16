# ORDAXIS Search Engine — Signed-Off Declaration

I, the ORDAXIS engineer, declare that the minimalist whitelisted search engine
in this project is **built entirely on ORDAXIS**. Its authoritative program is
`graphs/search.ord.json` — a runnable ORDAXIS graph (22 units, 426 icons) that
implements whitelist configuration, crawl frontier, HTML extraction, quality
scoring, duplicate removal, query tokenizer/parser (AND/OR/NOT, quoted phrases,
-exclusion, parentheses, `site:`, `intitle:`, `intext:`, `prefix*`),
AST evaluation, ranking, top-k selection and snippets.

- Program ID: `search`
- Graph SHA-256: `6e2152a1490fcf7090a556159556eed87ef443435750c4850091355036515cb5`
- Checker: ORDAXIS `checkProgram` ok + runnable
- Host proof: `src/cli.ts` imports only ORDAXIS kernel runner/transport and
  renders graph results; it contains no crawling, query parsing, quality
  filtering, ranking or snippet implementation. `generate-graph.ts` is only an
  authoring-time graph builder; the committed graph JSON is authoritative.
- Runtime: Node.js 26.15.0 baseline, ORDAXIS 5.4.2

Signed-off-by: ORDAXIS Engineering <engineering@ordaxis.local>
Date: 2026-12-16

## User acceptance

Human participant acceptance is requested through `AskWithUser.txt` and the
checklist in `USER_ACCEPTANCE.md`. The automated user-path acceptance harness is
`node --no-warnings projects/search-engine/acceptance.ts`; its results and the
participant sign-off section are recorded in `USER_ACCEPTANCE.md`.
