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
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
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
ordaxis update  --check [--manifest FILE]                       check for an available release
ordaxis update  --apply FILE.deb                                verify and install a .deb update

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
      case "serve": {
        const api = apiFrom(flags);
        const port = Number(flags.port ?? process.env.PORT ?? 7787);
        const host = typeof flags.host === "string" ? flags.host : "127.0.0.1";
        serve(api, { host, port });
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
      case "update": {
        update(flags);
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

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(/[.-]/).map((x) => Number(x) || 0);
  const pb = b.replace(/^v/i, "").split(/[.-]/).map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

function readManifest(pathOrEmpty: string): { version?: string; package?: string; sha256?: string; notes?: string } {
  const file = pathOrEmpty || path.join(ROOT, "release.json");
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    return {
      version: typeof raw.version === "string" ? raw.version : undefined,
      package: typeof raw.package === "string" ? raw.package : undefined,
      sha256: typeof raw.sha256 === "string" ? raw.sha256 : undefined,
      notes: typeof raw.notes === "string" ? raw.notes : undefined,
    };
  } catch {
    return {};
  }
}

function sha256File(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function update(flags: Record<string, string | boolean>): void {
  if (typeof flags.apply === "string") {
    const file = flags.apply;
    if (!fs.existsSync(file)) fail("update package not found", file);
    const manifest = readManifest(typeof flags.manifest === "string" ? flags.manifest : "");
    if (!manifest.sha256 || !/^[0-9a-f]{64}$/i.test(manifest.sha256)) {
      fail("update manifest has no sha256 checksum", "refusing to install an unverified package; add a 64-hex sha256 to release.json or --manifest");
    }
    const sum = sha256File(file);
    if (manifest.sha256.toLowerCase() !== sum) {
      fail("update checksum mismatch", `expected ${manifest.sha256}, got ${sum}`);
    }
    const info = spawnSync("dpkg-deb", ["-f", file, "Package", "Version"], { encoding: "utf8" });
    if ((info.status ?? 1) !== 0) fail("not a readable Debian package", info.stderr || file);
    const fields = new Map<string, string>();
    for (const line of info.stdout.split("\n")) {
      const at = line.indexOf(":");
      if (at > 0) fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
    }
    if (fields.get("Package") !== "ordaxis") fail("update is not an ORDAXIS package", `found package: ${fields.get("Package") ?? "?"}`);
    if (manifest.version && compareVersions(fields.get("Version") ?? "", manifest.version) !== 0) {
      fail("update package version does not match the manifest", `manifest ${manifest.version}, package ${fields.get("Version") ?? "?"}`);
    }
    const r = spawnSync("dpkg", ["-i", file], { encoding: "utf8" });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    if ((r.status ?? 1) !== 0) fail("could not install the update", "run as root or use: sudo dpkg -i " + file);
    process.stdout.write("ORDAXIS update installed.\n");
    return;
  }
  const manifest = readManifest(typeof flags.manifest === "string" ? flags.manifest : "");
  const available = manifest.version ?? VERSION;
  const cmp = compareVersions(available, VERSION);
  process.stdout.write(`installed  ${VERSION}\n`);
  process.stdout.write(`available  ${available}\n`);
  if (cmp > 0) {
    process.stdout.write(`update available${manifest.package ? `: ${manifest.package}` : ""}\n`);
    if (manifest.notes) process.stdout.write(`${manifest.notes}\n`);
    if (typeof flags.apply !== "string") process.stdout.write("Apply with: ordaxis update --apply dist/" + (manifest.package ?? "ordaxis.deb") + "\n");
  } else {
    process.stdout.write("ORDAXIS is up to date.\n");
  }
  process.stdout.write("Data migration: untouched/legacy seeds are upgraded on start; valid user revisions are preserved (older compatible copies are quarantined).\n");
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
  const manifest = readManifest("");
  rows.push(["release manifest", !!manifest.version, manifest.version ? `version ${manifest.version}` : "release.json missing"]);
  rows.push(["desktop launcher", has("bin/ordaxis-launcher") && has("packaging/ordaxis.desktop"), "bin/ordaxis-launcher · packaging/ordaxis.desktop"]);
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
      process.stdout.write(`WARN  ${"legacy installation".padEnd(36)} ${legacyDir} reports ${legacyVer}; this runtime is ${VERSION}.\n      Run sudo ./install.sh to replace it or sudo ./uninstall.sh to remove it.\n`);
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
