// The dispatcher: one method table, three transports.
//
// The workspace, the CLI and MCP all call `Api.call`. There is no second path
// that could interpret a program differently, and therefore no way for an agent
// edit and a human edit to mean different things.

import fs from "node:fs";
import path from "node:path";
import { type I18n, type Lang, type Program, exprText, isLang, idOk, programHash, unitById, walkBlocks } from "./ir.ts";
import { checkProgram, explain, diagnosticsIn, type CheckResult } from "./validate.ts";
import { layout, overview, type LayoutResult } from "./layout.ts";
import { allOps, describeOp, type OpDef } from "./ops.ts";
import { API_METHODS, METHOD_NAMES, isTheme } from "./rules.ts";
import { Store, type GraphRecord, type SessionState } from "./store.ts";
import { Run, DEFAULT_MAX_STEPS, type RunState, type RuntimeHost } from "./machine.ts";
import { applyOps, type PatchOp, type PatchDiff } from "./patch.ts";
import { diffPrograms } from "./diff.ts";
import { SELF_ID, selfModel, selfModelHash, selfModelSummary, kernelDescription, VERSION } from "./model.ts";
import { runSelfChecks, type SelfCheckItem } from "./conformance.ts";
import { valueOfLiteral, eqValue } from "./value.ts";
import { parseTy, tyOfValue, unify } from "./types.ts";
import { optimizeProgram } from "./optimize.ts";

export class ApiError extends Error {
  code: string;
  en: string;
  zh: string;
  details: unknown;
  constructor(code: string, en: string, zh: string, details?: unknown) {
    super(en);
    this.code = code;
    this.en = en;
    this.zh = zh;
    this.details = details ?? null;
  }
}

export interface ApiEvent {
  type: "revision" | "session" | "run" | "deleted";
  id: string;
  revision?: number;
  hash?: string;
  author?: string;
}

export type ApiTransport = "internal" | "http" | "mcp" | "cli";

export class Api {
  store: Store;
  private transport: ApiTransport = "internal";
  private runs = new Map<string, Run>();
  private seq = 0;
  private listeners: ((e: ApiEvent) => void)[] = [];
  private cache = new Map<string, string>();
  private layoutCache = new Map<string, string>();

  constructor(store: Store) {
    this.store = store;
  }

  onEvent(fn: (e: ApiEvent) => void): void {
    this.listeners.push(fn);
  }

  private emit(e: ApiEvent): void {
    for (const fn of this.listeners) fn(e);
  }

  call(method: string, params: Record<string, unknown> = {}, transport: ApiTransport = "internal"): unknown {
    const prev = this.transport;
    this.transport = transport;
    try {
      return this.dispatch(method, params);
    } finally {
      this.transport = prev;
    }
  }

  private revisionAuthor(requested: unknown, fallback: "human" | "agent" = "human"): "human" | "agent" | "graph" {
    if (this.transport === "http") return "human";
    if (this.transport === "mcp") return "agent";
    if (requested === "agent" || requested === "human" || requested === "graph") return requested;
    return fallback;
  }

  private dispatch(method: string, params: Record<string, unknown> = {}): unknown {
    if (!METHOD_NAMES.includes(method)) throw new ApiError("E-METHOD", `unknown method: ${method}`, `未知方法：${method}`);
    switch (method) {
      case "system.info":
        return this.info();
      case "system.kernel":
        return this.kernel();
      case "system.registry":
        return this.registry(this.lang(params));
      case "system.selfcheck":
        return this.selfcheck();
      case "graph.list":
        return this.list();
      case "graph.read":
        return this.read(this.id(params), params);
      case "graph.layout":
        return this.layoutOf(this.id(params), this.unit(params), this.lang(params), this.depth(params));
      case "graph.view":
        return this.view(params);
      case "graph.explain":
        return this.explainOf(this.id(params), this.str(params, "block"), this.lang(params));
      case "graph.validate":
        return this.validate(params);
      case "graph.optimize":
        return this.optimize(this.id(params), params);
      case "graph.patch":
        return this.patch(this.id(params), params);
      case "graph.revert":
        return this.revert(this.id(params), this.int(params, "revision", 1, 2_147_483_647, 1));
      case "graph.delete":
        return this.graphDelete(params);
      case "graph.create":
        return this.create(params);
      case "graph.diff":
        return this.graphDiff(this.id(params), params);
      case "graph.rename":
        return this.graphRename(this.id(params), params);
      case "project.info":
        return this.store.projectInfo();
      case "project.export":
        return this.projectExport(params);
      case "project.import":
        return this.projectImport(params);
      case "project.search":
        return this.projectSearch(params);
      case "project.refactor":
        return this.projectRefactor(params);
      case "run.start":
        return this.runStart(params);
      case "run.step":
        return this.runStep(this.str(params, "run"), this.int(params, "n", 1, 50_000, 1));
      case "run.finish":
        return this.runFinish(this.str(params, "run"), this.int(params, "maxSteps", 1, 10_000_000, DEFAULT_MAX_STEPS));
      case "run.state":
        return this.runState(this.str(params, "run"));
      case "lesson.list":
        return this.lessons();
      case "lesson.check":
        return this.lessonCheck(this.id(params));
      case "session.get":
        return this.session();
      case "session.put":
        return this.sessionPut(params);
      default:
        throw new ApiError("E-METHOD", `unknown method: ${method}`, `未知方法：${method}`);
    }
  }

  // ------------------------------------------------------------------ params

  private lang(p: Record<string, unknown>): Lang {
    const l = p.lang ?? "en";
    if (!isLang(l)) throw new ApiError("E-LANG", "only English and Chinese are supported", "仅支持英文和中文");
    return l;
  }
  private id(p: Record<string, unknown>): string {
    return this.str(p, "id");
  }
  private unit(p: Record<string, unknown>): string {
    return this.optStr(p, "unit") ?? "";
  }
  private depth(p: Record<string, unknown>): number {
    const d = this.optNum(p, "depth") ?? 1;
    return Math.max(0, Math.min(3, Math.round(d)));
  }
  private str(p: Record<string, unknown>, key: string): string {
    const v = p[key];
    if (typeof v !== "string" || !v) throw new ApiError("E-PARAM", `missing parameter ${key}`, `缺少参数 ${key}`);
    return v;
  }
  private optStr(p: Record<string, unknown>, key: string): string | undefined {
    const v = p[key];
    return typeof v === "string" && v ? v : undefined;
  }
  private optNum(p: Record<string, unknown>, key: string): number | undefined {
    const v = p[key];
    if (v === undefined) return undefined;
    if (typeof v !== "number" || !Number.isFinite(v)) throw new ApiError("E-PARAM", `parameter ${key} must be a finite number`, `参数 ${key} 必须是有限数字`);
    return v;
  }
  private int(p: Record<string, unknown>, key: string, min: number, max: number, fallback: number): number {
    const v = p[key];
    if (v === undefined) return fallback;
    if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v)) {
      throw new ApiError("E-PARAM", `parameter ${key} must be an integer`, `参数 ${key} 必须是整数`);
    }
    if (v < min || v > max) throw new ApiError("E-PARAM", `parameter ${key} must be between ${min} and ${max}`, `参数 ${key} 必须在 ${min} 到 ${max} 之间`);
    return v;
  }

  // ------------------------------------------------------------------ programs

  programOf(id: string): { program: Program; revision: number; hash: string; derived: boolean; log: GraphRecord["log"] } {
    if (id === SELF_ID) {
      const p = selfModel();
      return { program: p, revision: 0, hash: selfModelHash(), derived: true, log: [] };
    }
    if (!idOk(id)) throw new ApiError("E-PARAM", `invalid program id: ${id}`, `非法程序编号：${id}`);
    const rec = this.store.get(id);
    if (!rec) throw new ApiError("E-NOT-FOUND", `no such program: ${id}`, `不存在该程序：${id}`);
    return { program: rec.program, revision: rec.revision, hash: rec.hash, derived: false, log: rec.log };
  }

  checkOf(program: Program): CheckResult {
    const key = programHash(program);
    const hit = this.cache.get(key);
    // Serialized snapshots keep derived observations immutable at the API
    // boundary: mutating a returned view/check cannot poison later calls.
    if (hit !== undefined) return JSON.parse(hit) as CheckResult;
    const c = checkProgram(program);
    if (this.cache.size > 60) this.cache.clear();
    this.cache.set(key, JSON.stringify(c));
    return c;
  }

  private renderLayout(rec: { program: Program; hash: string }, unit: string, lang: Lang, depth: number): LayoutResult {
    const key = `${rec.hash}|${unit}|${lang}|${depth}`;
    const hit = this.layoutCache.get(key);
    if (hit !== undefined) return JSON.parse(hit) as LayoutResult;
    const l = layout(rec.program, unit, lang, depth);
    if (this.layoutCache.size > 64) this.layoutCache.clear();
    this.layoutCache.set(key, JSON.stringify(l));
    return l;
  }

  info(): Record<string, unknown> {
    const list = this.list();
    return {
      name: "ORDAXIS",
      version: VERSION,
      platform: platformName(),
      osRelease: osRelease(),
      languages: ["en", "zh"],
      dataDir: this.store.dir,
      programs: list.length,
      derived: [{ id: SELF_ID, title: selfModel().title }],
      selfModel: selfModelSummary(),
      transports: ["http", "mcp-stdio", "cli"],
      depths: 4,
      runtime: {
        node: process.version,
        v8: process.versions.v8 ?? "",
        icu: process.versions.icu ?? "",
        unicode: process.versions.unicode ?? "",
      },
      engine: {
        values: "six shapes; arbitrary-precision values with explicit resource budgets",
        typing: "unification with type variables",
        execution: "explicit control-flow graph, one icon per step",
        identity: "sha256 of canonical graph JSON",
      },
    };
  }

  kernel(): Record<string, unknown> {
    return { ...kernelDescription(), selfModel: selfModelSummary() };
  }

  registry(lang: Lang): Record<string, unknown> {
    const cats: Record<string, OpDef[]> = {};
    for (const op of allOps()) {
      (cats[op.cat] ??= []).push(op);
    }
    return {
      lang,
      ops: allOps().map((o) => describeOp(o, lang)),
      categories: Object.entries(cats).map(([id, ops]) => ({ id, ops: ops.map((o) => o.name) })),
    };
  }

  list(): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = this.store.list().map((s) => ({ ...s }));
    const m = selfModel();
    const c = this.checkOf(m);
    out.push({
      id: SELF_ID,
      title: m.title,
      revision: 0,
      hash: selfModelHash(),
      units: m.units.length,
      icons: c.units.reduce((a, u) => a + u.icons, 0),
      runnable: c.runnable,
      draft: false,
      task: null,
      author: "system",
      note: "derived from the live kernel",
      derived: true,
    });
    return out;
  }

  read(id: string, p: Record<string, unknown>): Record<string, unknown> {
    const lang = this.lang(p);
    const rec = this.programOf(id);
    const check = this.checkOf(rec.program);
    const total = rec.log.length;
    const limit = this.int(p, "historyLimit", 1, 500, 100);
    const offset = this.int(p, "historyOffset", 0, 2_147_483_647, 0);
    const end = Math.max(0, total - offset);
    const start = Math.max(0, end - limit);
    const page = rec.log.slice(start, end);
    return {
      program: rec.program,
      id,
      revision: rec.revision,
      hash: rec.hash,
      derived: rec.derived,
      history: page,
      historyTotal: total,
      historyOffset: offset,
      historyLimit: limit,
      historyHasMore: start > 0,
      check: {
        ok: check.ok,
        runnable: check.runnable,
        errors: diagnosticsIn({ ...check, drafts: [], warnings: [] }, lang),
        drafts: diagnosticsIn({ ...check, errors: [], warnings: [] }, lang),
        units: check.units,
        hash: check.hash,
      },
    };
  }

  layoutOf(id: string, unit: string, lang: Lang, depth: number): Record<string, unknown> {
    const rec = this.programOf(id);
    const check = this.checkOf(rec.program);
    const u = unit || rec.program.entry;
    const l = this.renderLayout(rec, u, lang, depth);
    return {
      layout: l,
      hash: l.hash,
      program: { id, revision: rec.revision, hash: rec.hash, derived: rec.derived },
      units: check.units,
      diagnostics: diagnosticsIn(check, lang),
    };
  }

  view(p: Record<string, unknown>): Record<string, unknown> {
    const id = this.id(p);
    const lang = this.lang(p);
    const depth = this.depth(p);
    const rec = this.programOf(id);
    const check = this.checkOf(rec.program);
    const unit = this.unit(p) || rec.program.entry;
    const base = {
      id,
      lang,
      depth,
      revision: rec.revision,
      hash: rec.hash,
      derived: rec.derived,
      title: rec.program.title,
      entry: rec.program.entry,
      units: check.units,
      task: rec.program.task ?? null,
      checks: rec.program.checks ?? [],
      components: rec.program.components ?? [],
      diagnostics: diagnosticsIn(check, lang),
      runnable: check.runnable,
      replayable: replaySafe(rec.program),
    };
    if (depth === 0) {
      const o = overview(rec.program, lang);
      return { ...base, mode: "overview", overview: o, laidOut: null };
    }
    const l = this.renderLayout(rec, unit, lang, depth);
    const icons = depth >= 2 ? pickIcons(check, lang) : pickBlanks(check, lang);
    let run: RunState | null = null;
    const runId = this.optStr(p, "run");
    if (runId && depth >= 3) {
      const r = this.runs.get(runId);
      if (r) run = r.state();
    }
    return {
      ...base,
      mode: "unit",
      unit,
      overview: null,
      laidOut: l,
      icons,
      run,
    };
  }

  explainOf(id: string, block: string, lang: Lang): Record<string, unknown> {
    const rec = this.programOf(id);
    const info = explain(rec.program, block, lang);
    const check = this.checkOf(rec.program);
    return {
      ...info,
      diagnostics: [...check.errors, ...check.drafts, ...check.warnings]
        .filter((d) => d.block === block)
        .map((d) => ({ severity: d.severity, rule: d.rule, message: lang === "zh" ? d.zh : d.en })),
    };
  }

  validate(p: Record<string, unknown>): Record<string, unknown> {
    const lang = this.lang(p);
    const candidate = p.program;
    let program: Program;
    if (candidate && typeof candidate === "object") program = candidate as Program;
    else program = this.programOf(this.id(p)).program;
    const check = checkProgram(program);
    return {
      ok: check.ok,
      runnable: check.runnable,
      hash: check.hash,
      units: check.units,
      diagnostics: diagnosticsIn(check, lang),
    };
  }

  optimize(id: string, p: Record<string, unknown>): Record<string, unknown> {
    const rec = this.programOf(id);
    const check = this.checkOf(rec.program);
    if (!check.ok) {
      throw new ApiError("E-NOT-RUNNABLE", "this graph is not well-formed; fix diagnostics before optimizing", "该图不良构；请先修复诊断再优化", diagnosticsIn(check, "en"));
    }
    const res = optimizeProgram(rec.program);
    const out: Record<string, unknown> = {
      id,
      changed: res.changed,
      beforeHash: res.beforeHash,
      afterHash: res.afterHash,
      steps: res.steps,
      check: res.check,
      program: res.program,
    };
    if (p.apply === true) {
      if (rec.derived) throw new ApiError("E-DERIVED", "the self-model is derived; optimize a real stored program instead", "自描述是派生的；请优化真实存储的程序");
      const author = this.revisionAuthor(p.author, "human");
      const note = this.optStr(p, "note") ?? `optimize: ${res.steps.length} constant fold(s)`;
      const committed = this.store.commit(id, res.program, author, note);
      this.emit({ type: "revision", id, revision: committed.record.revision, hash: committed.record.hash, author });
      out.applied = { revision: committed.record.revision, hash: committed.record.hash };
    }
    return out;
  }

  private graphDiff(id: string, p: Record<string, unknown>): Record<string, unknown> {
    const rec = this.programOf(id);
    const headRev = rec.revision;
    const headIdx = rec.log.findIndex((e) => e.rev === headRev);
    const priorEntry = headIdx > 0 ? rec.log[headIdx - 1] : rec.log.length > 1 ? rec.log[rec.log.length - 2] : rec.log[rec.log.length - 1];
    const fromRev = p.from !== undefined ? this.int(p, "from", 1, 2_147_483_647, headRev) : (priorEntry?.rev ?? headRev);
    const toRev = p.to !== undefined ? this.int(p, "to", 1, 2_147_483_647, headRev) : headRev;
    let before: Program;
    let after: Program;
    try {
      before = this.store.revisionProgram(id, fromRev);
      after = this.store.revisionProgram(id, toRev);
    } catch (e) {
      throw new ApiError("E-PARAM", `cannot read revision: ${(e as Error).message}`, `无法读取版本：${(e as Error).message}`);
    }
    const diff = diffPrograms(before, after);
    return {
      id,
      from: { revision: fromRev, hash: programHash(before) },
      to: { revision: toRev, hash: programHash(after) },
      ...diff,
    };
  }

  private graphRename(id: string, p: Record<string, unknown>): Record<string, unknown> {
    const rec = this.programOf(id);
    if (rec.derived) throw new ApiError("E-DERIVED", "the self-model cannot be renamed", "自描述不能被重命名");
    const newId = typeof p.newId === "string" && p.newId.trim() ? p.newId.trim() : id;
    if (!idOk(newId)) throw new ApiError("E-PARAM", `invalid program id: ${newId}`, `非法程序编号：${newId}`);
    if (newId === "system") throw new ApiError("E-RESERVED", "system is reserved", "system 是保留编号");
    if (newId !== id && (this.store.get(newId) || fs.existsSync(path.join(this.store.programDir(newId), "head.json")))) {
      throw new ApiError("E-CREATE", `program already exists: ${newId}`, `程序已存在：${newId}`);
    }
    let title: I18n | undefined;
    if (p.title !== undefined) {
      const t = p.title;
      if (typeof t === "string" && t.trim()) title = { en: t.trim(), zh: t.trim() };
      else if (t && typeof t === "object" && !Array.isArray(t)) {
        const tt = t as Record<string, unknown>;
        if (typeof tt.en === "string" && tt.en.trim() && typeof tt.zh === "string" && tt.zh.trim()) title = { en: tt.en.trim(), zh: tt.zh.trim() };
        else throw new ApiError("E-PARAM", "title needs non-empty English and Chinese text", "标题需要非空的英文与中文文本");
      } else throw new ApiError("E-PARAM", "title needs non-empty English and Chinese text", "标题需要非空的英文与中文文本");
    }
    const author = this.revisionAuthor(p.author, "human");
    try {
      const out = this.store.renameProgram(id, newId, title, author === "graph" ? "human" : author);
      this.layoutCache.clear();
      this.emit({ type: "revision", id: newId, revision: out.record.revision, hash: out.record.hash, author });
      for (const affectedId of out.affected ?? []) {
        const aff = this.store.get(affectedId);
        if (aff) this.emit({ type: "revision", id: affectedId, revision: aff.revision, hash: aff.hash, author });
      }
      return {
        id: newId,
        previousId: id,
        revision: out.record.revision,
        hash: out.record.hash,
        title: out.record.program.title,
        affected: out.affected ?? [],
      };
    } catch (e) {
      const msg = (e as Error).message;
      throw new ApiError("E-RENAME", msg, `重命名被拒绝：${msg}`);
    }
  }

  private graphDelete(p: Record<string, unknown>): Record<string, unknown> {
    const id = this.id(p);
    if (id === SELF_ID || id === "system") throw new ApiError("E-RESERVED", `${id} is reserved and cannot be deleted`, `${id} 是保留编号，不能删除`);
    if (p.confirm !== true) {
      throw new ApiError("E-CONFIRM", "deleting a program requires explicit confirm: true", "删除程序需要显式 confirm: true");
    }
    const rec = this.store.get(id);
    if (!rec) throw new ApiError("E-NOT-FOUND", `no such program: ${id}`, `不存在该程序：${id}`);
    const trash = p.trash === true;
    try {
      const out = this.store.deleteProgram(id, { trash });
      this.cache.clear();
      this.layoutCache.clear();
      this.emit({ type: "deleted", id });
      return { deleted: id, trashed: out.trashed, recoverable: out.trashed !== null, sessionCleared: out.sessionCleared };
    } catch (e) {
      const msg = (e as Error).message;
      throw new ApiError("E-DELETE", msg, `无法删除程序：${msg}`);
    }
  }

  private projectSearch(p: Record<string, unknown>): Record<string, unknown> {
    const raw = typeof p.query === "string" ? p.query.trim() : "";
    if (!raw) throw new ApiError("E-PARAM", "query must be a non-empty string", "query 必须是非空文本");
    const q = raw.toLowerCase();
    const limit = this.int(p, "limit", 1, 500, 200);
    let ids: string[];
    if (p.programs !== undefined) {
      if (!Array.isArray(p.programs) || !p.programs.every((x) => typeof x === "string")) {
        throw new ApiError("E-PARAM", "programs must be a list of program ids", "programs 必须是程序编号列表");
      }
      ids = p.programs as string[];
    } else {
      ids = this.store.list().map((s) => s.id);
    }
    const hits: Record<string, unknown>[] = [];
    let truncated = false;
    const add = (program: string, unit: string, block: string | null, kind: string, field: string, text: string): boolean => {
      if (!text.toLowerCase().includes(q)) return true;
      if (hits.length >= limit) {
        truncated = true;
        return false;
      }
      hits.push({ program, unit, block, kind, field, text: text.length > 180 ? text.slice(0, 177) + "…" : text });
      return true;
    };
    const scanExpr = (program: string, unit: string, block: string, field: string, e: import("./ir.ts").Expr): boolean => {
      const t = exprText(e);
      if (!add(program, unit, block, "expression", field, t)) return false;
      if ("op" in e) for (const a of e.args) if (!scanExpr(program, unit, block, field, a)) return false;
      return true;
    };
    let scanned = 0;
    for (const id of ids) {
      if (id === SELF_ID || id === "system") continue;
      const rec = this.store.get(id);
      if (!rec) continue;
      scanned += 1;
      const p0 = rec.program;
      if (!add(id, "", null, "program", "id", p0.id)) break;
      if (!add(id, "", null, "program", "title.en", p0.title.en)) break;
      if (!add(id, "", null, "program", "title.zh", p0.title.zh)) break;
      for (const c of p0.components ?? []) {
        if (!add(id, "", null, "component", "id", c.id)) break;
        if (!add(id, "", null, "component", "title", c.title.en + " / " + c.title.zh)) break;
      }
      for (const u of p0.units) {
        if (!add(id, u.id, null, "unit", "id", u.id)) break;
        if (!add(id, u.id, null, "unit", "title", u.title.en + " / " + u.title.zh)) break;
        for (const prm of u.params) {
          if (!add(id, u.id, null, "parameter", "name", `${prm.name}: ${prm.ty}`)) break;
        }
        walkBlocks(u.body, (b) => {
          if (hits.length >= limit) return;
          add(id, u.id, b.id, b.k, "id", b.id);
          const note = (b as { note?: I18n }).note;
          if (note) add(id, u.id, b.id, b.k, "note", note.en + " / " + note.zh);
          if (b.k === "act") {
            add(id, u.id, b.id, b.k, "op", b.op);
            if (b.into) add(id, u.id, b.id, b.k, "into", b.into);
            for (const [k, e] of Object.entries(b.args)) scanExpr(id, u.id, b.id, k, e);
          } else if (b.k === "call") {
            add(id, u.id, b.id, b.k, "unit", b.unit);
            if (b.into) add(id, u.id, b.id, b.k, "into", b.into);
            for (const [k, e] of Object.entries(b.args)) scanExpr(id, u.id, b.id, k, e);
          } else if (b.k === "if") scanExpr(id, u.id, b.id, "cond", b.cond);
          else if (b.k === "loop") scanExpr(id, u.id, b.id, "while", b.while);
          else if (b.k === "case") scanExpr(id, u.id, b.id, "on", b.on);
          else if (b.k === "ret") scanExpr(id, u.id, b.id, "value", b.value);
        });
        if (hits.length >= limit) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }
    return { query: raw, hits, total: hits.length, truncated, programsScanned: scanned };
  }

  private projectRefactor(p: Record<string, unknown>): Record<string, unknown> {
    const kind = p.kind;
    if (kind !== "rename-unit" && kind !== "rename-var-all") {
      throw new ApiError("E-PARAM", "kind must be rename-unit or rename-var-all", "kind 必须是 rename-unit 或 rename-var-all");
    }
    const from = this.str(p, "from");
    const to = this.str(p, "to");
    const apply = p.apply === true;
    const rawAuthor = this.revisionAuthor(p.author, "human");
    const author: "human" | "agent" = rawAuthor === "agent" ? "agent" : "human";
    const note = this.optStr(p, "note") ?? `project refactor ${kind}: ${from} -> ${to}`;
    let ids: string[];
    if (p.programs === undefined || p.programs === "all") {
      ids = this.store.list().map((s) => s.id);
    } else if (Array.isArray(p.programs) && p.programs.every((x) => typeof x === "string")) {
      ids = p.programs as string[];
    } else {
      throw new ApiError("E-PARAM", "programs must be a list of ids or 'all'", "programs 必须是编号列表或 'all'");
    }
    const op: PatchOp = kind === "rename-unit" ? { op: "rename-unit", from, to } : { op: "rename-var-all", from, to };
    type Prepared = { id: string; program: Program; before: string; after: string; diff: PatchDiff; baseRevision: number };
    const prepared: Prepared[] = [];
    const skipped: string[] = [];
    for (const id of ids) {
      if (id === SELF_ID || id === "system") continue;
      const rec = this.store.get(id);
      if (!rec) continue;
      try {
        const out = applyOps(rec.program, [op]);
        if (programHash(out.program) === rec.hash) {
          skipped.push(id);
          continue;
        }
        const check = checkProgram(out.program);
        if (!check.ok) throw new Error(`${check.errors[0]?.rule ?? ""} ${check.errors[0]?.en ?? "invalid program"}`);
        prepared.push({ id, program: out.program, before: rec.hash, after: programHash(out.program), diff: out.diff, baseRevision: rec.revision });
      } catch (e) {
        const msg = (e as Error).message;
        if (kind === "rename-unit" && /no such unit/.test(msg)) {
          skipped.push(id);
          continue;
        }
        if (kind === "rename-var-all" && /no such name/.test(msg)) {
          skipped.push(id);
          continue;
        }
        throw new ApiError("E-PATCH", `${id}: ${msg}`, `${id}：图编辑被拒绝：${msg}`);
      }
    }
    const changes: Record<string, unknown>[] = [];
    let committed: { record: GraphRecord }[] = [];
    if (apply && prepared.length) {
      try {
        committed = this.store.commitManyAtomic(prepared.map((pItem) => ({
          id: pItem.id,
          program: pItem.program,
          author,
          note,
          diff: pItem.diff,
          baseRevision: pItem.baseRevision,
        })));
      } catch (e) {
        const msg = (e as Error).message;
        throw new ApiError("E-PATCH", `project refactor rejected: ${msg}`, `项目重构被拒绝：${msg}`);
      }
      for (const out of committed) this.emit({ type: "revision", id: (out.record as GraphRecord).program.id, revision: out.record.revision, hash: out.record.hash, author });
    }
    prepared.forEach((item, i) => {
      const change: Record<string, unknown> = {
        id: item.id,
        beforeHash: item.before,
        afterHash: item.after,
        diff: item.diff,
      };
      if (apply) {
        const recOut = committed[i]?.record;
        change.revision = recOut?.revision;
        change.hash = recOut?.hash;
      }
      changes.push(change);
    });
    return {
      kind,
      from,
      to,
      applied: apply,
      changes,
      skipped,
      summary: `${changes.length} program(s) ${apply ? "changed" : "would change"}; ${skipped.length} skipped`,
    };
  }

  patch(id: string, p: Record<string, unknown>): Record<string, unknown> {
    const rec = this.programOf(id);
    if (rec.derived) throw new ApiError("E-DERIVED", "the self-model is derived; patch the real program instead", "自描述是派生的；请修改真实程序");
    const raw = p.ops;
    if (!Array.isArray(raw)) throw new ApiError("E-PARAM", "ops must be a list", "ops 必须是列表");
    const ops: PatchOp[] = raw.map((o) => o as PatchOp);
    const author = this.revisionAuthor(p.author, "human");
    const note = this.optStr(p, "note") ?? (author === "agent" ? "agent edit" : "workspace edit");
    try {
      const out = this.store.patch(id, ops, author, note);
      this.emit({ type: "revision", id, revision: out.record.revision, hash: out.record.hash, author });
      return {
        revision: out.record.revision,
        hash: out.record.hash,
        diff: out.diff,
        ok: out.check.ok,
        runnable: out.check.runnable,
      };
    } catch (e) {
      const msg = (e as Error).message;
      throw new ApiError("E-PATCH", msg, `图编辑被拒绝：${msg}`);
    }
  }

  revert(id: string, revision: number): Record<string, unknown> {
    try {
      const out = this.store.revert(id, revision);
      this.emit({ type: "revision", id, revision: out.record.revision, hash: out.record.hash, author: "human" });
      return { revision: out.record.revision, hash: out.record.hash };
    } catch (e) {
      const msg = (e as Error).message;
      throw new ApiError("E-REVERT", msg, `无法恢复版本：${msg}`);
    }
  }

  create(p: Record<string, unknown>): Record<string, unknown> {
    const id = this.id(p);
    if (id === SELF_ID) throw new ApiError("E-RESERVED", `${id} is reserved for the derived self-model`, `${id} 是派生自描述的保留编号`);
    const t = p.title;
    let title: I18n;
    if (typeof t === "string" && t.trim()) {
      title = { en: t.trim(), zh: t.trim() };
    } else if (t && typeof t === "object" && !Array.isArray(t)) {
      const tt = t as Record<string, unknown>;
      const en = typeof tt.en === "string" && tt.en.trim() ? tt.en.trim() : "";
      const zh = typeof tt.zh === "string" && tt.zh.trim() ? tt.zh.trim() : "";
      if (!en || !zh) {
        throw new ApiError("E-PARAM", "title needs non-empty English and Chinese text", "标题需要非空的英文与中文文本");
      }
      title = { en, zh };
    } else {
      throw new ApiError("E-PARAM", "title needs non-empty English and Chinese text", "标题需要非空的英文与中文文本");
    }
    try {
      const rec = this.store.create(id, title);
      this.emit({ type: "revision", id, revision: rec.revision, hash: rec.hash, author: "human" });
      return { id, revision: rec.revision, hash: rec.hash };
    } catch (e) {
      throw new ApiError("E-CREATE", (e as Error).message, `无法新建程序：${(e as Error).message}`);
    }
  }

  private projectExport(p: Record<string, unknown>): unknown {
    const idsRaw = p.ids;
    let ids: string[] | undefined;
    if (idsRaw !== undefined) {
      if (!Array.isArray(idsRaw) || !idsRaw.every((x) => typeof x === "string" && x)) {
        throw new ApiError("E-PARAM", "ids must be a list of program ids", "ids 必须是程序编号列表");
      }
      ids = idsRaw as string[];
    }
    const t = p.title;
    let title: I18n | undefined;
    if (typeof t === "string" && t.trim()) title = { en: t.trim(), zh: t.trim() };
    else if (t && typeof t === "object" && !Array.isArray(t)) {
      const tt = t as Record<string, unknown>;
      if (typeof tt.en === "string" && typeof tt.zh === "string" && tt.en.trim() && tt.zh.trim()) title = { en: tt.en.trim(), zh: tt.zh.trim() };
      else throw new ApiError("E-PARAM", "title needs non-empty English and Chinese text", "标题需要非空的英文与中文文本");
    } else if (t !== undefined) {
      throw new ApiError("E-PARAM", "title needs non-empty English and Chinese text", "标题需要非空的英文与中文文本");
    }
    const id = this.optStr(p, "id");
    return this.store.exportProject({ ...(id ? { id } : {}), ...(title ? { title } : {}), ...(ids ? { ids } : {}) });
  }

  private projectImport(p: Record<string, unknown>): unknown {
    const pkg = p["package"];
    if (!pkg || typeof pkg !== "object") throw new ApiError("E-PARAM", "package must be a project object", "package 必须是项目对象");
    const conflict = p.conflict === "rename" || p.conflict === "replace" ? p.conflict : p.conflict === "skip" || p.conflict === undefined ? "skip" : (() => { throw new ApiError("E-PARAM", "conflict must be skip, rename or replace", "conflict 必须是 skip、rename 或 replace"); })();
    try {
      const res = this.store.importProject(pkg, conflict);
      for (const id of [...res.imported, ...res.renamed, ...res.replaced]) {
        const rec = this.store.get(id);
        if (rec) this.emit({ type: "revision", id, revision: rec.revision, hash: rec.hash, author: "human" });
      }
      return res;
    } catch (e) {
      throw new ApiError("E-IMPORT", (e as Error).message, `导入失败：${(e as Error).message}`);
    }
  }

  // ------------------------------------------------------------------ runs

  private hostFor(id: string, derived: boolean): RuntimeHost {
    return {
      applyPatch: (ops: PatchOp[], note: string) => {
        if (derived) throw new ApiError("E-DERIVED", "a derived graph cannot patch the store", "派生图不能修改存储");
        const out = this.store.patch(id, ops, "graph", note);
        this.emit({ type: "revision", id, revision: out.record.revision, hash: out.record.hash, author: "graph" });
        return { program: out.record.program, revision: out.record.revision, hash: out.record.hash, summary: out.diff.summary };
      },
      methodNames: () => METHOD_NAMES,
      dataDir: this.store.dir,
    };
  }

  runStart(p: Record<string, unknown>): Record<string, unknown> {
    const id = this.id(p);
    const rec = this.programOf(id);
    const check = this.checkOf(rec.program);
    if (!check.runnable) {
      throw new ApiError("E-NOT-RUNNABLE", "this graph is not runnable; fill the blanks and fix the diagnostics first", "该图尚不可运行；请先填写空白并修复诊断", diagnosticsIn(check, "en"));
    }
    if (p.args !== undefined && !Array.isArray(p.args)) {
      throw new ApiError("E-PARAM", "args must be a list", "args 必须是列表");
    }
    const args = Array.isArray(p.args) ? (p.args as unknown[]) : [];
    const unit = this.optStr(p, "unit") ?? rec.program.entry;
    const unitExists = unitById(rec.program, unit);
    if (!unitExists) throw new ApiError("E-PARAM", `no such unit: ${unit}`, `不存在该过程：${unit}`);
    const argCheck = entryArgProblem(rec.program, unit, args);
    if (argCheck) throw new ApiError(argCheck.code, argCheck.en, argCheck.zh);
    const maxSteps = this.int(p, "maxSteps", 1, 10_000_000, DEFAULT_MAX_STEPS);
    const seekWanted = this.int(p, "seek", 0, 10_000_000, 0);
    const replayable = replaySafe(rec.program);
    if (seekWanted > 0 && !replayable) {
      throw new ApiError(
        "E-RESUME",
        "this program uses external effects or modifies its own graph, so replaying it from the beginning is unsafe; start a new run",
        "该程序使用外部副作用或会修改自身，从开头重放不安全；请开始新的运行",
      );
    }
    this.seq += 1;
    const runId = `r${this.seq}`;
    const run = new Run(runId, rec.program, rec.revision, this.hostFor(id, rec.derived), unit, args, maxSteps);
    if (seekWanted > 0) run.step(Math.min(seekWanted, run.maxSteps));
    this.runs.set(runId, run);
    this.pruneRuns();
    this.store.saveSession({
      program: id,
      unit,
      lastRun: { program: id, unit, args: run.args, step: run.steps, status: run.status, hash: rec.hash, replayable },
    });
    return { run: runId, state: run.state(), source: { id, revision: rec.revision, hash: rec.hash }, replayable };
  }

  private pruneRuns(): void {
    while (this.runs.size > 24) {
      let victim: string | null = null;
      for (const [id, r] of this.runs) {
        if (r.status === "done" || r.status === "error") {
          victim = id;
          break;
        }
      }
      if (victim === null) {
        const first = this.runs.keys().next();
        victim = first.done ? null : (first.value as string);
      }
      if (victim === null) break;
      this.runs.delete(victim);
    }
  }

  private requireRun(id: string): Run {
    const r = this.runs.get(id);
    if (!r) throw new ApiError("E-RUN", "no such run: " + id, "不存在该运行：" + id);
    return r;
  }

  runStep(id: string, n: number): Record<string, unknown> {
    const r = this.requireRun(id);
    const before = r.steps;
    r.step(Math.max(1, Math.min(50_000, n)));
    // Persist the observation point on every step: an interruption must resume
    // at the icon the user actually saw, not at an earlier checkpoint.
    this.store.saveSession({ program: r.programId, unit: r.entryUnit, lastRun: { program: r.programId, unit: r.entryUnit, args: r.args, step: r.steps, status: r.status, hash: r.state().hash, replayable: replaySafe(r.program) } });
    return { state: r.state(), advanced: r.steps - before };
  }

  runFinish(id: string, maxSteps: number): Record<string, unknown> {
    const r = this.requireRun(id);
    r.maxSteps = Math.max(r.maxSteps, maxSteps);
    r.finish();
    this.store.saveSession({ program: r.programId, unit: r.entryUnit, lastRun: { program: r.programId, unit: r.entryUnit, args: r.args, step: r.steps, status: r.status, hash: r.state().hash, replayable: replaySafe(r.program) } });
    return { state: r.state() };
  }

  runState(id: string): Record<string, unknown> {
    return { state: this.requireRun(id).state() };
  }

  // ------------------------------------------------------------------ lessons

  lessons(): Record<string, unknown>[] {
    return this.store
      .list()
      .filter((s) => s.task !== null)
      .map((s) => {
        const rec = this.store.mustGet(s.id);
        const check = this.checkOf(rec.program);
        return {
          id: s.id,
          title: s.title,
          task: s.task,
          revision: s.revision,
          blanks: check.drafts.length,
          runnable: check.runnable,
          checks: rec.program.checks?.length ?? 0,
        };
      });
  }

  lessonCheck(id: string): Record<string, unknown> {
    const rec = this.programOf(id);
    const check = this.checkOf(rec.program);
    if (!check.ok) {
      return { pass: false, items: [], reason: diagnosticsIn(check, "en") };
    }
    if (check.drafts.length) {
      return {
        pass: false,
        items: [],
        reason: [{ severity: "draft", rule: "W11", message: "fill the unfilled icon first", block: check.drafts[0]?.block }],
      };
    }
    const items = (rec.program.checks ?? []).map((c, i) => {
      const unit = c.unit ?? rec.program.entry;
      const problem = entryArgProblem(rec.program, unit, c.args);
      if (problem) {
        return {
          index: i,
          args: c.args,
          expect: c.expect ?? null,
          got: null,
          output: "",
          status: "error",
          pass: false,
          error: { code: problem.code, en: problem.en, zh: problem.zh },
        };
      }
      const run = new Run(`lesson-${i}`, rec.program, rec.revision, this.hostFor(id, rec.derived), unit, c.args, DEFAULT_MAX_STEPS);
      run.finish();
      const st = run.state();
      const outText = st.output.map((o) => o.text).join("");
      let pass = st.status === "done";
      let got: unknown = st.result;
      if (c.expect !== undefined) {
        pass = pass && eqValue(valueOfLiteral(c.expect), valueOfLiteral(st.result));
        got = st.result;
      }
      if (c.outputContains !== undefined) pass = pass && outText.includes(c.outputContains);
      return {
        index: i,
        args: c.args,
        expect: c.expect ?? null,
        got,
        output: outText,
        status: st.status,
        pass,
        error: st.error,
      };
    });
    return { pass: items.length > 0 && items.every((x) => x.pass), items };
  }

  // ------------------------------------------------------------------ session

  session(): SessionState {
    return this.store.session();
  }

  sessionPut(p: Record<string, unknown>): SessionState {
    const patch: Partial<SessionState> = {};
    if (typeof p.program === "string" || p.program === null) patch.program = p.program;
    if (typeof p.unit === "string" || p.unit === null) patch.unit = p.unit;
    if (typeof p.depth === "number") patch.depth = p.depth;
    if (typeof p.lang === "string" && isLang(p.lang)) patch.lang = p.lang;
    if (typeof p.note === "string") patch.note = p.note;
    if (typeof p.selected === "string" || p.selected === null) patch.selected = p.selected;
    if (typeof p.gentle === "boolean") patch.gentle = p.gentle;
    if (typeof p.theme === "string") {
      if (!isTheme(p.theme)) throw new ApiError("E-PARAM", "theme must be minimal, dark, system or contrast", "主题必须是 minimal、dark、system 或 contrast");
      patch.theme = p.theme;
    }
    if (p.lastRun === null) patch.lastRun = null;
    else if (p.lastRun && typeof p.lastRun === "object" && !Array.isArray(p.lastRun)) {
      const r = p.lastRun as Record<string, unknown>;
      const program = typeof r.program === "string" && r.program ? r.program : "";
      const unit = typeof r.unit === "string" && r.unit ? r.unit : "";
      const args = Array.isArray(r.args) ? r.args : null;
      const step = typeof r.step === "number" && Number.isInteger(r.step) && r.step >= 0 ? r.step : -1;
      const status = typeof r.status === "string" && ["ready", "running", "done", "error", "paused"].includes(r.status) ? r.status : "";
      const hash = typeof r.hash === "string" && /^[0-9a-f]{64}$/.test(r.hash) ? r.hash : "";
      if (!program || !unit || !args || step < 0 || !status || !hash) {
        throw new ApiError("E-PARAM", "lastRun needs program, unit, args, a non-negative step, a valid status and a SHA-256 hash", "lastRun 需要 program、unit、args、非负 step、合法 status 和 SHA-256 hash");
      }
      const replayable = typeof r.replayable === "boolean" ? r.replayable : undefined;
      patch.lastRun = { program, unit, args, step, status, hash, ...(replayable !== undefined ? { replayable } : {}) };
    } else if (p.lastRun !== undefined) {
      throw new ApiError("E-PARAM", "lastRun must be an object or null", "lastRun 必须是对象或 null");
    }
    const s = this.store.saveSession(patch);
    this.emit({ type: "session", id: s.program ?? "" });
    return s;
  }

  // ------------------------------------------------------------------ checks

  selfcheck(): { version: string; items: SelfCheckItem[]; ok: boolean } {
    const items = runSelfChecks(this);
    return { version: VERSION, ok: items.every((i) => i.pass), items };
  }

}

interface ArgProblem { code: string; en: string; zh: string }

/** Validate entry arguments against a unit's declared parameter count and types. */
function entryArgProblem(program: Program, unitId: string, args: unknown[]): ArgProblem | null {
  const u = unitById(program, unitId);
  if (!u) return { code: "E-PARAM", en: `no such unit: ${unitId}`, zh: `不存在该过程：${unitId}` };
  if (args.length !== u.params.length) {
    return {
      code: "E-ARGS",
      en: `${unitId} expects ${u.params.length} argument(s), got ${args.length}`,
      zh: `${unitId} 需要 ${u.params.length} 个参数，实际 ${args.length} 个`,
    };
  }
  for (let i = 0; i < u.params.length; i++) {
    const prm = u.params[i] as { name: string; ty: string };
    let value;
    try {
      value = valueOfLiteral(args[i]);
    } catch (e) {
      return { code: "E-PARAM", en: `argument ${prm.name}: ${(e as Error).message}`, zh: `参数 ${prm.name} 无法解析` };
    }
    let want;
    try {
      want = parseTy(prm.ty);
    } catch {
      return { code: "E-PARAM", en: `parameter ${prm.name} has an invalid type`, zh: `参数 ${prm.name} 的类型无效` };
    }
    const got = tyOfValue(value);
    if (got.k === "Bad" || !unify(want, got, new Map())) {
      return {
        code: "E-ARGS",
        en: `argument ${prm.name} expects ${prm.ty}`,
        zh: `参数 ${prm.name} 需要类型 ${prm.ty}`,
      };
    }
  }
  return null;
}

/** A run can be safely replayed only if it has no external or self-editing
 *  effects. Pure programs (including printing) replay deterministically. */
function replaySafe(program: Program): boolean {
  const unsafe = new Set(["sys/patch", "net/get", "host/save", "host/load"]);
  let found = false;
  const scanExpr = (e: import("./ir.ts").Expr): void => {
    if ("op" in e) {
      if (unsafe.has(e.op)) found = true;
      e.args.forEach(scanExpr);
    }
  };
  for (const u of program.units) {
    walkBlocks(u.body, (b) => {
      if (b.k === "act" && unsafe.has(b.op)) found = true;
      if (b.k === "act" || b.k === "call") for (const e of Object.values(b.args)) scanExpr(e);
      if (b.k === "if") scanExpr(b.cond);
      if (b.k === "loop") scanExpr(b.while);
      if (b.k === "case") scanExpr(b.on);
      if (b.k === "ret") scanExpr(b.value);
    });
  }
  return !found;
}

/** At L1–L0 only the fact that an icon is a blank is exposed, not its type. */
function pickBlanks(check: CheckResult, lang: Lang): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, info] of Object.entries(check.icons)) {
    if (info.detail !== "blank") continue;
    out[id] = { rule: info.rule, detail: "blank", lang };
  }
  return out;
}

function pickIcons(check: CheckResult, lang: Lang): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, info] of Object.entries(check.icons)) {
    out[id] = {
      rule: info.rule,
      type: info.ty ?? "",
      signature: info.signature ?? "",
      vars: info.vars ?? {},
      detail: info.detail ?? "",
      lang,
    };
  }
  return out;
}

export function platformName(): string {
  return `${process.platform}/${process.arch}`;
}

export function osRelease(): string {
  try {
    const txt = fs.readFileSync("/etc/os-release", "utf8");
    const m = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(txt);
    return m ? (m[1] as string) : process.platform;
  } catch {
    return process.platform;
  }
}

export { API_METHODS };
