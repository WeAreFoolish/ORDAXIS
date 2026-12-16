// Transport host for the ORDAXIS search engine project.
// All crawling, whitelist, indexing, quality filtering, query parsing, ranking
// and snippets live in graphs/search.ord.json; this file only parses CLI/MCP/HTTP
// input, runs one graph unit through the ORDAXIS machine, and renders output.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Store } from "../../../src/kernel/store.ts";
import { Run } from "../../../src/kernel/machine.ts";
import { METHOD_NAMES } from "../../../src/kernel/rules.ts";
import { VERSION } from "../../../src/kernel/version.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GRAPHS = path.join(ROOT, "graphs");
const PROGRAM_ID = "search";

interface Flags {
  _: string[];
  f: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): Flags {
  const _: string[] = [];
  const f: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (key === "json" || key === "help" || key === "write-report") f[key] = true;
      else if (next !== undefined && !next.startsWith("--")) {
        f[key] = next;
        i += 1;
      } else f[key] = true;
    } else _.push(a);
  }
  return { _, f };
}

function openStore(dir?: string): Store {
  const data = dir ?? (process.env.ORDAXIS_SEARCH_DATA || path.join(os.homedir(), ".local", "share", "ordaxis-search"));
  const store = new Store(data, GRAPHS);
  store.init();
  return store;
}

function runUnit(store: Store, unit: string, args: unknown[], maxSteps = 2_000_000): unknown {
  const rec = store.mustGet(PROGRAM_ID);
  const host = {
    applyPatch: (ops: import("../../../src/kernel/patch.ts").PatchOp[], note: string) => {
      const out = store.patch(PROGRAM_ID, ops, "graph", note);
      return { program: out.record.program, revision: out.record.revision, hash: out.record.hash, summary: out.diff.summary };
    },
    methodNames: () => METHOD_NAMES,
    dataDir: store.dir,
  };
  const run = new Run("search-host", rec.program, rec.revision, host, unit, args, maxSteps);
  run.finish();
  const st = run.state();
  if (st.status === "error") throw new Error(`${st.error?.code ?? "E-RUN"}: ${st.error?.en ?? "run failed"}`);
  if (st.status === "paused") throw new Error("run paused at step budget; reduce crawl pages or raise maxSteps");
  return st.result;
}

function ensureStore(f: Flags): Store {
  return openStore(typeof f["data"] === "string" ? f["data"] : undefined);
}

function printJson(v: unknown): void {
  process.stdout.write(JSON.stringify(v, null, 2) + "\n");
}

function asRec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asList(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function text(v: unknown): string {
  return typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);
}

function num(v: unknown): number {
  return typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : 0;
}

function showStatus(st: unknown): void {
  const r = asRec(st);
  const wl = asList(r.whitelist).map(text);
  const seeds = asList(r.seeds).map(text);
  process.stdout.write(`Settings\n  whitelist  ${wl.length ? wl.join(", ") : "(empty)"}\n  seeds      ${seeds.length ? seeds.join(", ") : "(none)"}\n  indexed    ${num(r.indexed)} page(s)\n  limits     ${num(r.maxPages)} pages · top ${num(r.topK)} · quality ≥ ${num(r.minQuality)}\n`);
}

function showCrawl(res: unknown): void {
  const r = asRec(res);
  process.stdout.write(`Crawled ${num(r.pages)} page(s); ${num(r.added)} added; ${num(r.blocked)} blocked; ${num(r.errors)} error(s); ${num(r.indexed)} indexed\n`);
  for (const d of asList(r.docs)) {
    const doc = asRec(d);
    process.stdout.write(`  · [${num(doc.quality)}] ${text(doc.title)}  ${text(doc.url)}\n`);
  }
  for (const l of asList(r.log)) {
    const entry = asRec(l);
    process.stdout.write(`  ! ${text(entry.url)} — ${text(entry.reason)}\n`);
  }
}

function showSearch(res: unknown): void {
  const r = asRec(res);
  const results = asList(r.results);
  process.stdout.write(`${num(r.count)} result(s) for “${text(r.query)}” — matched ${num(r.matched)}, scanned ${num(r.scanned)}, quality ≥ ${num(r.minQuality)}, syntax ${r.syntaxOk ? "ok" : "error"}\n`);
  results.forEach((x, i) => {
    const hit = asRec(x);
    process.stdout.write(`\n${i + 1}. ${text(hit.title)}\n   ${text(hit.url)}\n   ${text(hit.snippet)}\n   score ${num(hit.score)} · quality ${num(hit.quality)} · ${text(hit.domain)}\n`);
  });
}

const MCP_TOOLS = [
  { name: "search_query", description: "Full-syntax search over the whitelisted ORDAXIS index (AND/OR/NOT, quotes, -exclude, parentheses, site:, intitle:, intext:, prog*).", inputSchema: { type: "object", properties: { query: { type: "string" }, top: { type: "integer" }, minQuality: { type: "integer" } }, required: ["query"] } },
  { name: "search_crawl", description: "Crawl whitelisted sites and update the high-quality index.", inputSchema: { type: "object", properties: { seed: { type: "string" }, max: { type: "integer" } } } },
  { name: "search_whitelist_list", description: "List whitelist hosts and seed URLs.", inputSchema: { type: "object", properties: {} } },
  { name: "search_whitelist_add", description: "Add a host to the custom domain whitelist.", inputSchema: { type: "object", properties: { entry: { type: "string" } }, required: ["entry"] } },
  { name: "search_whitelist_remove", description: "Remove a host from the whitelist.", inputSchema: { type: "object", properties: { entry: { type: "string" } }, required: ["entry"] } },
  { name: "search_status", description: "Whitelist, seed and index status.", inputSchema: { type: "object", properties: {} } },
] as const;

function toolCall(store: Store, name: string, args: Record<string, unknown>): unknown {
  if (name === "search_query") return runUnit(store, "search", [text(args.query), num(args.top), args.minQuality === undefined ? -1 : num(args.minQuality)]);
  if (name === "search_crawl") return runUnit(store, "crawl", [text(args.seed), num(args.max)]);
  if (name === "search_whitelist_list") return runUnit(store, "config", ["list", ""]);
  if (name === "search_whitelist_add") return runUnit(store, "config", ["add", text(args.entry)]);
  if (name === "search_whitelist_remove") return runUnit(store, "config", ["remove", text(args.entry)]);
  if (name === "search_status") return runUnit(store, "status", []);
  throw new Error("unknown tool: " + name);
}

function handleMcp(store: Store, raw: unknown): unknown {
  const msg = raw as { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
  const id = msg?.id ?? null;
  const ok = (result: unknown): Record<string, unknown> => ({ jsonrpc: "2.0", id, result });
  const err = (code: number, message: string): Record<string, unknown> => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (!msg || typeof msg.method !== "string") return err(-32600, "invalid request");
  if (msg.method === "initialize") {
    return ok({
      protocolVersion: typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "2025-06-18",
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      serverInfo: { name: "ordaxis-search", title: "ORDAXIS whitelisted search", version: VERSION },
      instructions: "Use search_whitelist_add to set domain whitelist, search_crawl to index, and search_query for full-syntax high-quality agent search.",
    });
  }
  if (msg.method === "tools/list") return ok({ tools: MCP_TOOLS });
  if (msg.method === "tools/call") {
    const name = typeof msg.params?.name === "string" ? msg.params.name : "";
    const args = msg.params?.arguments && typeof msg.params.arguments === "object" ? (msg.params.arguments as Record<string, unknown>) : {};
    try {
      const result = toolCall(store, name, args);
      return ok({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false });
    } catch (e) {
      return ok({ content: [{ type: "text", text: (e as Error).message }], structuredContent: { error: (e as Error).message }, isError: true });
    }
  }
  if (msg.method === "resources/list") return ok({ resources: [{ uri: "ordaxis-search://status", name: "status", mimeType: "application/json" }] });
  if (msg.method === "resources/read") {
    const result = runUnit(store, "status", []);
    return ok({ contents: [{ uri: "ordaxis-search://status", mimeType: "application/json", text: JSON.stringify(result, null, 2) }] });
  }
  if (typeof msg.method === "string" && msg.method.startsWith("notifications/")) return null;
  return err(-32601, "method not found: " + String(msg.method));
}

function serveMcp(store: Store): void {
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let out: unknown;
    try {
      out = handleMcp(store, JSON.parse(trimmed));
    } catch (e) {
      out = { jsonrpc: "2.0", id: null, error: { code: -32700, message: (e as Error).message } };
    }
    if (out !== null) process.stdout.write(JSON.stringify(out) + "\n");
  });
  rl.on("close", () => process.exit(0));
}

async function demo(): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-search-demo-"));
  const main = spawn(process.execPath, ["--no-warnings", path.join(ROOT, "corpus", "server.ts"), "--port", "8500"], { stdio: "ignore" });
  const rogue = spawn(process.execPath, ["--no-warnings", path.join(ROOT, "corpus", "server.ts"), "--port", "8501", "rogue"], { stdio: "ignore" });
  try {
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch("http://127.0.0.1:8500/health");
        if (r.ok) break;
      } catch { /* wait */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    const store = openStore(dir);
    runUnit(store, "config", ["reset", ""]);
    runUnit(store, "config", ["add", "127.0.0.1:8500"]);
    const crawl = runUnit(store, "crawl", ["", 0]);
    showCrawl(crawl);
    for (const q of ["drakon", "\"visual programming\"", "drakon OR syntax", "graph -drakon", "site:127.0.0.1:8500 quality", "intitle:drakon", "prog*"]) {
      process.stdout.write("\n");
      showSearch(runUnit(store, "search", [q, 5, -1]));
    }
    process.stdout.write("\nWhitelist removal filters cached results immediately:\n");
    runUnit(store, "config", ["remove", "127.0.0.1:8500"]);
    showSearch(runUnit(store, "search", ["drakon", 5, -1]));
  } finally {
    main.kill("SIGTERM");
    rogue.kill("SIGTERM");
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function page(body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ORDAXIS Search</title><style>body{margin:0;background:#f3f1eb;color:#2f2e2b;font:15px/1.55 system-ui,sans-serif}header{background:#fbf9f4;border-bottom:1px solid #ddd8cc;padding:14px 22px;font-weight:700;letter-spacing:.12em}main{max-width:860px;margin:0 auto;padding:22px}.card{background:#fbf9f4;border:1px solid #ddd8cc;border-radius:10px;padding:14px 16px;margin:12px 0}.result{border-top:1px solid #e9e5da;padding:10px 0}.url{color:#5f7f5c;font:12px ui-monospace,monospace}.meta{color:#6b665c;font:11px ui-monospace,monospace}input{width:min(460px,80%);padding:8px;border:1px solid #ddd8cc;border-radius:7px;background:#fff;font:inherit}button{background:#556482;color:#fff;border:0;border-radius:7px;padding:8px 14px;font:inherit;cursor:pointer}code{background:#e9e5da;padding:1px 4px;border-radius:4px}</style></head><body><header>ORDAXIS SEARCH · whitelist-only · agent-native</header><main>${body}</main></body></html>`;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const all = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
      let at = 0;
      for (const c of chunks) { all.set(c, at); at += c.length; }
      resolve(new TextDecoder().decode(all));
    });
  });
}

function startHttp(store: Store, port: number): void {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/health") { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok"); return; }
      if (url.pathname === "/api/status") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(runUnit(store, "status", [])));
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/whitelist") {
        const body = JSON.parse(await readBody(req)) as { action?: string; entry?: string };
        const out = runUnit(store, "config", [body.action ?? "add", body.entry ?? ""]);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(out));
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/crawl") {
        const body = JSON.parse(await readBody(req) || "{}") as { seed?: string; max?: number };
        const out = runUnit(store, "crawl", [body.seed ?? "", body.max ?? 0]);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(out));
        return;
      }
      if (req.method === "POST" && url.pathname === "/mcp") {
        const out = handleMcp(store, JSON.parse(await readBody(req)));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(out === null ? "" : JSON.stringify(out));
        return;
      }
      const q = url.searchParams.get("q") ?? "";
      const st = asRec(runUnit(store, "status", []));
      const cfg = asRec(runUnit(store, "config", ["list", ""]));
      const results = q ? asRec(runUnit(store, "search", [q, 0, -1])) : null;
      let resultHtml = "";
      if (results) {
        const hits = asList(results.results);
        resultHtml = `<h2>Results (${num(results.count)})</h2><div class="card">${hits.length ? "" : "<p>No high-quality whitelisted results yet. Add a site and crawl.</p>"}${hits.map((h, i) => {
          const x = asRec(h);
          return `<div class="result"><a href="${escapeHtml(text(x.url))}">${escapeHtml(text(x.title))}</a><div class="url">${escapeHtml(text(x.url))}</div><p>${escapeHtml(text(x.snippet))}</p><div class="meta">${i + 1} · score ${num(x.score)} · quality ${num(x.quality)}</div></div>`;
        }).join("")}</div>`;
      }
      const wl = asList(cfg.whitelist).map(text);
      const body = `<h1>Whitelisted search engine</h1><p>Engine, query parser, whitelist, crawling, quality filtering and ranking all run as an ORDAXIS graph. Query syntax: <code>AND OR NOT</code>, <code>"phrase"</code>, <code>-exclude</code>, <code>(group)</code>, <code>site:host</code>, <code>intitle:word</code>, <code>intext:word</code>, <code>prefix*</code>.</p>
        <div class="card"><form method="get" action="/"><input name="q" value="${escapeHtml(q)}" placeholder="try: drakon OR &quot;visual programming&quot; -spam"><button type="submit">Search</button></form></div>
        <div class="card"><strong>Whitelist:</strong> ${wl.length ? wl.map(escapeHtml).join(", ") : "(empty)"} · ${num(st.indexed)} indexed page(s) · quality ≥ ${num(st.minQuality)}</div>
        ${resultHtml}`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
      res.end(page(body));
    } catch (e) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end((e as Error).message);
    }
  });
  server.listen(port, "127.0.0.1", () => {
    process.stdout.write(`ORDAXIS search workspace http://127.0.0.1:${port}\n`);
  });
}

function help(): void {
  process.stdout.write(`ORDAXIS whitelisted search engine ${VERSION}
  search [--data DIR] whitelist list|add|remove <host> [--json]
  search [--data DIR] crawl [--seed URL] [--max N] [--json]
  search [--data DIR] search <query> [--top N] [--min-quality N] [--json]
  search [--data DIR] status [--json]
  search [--data DIR] mcp                 MCP over stdio (agent-native tools)
  search [--data DIR] serve [--port 8600] calm local web page
  search demo                            one-command local corpus demo
All engine logic lives in graphs/search.ord.json (ORDAXIS graph).\n`);
}

async function main(): Promise<void> {
  const { _, f } = parseArgs(process.argv.slice(2));
  const cmd = _[0] ?? "help";
  if (cmd === "help" || f.help) return help();
  if (cmd === "demo") return demo();
  const store = ensureStore(f);
  if (cmd === "whitelist") {
    const action = _[1] ?? "list";
    if (!["list", "add", "remove", "reset"].includes(action)) throw new Error("whitelist action must be list, add, remove or reset");
    const res = runUnit(store, "config", [action, _[2] ?? ""]);
    if (f.json) return printJson(res);
    return showStatus(action === "add" || action === "remove" || action === "reset" ? runUnit(store, "status", []) : res);
  }
  if (cmd === "status") {
    const res = runUnit(store, "status", []);
    if (f.json) return printJson(res);
    return showStatus(res);
  }
  if (cmd === "crawl") {
    const res = runUnit(store, "crawl", [typeof f.seed === "string" ? f.seed : "", typeof f.max === "string" ? Number(f.max) : 0]);
    if (f.json) return printJson(res);
    return showCrawl(res);
  }
  if (cmd === "search") {
    const query = _.slice(1).join(" ");
    if (!query) throw new Error("a non-empty query is required");
    const top = typeof f.top === "string" ? Number(f.top) : 0;
    const minQ = typeof f["min-quality"] === "string" ? Number(f["min-quality"]) : -1;
    const res = runUnit(store, "search", [query, top, minQ]);
    if (f.json) return printJson(res);
    return showSearch(res);
  }
  if (cmd === "mcp") return serveMcp(store);
  if (cmd === "serve") return startHttp(store, typeof f.port === "string" ? Number(f.port) : 8600);
  throw new Error("unknown command: " + cmd);
}

main().catch((e) => {
  process.stderr.write(`search: ${(e as Error).message}\n`);
  process.exit(1);
});
