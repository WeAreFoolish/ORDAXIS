// The command line: the third transport over the same dispatcher.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./kernel/store.ts";
import { Api, ApiError, osRelease } from "./kernel/api.ts";
import { serve } from "./transports/http.ts";
import { serveMcpStdio } from "./transports/mcp.ts";
import { checkProgram, diagnosticsIn } from "./kernel/validate.ts";
import { layout } from "./kernel/layout.ts";
import { type Block, type Lang, type Unit, argText, exprText, text as i18nText, unitById } from "./kernel/ir.ts";
import { allOps, describeOp } from "./kernel/ops.ts";
import { METHOD_NAMES } from "./kernel/rules.ts";
import { SELF_ID } from "./kernel/model.ts";
import type { PatchOp } from "./kernel/patch.ts";
import { asProgram, programHash } from "./kernel/ir.ts";
import { VERSION } from "./kernel/version.ts";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface Args {
  _: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): Args {
  const _: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (key === "all" || key === "json" || key === "help" || key === "repair") flags[key] = true;
      else if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else flags[key] = true;
    } else _.push(a);
  }
  return { _, flags };
}

function apiFrom(flags: Record<string, string | boolean>): Api {
  const store = new Store(typeof flags.data === "string" ? flags.data : undefined);
  store.init();
  return new Api(store);
}

const HELP = `ORDAXIS ${VERSION} — graph-native programming system

ordaxis launch  [--port 7787] [--host 127.0.0.1] [--data DIR]   start workspace and open browser
ordaxis serve   [--port 7787] [--host 127.0.0.1] [--data DIR]   workspace + API
ordaxis mcp     [--data DIR]                                    MCP over stdio
ordaxis run     <id> [--unit U] [--args 1,2] [--max N] [--json] run a program
ordaxis validate <id> | --all                                   check structure and types
ordaxis optimize <id> [--apply] [--json]                        traceable constant-folding optimization
ordaxis search <query> [--json]                                 project-wide search
ordaxis refactor <rename-unit|rename-var-all> <from> <to> [--apply]  preview/apply project-wide rename
ordaxis diff <id> [--from N] [--to N] [--json]                  structural revision diff + impact
ordaxis rename <id> --new-id ID [--title EN --title-zh ZH]      rename a program
ordaxis delete <id> --yes [--trash]                            delete a program (--trash keeps a recoverable copy)
ordaxis view    <id> [--unit U] [--lang en|zh]                  textual silhouette
ordaxis layout  <id> [--unit U] [--depth 0-3] [--lang en|zh]    derived drawing (JSON)
ordaxis patch   <id> --ops '<json array>' [--note TEXT]         apply graph edits
ordaxis export  <file> [--ids a,b] [--title TEXT]               export a project package (.ordpkg)
ordaxis import  <file|dir> [--conflict skip|rename|replace]     import a project package or graph folder
ordaxis registry [--lang en|zh]                                 operators and signatures
ordaxis self    [--json]                                        conformance checks
ordaxis doctor                                                  environment check

Data lives in $ORDAXIS_DATA or ~/.local/share/ordaxis.
Workspace: http://127.0.0.1:7787   ·   Docs: docs/ACCEPTANCE.md`;

function main(): void {
  const argv = process.argv.slice(2);
  const { _, flags } = parseArgs(argv);
  const cmd = _[0] ?? "help";
  if (cmd === "help" || flags.help) {
    process.stdout.write(HELP + "\n");
    return;
  }
  try {
    switch (cmd) {
      case "launch":
      case "serve": {
        const api = apiFrom(flags);
        const port = Number(flags.port ?? process.env.PORT ?? 7787);
        const host = typeof flags.host === "string" ? flags.host : "127.0.0.1";
        serve(api, { host, port, openBrowser: cmd === "launch", fallbackPorts: cmd === "launch" ? 30 : 0 }).catch((e) => {
          process.stderr.write(`ordaxis: ${(e as Error).message}\n`);
          process.exit(1);
        });
        return;
      }
      case "mcp": {
        const api = apiFrom(flags);
        serveMcpStdio(api);
        return;
      }
      case "run": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        const rec = api.programOf(id);
        const check = checkProgram(rec.program);
        if (!check.runnable) {
          fail("this graph is not runnable", diagnosticsIn(check, "en").map((d) => `${d.rule} ${d.message}`).join("\n"));
        }
        const run = api.call("run.start", {
          id,
          unit: typeof flags.unit === "string" ? flags.unit : undefined,
          args: parseArgList(flags.args),
          ...(flags.max !== undefined ? { maxSteps: Number(flags.max) } : {}),
        }) as { run: string };
        const done = api.call("run.finish", { run: run.run }) as { state: RunView };
        if (flags.json) {
          process.stdout.write(JSON.stringify(done.state, null, 2) + "\n");
          return;
        }
        for (const o of done.state.output) process.stdout.write(o.text);
        process.stdout.write(`\n[${done.state.status} · ${done.state.steps} steps · revision ${done.state.revision} · ${done.state.hash.slice(0, 12)}]\n`);
        if (done.state.status === "error") {
          process.stdout.write(`error ${done.state.error?.en ?? ""}\n`);
          process.exit(1);
        }
        return;
      }
      case "validate": {
        const api = apiFrom(flags);
        const ids = flags.all ? api.store.list().map((s) => s.id) : [_[1] ?? ""];
        let bad = 0;
        for (const id of ids) {
          const rec = api.programOf(id);
          const check = checkProgram(rec.program);
          const ds = diagnosticsIn(check, "en");
          process.stdout.write(`${id}: ${check.ok ? "well formed" : "has errors"}${check.drafts.length ? ` · ${check.drafts.length} unfilled` : ""} · ${check.units.length} units · ${check.hash.slice(0, 12)}\n`);
          for (const d of ds) process.stdout.write(`  ${d.severity.padEnd(6)} ${d.rule.padEnd(5)} ${d.block ?? ""} ${d.message}\n`);
          if (!check.ok) bad += 1;
        }
        if (bad) process.exit(1);
        return;
      }
      case "optimize": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        const out = api.call("graph.optimize", {
          id,
          apply: flags.apply === true,
          author: "human",
          note: "cli optimization",
        }) as { changed: boolean; beforeHash: string; afterHash: string; steps: { op: string; law: string; block: string; before: string; after: string }[]; applied?: { revision: number; hash: string } };
        if (flags.json) {
          process.stdout.write(JSON.stringify(out, null, 2) + "\n");
          return;
        }
        process.stdout.write(`${id}: ${out.changed ? "optimized" : "already minimal"} · ${out.steps.length} fold(s) · ${out.beforeHash.slice(0, 12)} → ${out.afterHash.slice(0, 12)}\n`);
        for (const st of out.steps) {
          process.stdout.write(`  ${st.block}: ${st.before} → ${st.after}   [${st.op} · ${st.law}]\n`);
        }
        if (out.applied) process.stdout.write(`revision ${out.applied.revision} · ${out.applied.hash.slice(0, 12)}\n`);
        return;
      }
      case "search": {
        const api = apiFrom(flags);
        const query = _[1] ?? "";
        const out = api.call("project.search", { query }) as { hits: { program: string; unit: string; block: string | null; kind: string; field: string; text: string }[]; total: number; truncated: boolean };
        if (flags.json) {
          process.stdout.write(JSON.stringify(out, null, 2) + "\n");
          return;
        }
        process.stdout.write(`${out.total} match(es)${out.truncated ? " (truncated)" : ""}\n`);
        for (const h of out.hits) process.stdout.write(`  ${h.program}${h.unit ? "/" + h.unit : ""}${h.block ? "/" + h.block : ""}  ${h.kind}.${h.field}: ${h.text}\n`);
        return;
      }
      case "refactor": {
        const api = apiFrom(flags);
        const kind = _[1] ?? "";
        const from = _[2] ?? "";
        const to = _[3] ?? "";
        const out = api.call("project.refactor", { kind, from, to, apply: flags.apply === true }) as { summary: string; changes: { id: string; diff: { summary: string }; revision?: number }[]; skipped: string[] };
        process.stdout.write(`${out.summary}\n`);
        for (const ch of out.changes) process.stdout.write(`  ${ch.id}: ${ch.diff.summary}${ch.revision ? " → rev " + ch.revision : ""}\n`);
        if (out.skipped.length) process.stdout.write(`  skipped: ${out.skipped.join(", ")}\n`);
        return;
      }
      case "diff": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        const params: Record<string, unknown> = { id };
        if (typeof flags.from === "string") params.from = Number(flags.from);
        if (typeof flags.to === "string") params.to = Number(flags.to);
        const out = api.call("graph.diff", params);
        process.stdout.write(JSON.stringify(out, null, 2) + "\n");
        return;
      }
      case "rename": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        const params: Record<string, unknown> = { id };
        if (typeof flags["new-id"] === "string") params.newId = flags["new-id"];
        if (typeof flags.title === "string") params.title = { en: flags.title, zh: typeof flags["title-zh"] === "string" ? flags["title-zh"] : flags.title };
        const out = api.call("graph.rename", params) as { id: string; revision: number; hash: string };
        process.stdout.write(`renamed → ${out.id} · revision ${out.revision} · ${out.hash.slice(0, 12)}\n`);
        return;
      }
      case "delete": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        if (!id) fail("a program id is required", "usage: ordaxis delete <id> --yes [--trash]");
        if (flags.yes !== true) fail("deletion requires explicit confirmation", "usage: ordaxis delete <id> --yes [--trash]");
        const out = api.call("graph.delete", { id, confirm: true, trash: flags.trash === true }) as { deleted: string; trashed: string | null; sessionCleared: boolean };
        process.stdout.write(`deleted ${out.deleted}${out.trashed ? " → trash" : ""}${out.sessionCleared ? " · session references cleared" : ""}\n`);
        return;
      }
      case "view": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        const rec = api.programOf(id);
        const lang = (flags.lang === "zh" ? "zh" : "en") as Lang;
        const check = checkProgram(rec.program);
        process.stdout.write(`${i18nText(rec.program.title, lang)}  (${id} · rev ${rec.revision} · ${rec.hash.slice(0, 12)})\n`);
        const unitId = typeof flags.unit === "string" ? flags.unit : rec.program.entry;
        for (const u of rec.program.units) {
          const mark = u.id === unitId ? "▸" : " ";
          process.stdout.write(`${mark} ${u.id}(${u.params.map((p) => p.name + ": " + p.ty).join(", ")}) → ${u.result}\n`);
        }
        const u = unitById(rec.program, unitId);
        if (u) {
          process.stdout.write("\n" + renderUnit(u, lang, 0));
        }
        if (diagnosticsIn(check, lang).length) {
          process.stdout.write("\n");
          for (const d of diagnosticsIn(check, lang)) process.stdout.write(`  ${d.severity} ${d.rule} ${d.block ?? ""}: ${d.message}\n`);
        }
        return;
      }
      case "layout": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        const rec = api.programOf(id);
        const lang = (flags.lang === "zh" ? "zh" : "en") as Lang;
        const depth = Math.max(0, Math.min(3, Number(flags.depth ?? 2)));
        const unitId = typeof flags.unit === "string" ? flags.unit : rec.program.entry;
        const l = layout(rec.program, unitId, lang, depth);
        process.stdout.write(JSON.stringify(l, null, 2) + "\n");
        return;
      }
      case "patch": {
        const api = apiFrom(flags);
        const id = _[1] ?? "";
        const raw = typeof flags.ops === "string" ? flags.ops : "[]";
        const ops = JSON.parse(raw) as PatchOp[];
        const out = api.call("graph.patch", { id, ops, note: typeof flags.note === "string" ? flags.note : "cli edit", author: "human" }) as {
          revision: number;
          hash: string;
          diff: { summary: string };
        };
        process.stdout.write(`revision ${out.revision} · ${out.hash.slice(0, 12)} · ${out.diff.summary}\n`);
        return;
      }
      case "export": {
        const out = _[1] ?? "";
        if (!out) fail("an output file is required", "usage: ordaxis export <file.ordpkg> [--ids a,b]");
        const api = apiFrom(flags);
        const params: Record<string, unknown> = {};
        if (typeof flags.ids === "string") params.ids = flags.ids.split(",").map((x) => x.trim()).filter(Boolean);
        if (typeof flags.title === "string") params.title = { en: flags.title, zh: flags.title };
        if (typeof flags["project-id"] === "string") params.id = flags["project-id"];
        const pkg = api.call("project.export", params) as { programs?: unknown[] };
        const abs = path.resolve(out);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, JSON.stringify(pkg, null, 2) + "\n");
        process.stdout.write(`exported ${pkg.programs?.length ?? 0} program(s) → ${abs}\n`);
        return;
      }
      case "import": {
        const input = _[1] ?? "";
        if (!input) fail("an input file or folder is required", "usage: ordaxis import <file.ordpkg|dir> [--conflict skip|rename|replace]");
        const api = apiFrom(flags);
        const pkg = packageFromPath(input);
        const conflict = flags.conflict === "rename" || flags.conflict === "replace" ? flags.conflict : "skip";
        const res = api.call("project.import", { package: pkg, conflict }) as { imported: string[]; skipped: string[]; renamed: string[]; replaced: string[] };
        process.stdout.write(`imported ${res.imported.length}; renamed ${res.renamed.length}; replaced ${res.replaced.length}; skipped ${res.skipped.length}\n`);
        for (const id of [...res.imported, ...res.renamed, ...res.replaced]) process.stdout.write(`  + ${id}\n`);
        return;
      }
      case "registry": {
        const lang = (flags.lang === "zh" ? "zh" : "en") as Lang;
        for (const op of allOps()) {
          const d = describeOp(op, lang);
          process.stdout.write(`${String(d.name).padEnd(16)} ${String(d.kind).padEnd(7)} ${d.signature}\n`);
          process.stdout.write(`  ${d.law}\n  ${d.doc}\n`);
        }
        return;
      }
      case "self": {
        const api = apiFrom(flags);
        const out = api.call("system.selfcheck", {}) as { ok: boolean; items: { id: string; en: string; pass: boolean; detail: string }[] };
        if (flags.json) {
          process.stdout.write(JSON.stringify(out, null, 2) + "\n");
        } else {
          for (const it of out.items) {
            process.stdout.write(`${it.pass ? "PASS" : "FAIL"}  ${it.id.padEnd(20)} ${it.en}\n       ${it.detail}\n`);
          }
          process.stdout.write(`\n${out.items.filter((i) => i.pass).length}/${out.items.length} checks passed\n`);
        }
        if (!out.ok) process.exit(1);
        return;
      }
      case "doctor": {
        doctor();
        return;
      }
      case "examples": {
        const api = apiFrom(flags);
        for (const p of api.store.list()) {
          process.stdout.write(`${p.id.padEnd(14)} ${i18nText(p.title, "en")}  (${p.icons} icons, ${p.units} units, rev ${p.revision})\n`);
        }
        process.stdout.write(`${SELF_ID.padEnd(14)} ORDAXIS describes itself (derived, read-only)\n`);
        return;
      }
      default:
        process.stderr.write(`unknown command: ${cmd}\n\n${HELP}\n`);
        process.exit(2);
    }
  } catch (e) {
    const err = e instanceof ApiError ? e : null;
    process.stderr.write(`ordaxis: ${err ? err.en : (e as Error).message}\n`);
    process.exit(1);
  }
}

interface RunView {
  status: string;
  steps: number;
  revision: number;
  hash: string;
  output: { text: string }[];
  error: { en: string } | null;
}

function fail(what: string, detail: string): never {
  process.stderr.write(`ordaxis: ${what}\n${detail}\n`);
  process.exit(1);
}

function parseArgList(v: string | boolean | undefined): unknown[] {
  if (v === undefined || v === true) return [];
  const s = String(v).trim();
  if (!s) return [];
  if (s.startsWith("[")) return JSON.parse(s) as unknown[];
  return s.split(",").map((x) => {
    const t = x.trim();
    if (/^-?\d+$/.test(t)) return Number(t);
    if (t === "true" || t === "false") return t === "true";
    return t;
  });
}

function packageFromPath(input: string): unknown {
  const abs = path.resolve(input);
  const st = fs.statSync(abs);
  if (st.isDirectory()) {
    if (fs.existsSync(path.join(abs, "programs"))) return new Store(abs).exportProject();
    const graphsDir = fs.existsSync(path.join(abs, "graphs")) ? path.join(abs, "graphs") : abs;
    const files = fs.readdirSync(graphsDir).filter((f) => f.endsWith(".json")).sort();
    const programs: unknown[] = [];
    for (const f of files) {
      const raw = JSON.parse(fs.readFileSync(path.join(graphsDir, f), "utf8")) as unknown;
      if (!raw || typeof raw !== "object") continue;
      const rec = raw as Record<string, unknown>;
      if (rec.format === "ordaxis/project@1") return raw;
      if (rec.format !== "ordaxis/graph@1") continue;
      const program = asProgram(raw);
      const check = checkProgram(program);
      if (!check.ok) throw new Error(`graph ${f} is not well-formed: ${check.errors[0]?.en ?? "invalid"}`);
      programs.push({
        id: program.id,
        title: program.title,
        revisions: [{ rev: 1, hash: programHash(program), time: new Date().toISOString(), author: "seed", note: `imported from ${f}`, summary: `imported · ${check.units.length} units`, program }],
      });
    }
    if (!programs.length) throw new Error("the folder contains no ORDAXIS graphs or project package");
    const pname = path.basename(abs);
    const pid = pname.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "") || "imported";
    return { format: "ordaxis/project@1", id: pid, title: { en: pname, zh: pname }, version: VERSION, exportedAt: new Date().toISOString(), assets: [], programs };
  }
  const parsed = JSON.parse(fs.readFileSync(abs, "utf8")) as unknown;
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && (parsed as Record<string, unknown>).format === "ordaxis/project@1") return parsed;
  const program = asProgram(parsed);
  const check = checkProgram(program);
  if (!check.ok) throw new Error(`graph is not well-formed: ${check.errors[0]?.en ?? "invalid"}`);
  return {
    format: "ordaxis/project@1",
    id: "imported",
    title: program.title,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    assets: [],
    programs: [{
      id: program.id,
      title: program.title,
      revisions: [{ rev: 1, hash: programHash(program), time: new Date().toISOString(), author: "seed", note: `imported from ${path.basename(abs)}`, summary: `imported · ${check.units.length} units`, program }],
    }],
  };
}

function renderUnit(u: Unit, lang: Lang, depth: number): string {
  const pad = (n: number): string => "  ".repeat(n);
  const tr = (en: string, zh: string): string => (lang === "zh" ? zh : en);
  const line = (b: Block): string => {
    switch (b.k) {
      case "act": return `${b.note ? i18nText(b.note, lang) : b.op}${b.op === "core/set" && b.into ? "  " + b.into + " ← " + exprText(b.args.value ?? { lit: null }) : ""}`;
      case "call": return `call ${b.unit}(${argText(b.args)})${b.into ? " → " + b.into : ""}`;
      case "if": return `${tr("if", "若")} ${exprText(b.cond)}`;
      case "loop": return `${tr("while", "当")} ${exprText(b.while)}`;
      case "case": return `${tr("case", "分情况")} ${exprText(b.on)}`;
      case "ret": return `${tr("end", "结束")} ${exprText(b.value)}`;
    }
  };
  const walk = (seq: Block[], level: number, prefix: string): string => {
    let out = "";
    for (const b of seq) {
      const head = pad(level) + prefix + line(b);
      if (b.k === "if") {
        out += head + "\n";
        out += walk(b.then, level + 1, "yes ");
        out += walk(b.else, level + 1, "no  ");
      } else if (b.k === "loop") {
        out += head + "\n";
        out += walk(b.body, level + 1, "");
      } else if (b.k === "case") {
        out += head + "\n";
        for (const arm of b.arms) {
          out += pad(level + 1) + "when " + JSON.stringify(arm.when) + "\n";
          out += walk(arm.body, level + 2, "");
        }
        out += pad(level + 1) + "else\n" + walk(b.else, level + 2, "");
      } else out += head + "\n";
    }
    return out;
  };
  return `${u.id}(${u.params.map((p) => p.name + ": " + p.ty).join(", ")}) → ${u.result}\n` + walk(u.body, 1, "");
}

function doctor(): void {
  const rows: [string, boolean, string][] = [];
  const major = Number(process.versions?.node?.split(".")[0] ?? 0);
  rows.push(["node ≥ 26 (native TypeScript)", major >= 26, `node ${process.versions?.node ?? "?"} · ICU ${process.versions?.icu ?? "?"} · Unicode ${process.versions?.unicode ?? "?"}`]);
  const rel = osRelease();
  rows.push(["Debian GNU/Linux", /debian/i.test(rel), rel]);
  const dir = process.env.ORDAXIS_DATA ?? path.join(os.homedir(), ".local", "share", "ordaxis");
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, ".doctor-" + process.pid);
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe);
    rows.push(["data directory writable", true, dir]);
  } catch (e) {
    rows.push(["data directory writable", false, `${dir}: ${(e as Error).message}`]);
  }
  const has = (f: string): boolean => fs.existsSync(path.join(ROOT, f));
  rows.push(["kernel sources", has("src/kernel/machine.ts"), "src/kernel"]);
  rows.push(["seed graphs", has("graphs"), path.join(ROOT, "graphs")]);
  rows.push(["workspace assets", has("public/index.html") && has("src/web/app.ts"), "public · src/web"]);
  rows.push(["MCP dispatcher", true, `${METHOD_NAMES.length} methods`]);
  let manifestVersion = "";
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "release.json"), "utf8")) as { version?: unknown };
    if (typeof raw.version === "string") manifestVersion = raw.version;
  } catch { /* missing manifest */ }
  rows.push(["release manifest", manifestVersion !== "", manifestVersion ? `version ${manifestVersion}` : "release.json missing"]);
  const legacyDir = path.join(process.env.ORDAXIS_LEGACY_PREFIX ?? "/usr/local", "lib", "ordaxis");
  const legacyBin = path.join(process.env.ORDAXIS_LEGACY_PREFIX ?? "/usr/local", "bin", "ordaxis");
  if (fs.existsSync(legacyDir) || fs.existsSync(legacyBin)) {
    let legacyVer = "unknown";
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(legacyDir, "package.json"), "utf8")) as { version?: string };
      if (pkg.version) legacyVer = pkg.version;
    } catch { /* absent */ }
    const same = path.resolve(legacyDir) === path.resolve(ROOT);
    if (!same || legacyVer !== VERSION) {
      process.stdout.write(`WARN  ${"legacy installation".padEnd(36)} ${legacyDir} reports ${legacyVer}; this runtime is ${VERSION}.\n      Remove the old /usr/local copy with its original uninstaller; install current ORDAXIS with the curl script or precompiled binary.\n`);
    }
  }
  for (const [name, ok, detail] of rows) process.stdout.write(`${ok ? "OK  " : "FAIL"} ${name.padEnd(36)} ${detail}\n`);
  const bad = rows.filter((r) => !r[1]);
  if (bad.length) {
    process.stdout.write(`\n${bad.length} check(s) failed\n`);
    process.exit(1);
  }
  process.stdout.write("\nORDAXIS is ready on this machine.\n");
}

main();
