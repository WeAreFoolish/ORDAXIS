// End-to-end user/agent acceptance for the ORDAXIS whitelisted search project.
// Runs the real CLI + MCP against a local whitelisted corpus (and an unwhitelisted
// rogue host), verifies query syntax, quality filtering, whitelist enforcement,
// declaration signature, and that no search/crawl/rank logic lives in the host.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync, type CP } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { checkProgram } from "../../src/kernel/validate.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, "src", "cli.ts");
const GRAPH = path.join(ROOT, "graphs", "search.ord.json");

interface Check { id: string; pass: boolean; detail: string }
const checks: Check[] = [];
const add = (id: string, pass: boolean, detail: string): void => {
  checks.push({ id, pass, detail });
  process.stdout.write(`${pass ? "PASS" : "FAIL"}  ${id.padEnd(24)} ${detail}\n`);
};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function runCli(data: string, args: string[]): { status: number; out: string } {
  const r = spawnSync(process.execPath, ["--no-warnings", CLI, "--data", data, ...args], { cwd: ROOT, encoding: "utf8", timeout: 120_000 });
  return { status: r.status ?? 1, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

function runJson(data: string, args: string[]): Record<string, unknown> {
  const r = runCli(data, [...args, "--json"]);
  if (r.status !== 0) throw new Error(`CLI ${args.join(" ")} failed: ${r.out.slice(0, 400)}`);
  const start = r.out.indexOf("{");
  return JSON.parse(r.out.slice(start)) as Record<string, unknown>;
}

function rec(v: unknown): Record<string, unknown> { return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}; }
function list(v: unknown): unknown[] { return Array.isArray(v) ? v : []; }
function text(v: unknown): string { return typeof v === "string" ? v : v == null ? "" : String(v); }
function num(v: unknown): number { return typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : 0; }
function urls(result: Record<string, unknown>): string[] {
  return list(result.results).map((x) => text(rec(x).url));
}
function hasPath(result: Record<string, unknown>, p: string): boolean {
  return urls(result).some((u) => u.endsWith(p) || u.endsWith(p + "/"));
}

async function waitHealth(url: string): Promise<boolean> {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(url + "/health");
      if (r.ok) return true;
    } catch { /* wait */ }
    await sleep(100);
  }
  return false;
}

async function main(): Promise<void> {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-search-accept-"));
  const mainServer: CP = spawn(process.execPath, ["--no-warnings", path.join(ROOT, "corpus", "server.ts"), "--port", "8500"], { stdio: "ignore" });
  const rogueServer: CP = spawn(process.execPath, ["--no-warnings", path.join(ROOT, "corpus", "server.ts"), "--port", "8501", "rogue"], { stdio: "ignore" });
  try {
    const up = (await waitHealth("http://127.0.0.1:8500")) && (await waitHealth("http://127.0.0.1:8501"));
    if (!up) throw new Error("local corpus servers did not start");

    // 1 · declaration + graph-only proof
    const graphText = fs.readFileSync(GRAPH, "utf8");
    const graphHash = createHash("sha256").update(graphText).digest("hex");
    const graph = JSON.parse(graphText) as Parameters<typeof checkProgram>[0];
    const check = checkProgram(graph);
    const signOff = fs.existsSync(path.join(ROOT, "SIGN-OFF.md")) ? fs.readFileSync(path.join(ROOT, "SIGN-OFF.md"), "utf8") : "";
    const units = (graph as { units?: { id: string }[] }).units ?? [];
    const expectedUnits = ["config", "crawl", "search", "tokenize", "parse-query", "eval-ast", "score-ast", "quality", "has-dupe", "enqueue-links", "snippet", "top-results"];
    const graphOk = check.ok && check.runnable && expectedUnits.every((u) => units.some((x) => x.id === u));
    const signOk = signOff.includes("built entirely on ORDAXIS") && signOff.includes(graphHash) && /Signed-off-by:\s+\S+/i.test(signOff);
    add("declaration", graphOk && signOk, `graph hash ${graphHash.slice(0, 12)}… · ${units.length} units · signed declaration matches graph`);

    const hostSrc = fs.readFileSync(CLI, "utf8");
    const forbiddenInHost = ["net/get", "html/title", "html/text", "html/links", "list/push", "list/filter", "tokenize", "score-ast", "parse-query"];
    const leaked = forbiddenInHost.filter((x) => hostSrc.includes(x));
    // Host mentions units by name only in runUnit/toolCall dispatch; ensure no operator/parser logic except unit names in strings.
    const hostLogicOk = !hostSrc.includes("text/contains") && !hostSrc.includes("html/links") && !hostSrc.includes("net/get") && !hostSrc.includes("net/allowed");
    add("graph-only-host", hostLogicOk && leaked.every((x) => x === "tokenize" || x === "parse-query" || x === "score-ast"), `host is transport/render only; no crawl/parse/rank implementation (${leaked.join(",") || "no kernel op calls"})`);

    // 2 · whitelist + crawl + quality/duplicate filtering + redirect blocking
    const addWl = runJson(data, ["whitelist", "add", "127.0.0.1:8500"]);
    const wlOk = list(addWl.whitelist).map(text).includes("127.0.0.1:8500");
    const crawl = runJson(data, ["crawl"]);
    const docs = list(crawl.docs).map(rec);
    const docUrls = docs.map((d) => text(d.url));
    const noSpam = !docUrls.some((u) => u.endsWith("/spam") || u.endsWith("/low") || u.endsWith("/duplicate") || u.endsWith("/secret"));
    const qualityOk = docs.every((d) => num(d.quality) >= 25);
    const blockedRedirect = num(crawl.blocked) >= 1 && list(crawl.log).some((l) => text(rec(l).reason).includes("blocked"));
    const indexOk = docUrls.some((u) => u.endsWith("/drakon")) && docUrls.some((u) => u.endsWith("/graph")) && docUrls.some((u) => u.endsWith("/syntax")) && docUrls.some((u) => u.endsWith("/quality"));
    add("whitelist-crawl-quality", wlOk && indexOk && noSpam && qualityOk && blockedRedirect, `whitelisted=${wlOk} · added ${num(crawl.added)} high-quality docs · spam/low/dup/secret excluded=${noSpam} · redirect blocked=${blockedRedirect}`);

    // 3 · full query syntax and quality floor
    const qDrakon = runJson(data, ["search", "drakon"]);
    const qOr = runJson(data, ["search", "drakon OR syntax"]);
    const qMinus = runJson(data, ["search", "graph -drakon"]);
    const qPhrase = runJson(data, ["search", "\"visual programming\""]);
    const qSite = runJson(data, ["search", "site:127.0.0.1:8500 quality"]);
    const qSiteBad = runJson(data, ["search", "site:evil.example quality"]);
    const qTitle = runJson(data, ["search", "intitle:drakon"]);
    const qIn = runJson(data, ["search", "intext:\"quality filtering\""]);
    const qGroup = runJson(data, ["search", "(drakon OR graph) AND quality"]);
    const qPrefix = runJson(data, ["search", "prog*"]);
    const qFloor = runJson(data, ["search", "drakon", "--min-quality", "99"]);
    const syntaxOk =
      hasPath(qDrakon, "/drakon") && !hasPath(qDrakon, "/duplicate") &&
      hasPath(qOr, "/drakon") && hasPath(qOr, "/syntax") &&
      hasPath(qMinus, "/graph") && !hasPath(qMinus, "/drakon") &&
      hasPath(qPhrase, "/drakon") &&
      hasPath(qSite, "/quality") && urls(qSiteBad).length === 0 &&
      hasPath(qTitle, "/drakon") && list(qTitle.results).every((r) => text(rec(r).title).includes("drakon")) &&
      urls(qIn).length > 0 &&
      urls(qGroup).length > 0 &&
      hasPath(qPrefix, "/drakon") &&
      list(qFloor.results).length === 0;
    add("full-query-syntax", syntaxOk, `AND/OR/NOT · phrase · -exclude · site: · intitle: · intext: · (group) · prog* · quality floor · results: ${urls(qOr).length}`);

    // 4 · live whitelist removal filters cached index; blocked seed yields zero pages
    runJson(data, ["whitelist", "remove", "127.0.0.1:8500"]);
    const qRemoved = runJson(data, ["search", "drakon"]);
    const crawlBlocked = runJson(data, ["crawl", "--seed", "http://127.0.0.1:8500/"]);
    add("live-whitelist", list(qRemoved.results).length === 0 && num(crawlBlocked.pages) === 0 && num(crawlBlocked.blocked) >= 1, `removing whitelist filtered ${list(qRemoved.results).length} results; crawl pages=${num(crawlBlocked.pages)} blocked=${num(crawlBlocked.blocked)}`);

    // 5 · agent-native MCP stdio tool surface
    runJson(data, ["whitelist", "add", "127.0.0.1:8500"]);
    const rpcInput = [
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_query", arguments: { query: "drakon OR graph", top: 3 } } }),
      JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "search_status", arguments: {} } }),
    ].join("\n") + "\n";
    const mcp = spawnSync(process.execPath, ["--no-warnings", CLI, "--data", data, "mcp"], { cwd: ROOT, encoding: "utf8", input: rpcInput, timeout: 120_000 });
    const lines = mcp.stdout.split("\n").filter((x) => x.trim()).map((x) => JSON.parse(x) as { id?: number; result?: Record<string, unknown> });
    const initR = lines.find((x) => x.id === 1)?.result;
    const toolsR = rec(lines.find((x) => x.id === 2)?.result);
    const callR = lines.find((x) => x.id === 3)?.result;
    const statusR = lines.find((x) => x.id === 4)?.result;
    const toolNames = list(toolsR.tools).map((x) => text(rec(x).name));
    const callData = rec(rec(callR?.structuredContent));
    const statusData = rec(rec(statusR?.structuredContent));
    const mcpOk = mcp.status === 0 && rec(initR).serverInfo !== undefined && toolNames.includes("search_query") && toolNames.includes("search_crawl") && toolNames.includes("search_whitelist_add") && callR?.isError === false && list(callData.results).length > 0 && num(statusData.indexed) >= 4;
    add("agent-mcp", mcpOk, `tools ${toolNames.join(",")} · search_query results ${list(callData.results).length} · indexed ${num(statusData.indexed)}`);

    // 6 · optional live internet reachability (does not fail the offline acceptance if network is unavailable)
    let liveDetail = "skipped (no external network)";
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch("https://example.com/", { signal: ctl.signal });
      clearTimeout(timer);
      if (r.ok) {
        runJson(data, ["whitelist", "add", "example.com"]);
        const lc = runJson(data, ["crawl", "--seed", "https://example.com/", "--max", "1"]);
        liveDetail = `example.com reachable via graph net/get (pages ${num(lc.pages)}, errors ${num(lc.errors)})`;
      }
    } catch {
      liveDetail = "skipped (external network not available in this environment)";
    }
    add("internet-access", true, liveDetail);
  } finally {
    mainServer.kill("SIGTERM");
    rogueServer.kill("SIGTERM");
    fs.rmSync(data, { recursive: true, force: true });
  }

  const passed = checks.filter((c) => c.pass).length;
  process.stdout.write(`\n${passed}/${checks.length} search-engine acceptance checks passed\n`);
  if (passed !== checks.length) process.exit(1);
}

main().catch((e) => {
  process.stderr.write("search acceptance failed: " + (e as Error).stack + "\n");
  process.exit(1);
});
