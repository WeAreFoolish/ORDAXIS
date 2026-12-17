// The checker: structure, types and totality.
//
// Every diagnostic names the rule it fails (W1–W11). The rules are the same
// table the self-model publishes, so the system cannot describe a rule it does
// not enforce.

import { canonicalJson, show, valueOfLiteral, type Value } from "./value.ts";
import {
  type Expr,
  type Block,
  type Program,
  type I18n,
  type Check,
  type ComponentRef,
  type Param,
  type Unit,
  allBlockIds,
  blockKind,
  type Lang,
  locate,
  unitById,
  varOk,
  programHash,
} from "./ir.ts";
import {
  ANY,
  BOOL,
  concrete,
  instantiateAll,
  showTy,
  tyOfValue,
  unify,
  parseTy,
  type Subst,
  type Ty,
} from "./types.ts";
import { opByName, signatureText, type OpDef } from "./ops.ts";
import { WF_RULES } from "./rules.ts";

export interface Diag {
  code: string;
  rule: string;
  severity: "error" | "draft" | "warn";
  unit?: string;
  block?: string;
  en: string;
  zh: string;
}

export interface IconInfo {
  id: string;
  kind: string;
  rule: string;
  ty?: string;
  signature?: string;
  detail?: string;
  vars?: Record<string, string>;
}

export interface CheckResult {
  ok: boolean;
  runnable: boolean;
  errors: Diag[];
  drafts: Diag[];
  warnings: Diag[];
  units: { id: string; params: { name: string; ty: string }[]; result: string; icons: number; calls: string[] }[];
  icons: Record<string, IconInfo>;
  hash: string;
}

interface Ctx {
  p: Program;
  errors: Diag[];
  drafts: Diag[];
  warnings: Diag[];
  icons: Record<string, IconInfo>;
}

type Env = Map<string, Ty>;

const err = (c: Ctx, code: string, rule: string, en: string, zh: string, unit?: string, block?: string): void => {
  c.errors.push({ code, rule, severity: "error", en, zh, unit, block });
};
const draft = (c: Ctx, code: string, en: string, zh: string, unit: string, block: string): void => {
  c.drafts.push({ code, rule: "W11", severity: "draft", en, zh, unit, block });
};

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function safeStr(x: unknown): string | null {
  return typeof x === "string" ? x : null;
}

class Sanitizer {
  errors: Diag[] = [];
  private synthetic = 0;

  err(rule: string, code: string, en: string, zh: string, unit?: string, block?: string): void {
    this.errors.push({ code, rule, severity: "error", en, zh, unit, block });
  }

  private keys(raw: Record<string, unknown>, allowed: readonly string[], where: string, rule = "W1", unit?: string, block?: string): void {
    const ok = new Set(allowed);
    for (const k of Object.keys(raw)) {
      if (!ok.has(k)) this.err(rule, "E-UNKNOWN-FIELD", `${where}: unknown field ${k}`, `${where}：未知字段 ${k}`, unit, block);
    }
  }

  private i18n(raw: unknown, where: string, unit?: string, block?: string, allowEmpty = false): I18n | null {
    if (!isObj(raw)) {
      this.err("W1", "E-TEXT", `${where} must be a bilingual object`, `${where} 必须是双语对象`, unit, block);
      return null;
    }
    this.keys(raw, ["en", "zh"], where, "W1", unit, block);
    const en = safeStr(raw.en);
    const zh = safeStr(raw.zh);
    if (en === null || zh === null || (!allowEmpty && (en.trim() === "" || zh.trim() === ""))) {
      this.err("W1", "E-TEXT", `${where} needs English and Chinese text`, `${where} 需要英文与中文文本`, unit, block);
      return null;
    }
    return { en, zh };
  }

  program(raw: unknown): Program {
    if (!isObj(raw)) {
      this.err("W1", "E-PROGRAM", "program must be an object", "程序必须是一个对象");
      return { format: "ordaxis/graph@1", id: "invalid", title: { en: "Invalid program", zh: "无效程序" }, entry: "main", units: [] };
    }
    this.keys(raw, ["format", "id", "title", "entry", "units", "components", "task", "checks"], "program");
    if (raw.format !== "ordaxis/graph@1") this.err("W1", "E-FORMAT", `unsupported program format: ${String(raw.format)}`, `不支持的程序格式：${String(raw.format)}`);
    let id = safeStr(raw.id);
    if (!id || !/^[a-z][a-z0-9-]*$/i.test(id)) {
      this.err("W1", "E-PROGRAM-ID", "program id is missing or invalid", "程序编号缺失或无效");
      id = "invalid";
    }
    const tt = isObj(raw.title) ? raw.title : null;
    if (tt) this.keys(tt, ["en", "zh"], "program title");
    const en = tt ? safeStr(tt.en) : null;
    const zh = tt ? safeStr(tt.zh) : null;
    if (en === null || zh === null || en.trim() === "" || zh.trim() === "") {
      this.err("W1", "E-PROGRAM-TITLE", "program title must contain non-empty English and Chinese text", "程序标题必须包含非空的英文和中文文本");
    }
    const title = { en: en && en.trim() ? en : "Untitled", zh: zh && zh.trim() ? zh : en && en.trim() ? en : "未命名" };
    const entry = safeStr(raw.entry) ?? "main";
    if (safeStr(raw.entry) === null) this.err("W1", "E-ENTRY", "program entry must be a unit id", "程序入口必须是过程编号");
    const unitsRaw = Array.isArray(raw.units) ? raw.units : null;
    if (!unitsRaw) this.err("W1", "E-UNITS", "program units must be a list", "程序的过程表必须是列表");
    const units: Unit[] = [];
    for (const ur of unitsRaw ?? []) {
      const u = this.unit(ur, units.length);
      if (u) units.push(u);
    }
    const out: Program = { format: "ordaxis/graph@1", id, title, entry, units };
    if ("components" in raw && raw.components !== undefined) {
      if (!Array.isArray(raw.components)) {
        this.err("W1", "E-COMPONENTS", "program components must be a list", "程序的组件表必须是列表");
      } else {
        const comps: ComponentRef[] = [];
        for (const cr of raw.components) {
          if (!isObj(cr)) {
            this.err("W1", "E-COMPONENT", "each component must be an object", "每个组件必须是对象");
            continue;
          }
          this.keys(cr, ["id", "title", "source", "units"], "component");
          const cid = safeStr(cr.id);
          if (!cid || !/^[a-z][a-z0-9.-]*$/i.test(cid)) {
            this.err("W1", "E-COMPONENT", "component id is missing or invalid", "组件编号缺失或无效");
            continue;
          }
          const ct = isObj(cr.title) ? cr.title : null;
          const cen = ct ? safeStr(ct.en) : null;
          const czh = ct ? safeStr(ct.zh) : null;
          if (cen === null || czh === null) this.err("W1", "E-COMPONENT", `component ${cid} needs a bilingual title`, `组件 ${cid} 缺少双语标题`);
          else if (ct) this.keys(ct, ["en", "zh"], `component ${cid} title`);
          if (cr.units !== undefined && !Array.isArray(cr.units)) this.err("W1", "E-COMPONENT", `component ${cid} needs a unit list`, `组件 ${cid} 缺少过程编号列表`);
          const rawUnits = Array.isArray(cr.units) ? cr.units : [];
          const unitsList: string[] = [];
          for (const uu of rawUnits) {
            if (typeof uu !== "string") this.err("W1", "E-COMPONENT", `component ${cid} unit names must be text`, `组件 ${cid} 的过程名必须是文本`);
            else unitsList.push(uu);
          }
          if (cr.units === undefined) this.err("W1", "E-COMPONENT", `component ${cid} needs a unit list`, `组件 ${cid} 缺少过程编号列表`);
          const src = isObj(cr.source) ? cr.source : {};
          if (isObj(cr.source)) this.keys(cr.source, ["id", "hash", "revision"], `component ${cid} source`);
          if (src.id !== undefined && typeof src.id !== "string") this.err("W1", "E-COMPONENT", `component ${cid} source id must be text`, `组件 ${cid} 的来源编号必须是文本`);
          if (src.hash !== undefined && typeof src.hash !== "string") this.err("W1", "E-COMPONENT", `component ${cid} source hash must be text`, `组件 ${cid} 的来源哈希必须是文本`);
          if (src.revision !== undefined && !(typeof src.revision === "number" && Number.isInteger(src.revision) && src.revision >= 0)) this.err("W1", "E-COMPONENT", `component ${cid} source revision must be a non-negative integer`, `组件 ${cid} 的来源版本必须是非负整数`);
          comps.push({
            id: cid,
            title: { en: cen ?? cid, zh: czh ?? cen ?? cid },
            source: {
              id: typeof src.id === "string" ? src.id : cid,
              hash: typeof src.hash === "string" ? src.hash : "",
              revision: typeof src.revision === "number" && Number.isInteger(src.revision) && src.revision >= 0 ? src.revision : undefined,
            },
            units: unitsList,
          });
        }
        if (comps.length) out.components = comps;
      }
    }
    if ("task" in raw && raw.task !== undefined) {
      const task = this.i18n(raw.task, "program task");
      if (task) out.task = task;
    }
    if ("checks" in raw && raw.checks !== undefined) {
      if (!Array.isArray(raw.checks)) {
        this.err("W1", "E-CHECKS", "program checks must be a list", "程序的检查表必须是列表");
      } else {
        const checks: Check[] = [];
        for (const [i, cr] of raw.checks.entries()) {
          const where = `check #${i}`;
          if (!isObj(cr)) {
            this.err("W1", "E-CHECK", `${where} must be an object`, `${where} 必须是对象`);
            continue;
          }
          this.keys(cr, ["unit", "args", "expect", "outputContains", "note"], where);
          if (cr.unit !== undefined && typeof cr.unit !== "string") this.err("W1", "E-CHECK", `${where} unit must be text`, `${where} 的过程名必须是文本`);
          if (!Array.isArray(cr.args)) this.err("W1", "E-CHECK", `${where} args must be a list`, `${where} 的参数必须是列表`);
          for (const a of Array.isArray(cr.args) ? cr.args : []) {
            try {
              valueOfLiteral(a);
            } catch (e) {
              this.err("W1", "E-CHECK", `${where}: ${(e as Error).message}`, `${where}：参数无法解析`);
            }
          }
          if (cr.expect !== undefined) {
            try {
              valueOfLiteral(cr.expect);
            } catch (e) {
              this.err("W1", "E-CHECK", `${where}: ${(e as Error).message}`, `${where}：期望值无法解析`);
            }
          }
          if (cr.outputContains !== undefined && typeof cr.outputContains !== "string") this.err("W1", "E-CHECK", `${where} outputContains must be text`, `${where} 的输出匹配必须是文本`);
          let note: I18n | undefined;
          if (cr.note !== undefined) {
            const n = this.i18n(cr.note, `${where} note`, undefined, undefined, true);
            if (n) note = n;
          }
          const check: Check = {
            ...(typeof cr.unit === "string" ? { unit: cr.unit } : {}),
            args: Array.isArray(cr.args) ? (cr.args as unknown[]) : [],
            ...(cr.expect !== undefined ? { expect: cr.expect } : {}),
            ...(typeof cr.outputContains === "string" ? { outputContains: cr.outputContains } : {}),
            ...(note ? { note } : {}),
          };
          checks.push(check);
        }
        out.checks = checks;
      }
    }
    return out;
  }

  private unit(raw: unknown, index: number): Unit | null {
    if (!isObj(raw)) {
      this.err("W1", "E-UNIT-SHAPE", `unit #${index} must be an object`, `第 ${index} 个过程必须是对象`);
      return null;
    }
    this.keys(raw, ["id", "title", "params", "result", "body"], `unit #${index}`);
    let id = safeStr(raw.id);
    if (id === null) {
      this.err("W1", "E-UNIT-ID", `unit #${index} has no id`, `第 ${index} 个过程缺少编号`);
      id = `unit${index}`;
    }
    const tt = isObj(raw.title) ? raw.title : null;
    if (tt) this.keys(tt, ["en", "zh"], `unit ${id} title`, "W1", id);
    const ten = tt ? safeStr(tt.en) : null;
    const tzh = tt ? safeStr(tt.zh) : null;
    if (ten === null || tzh === null) {
      this.err("W1", "E-UNIT-TITLE", `unit ${id} needs a bilingual title`, `过程 ${id} 缺少双语标题`, id);
    }
    const title = { en: ten ?? id, zh: tzh ?? ten ?? id };
    const paramsRaw = Array.isArray(raw.params) ? raw.params : null;
    if (!paramsRaw) this.err("W1", "E-PARAMS", `unit ${id} params must be a list`, `过程 ${id} 的参数表必须是列表`, id);
    const params: Param[] = [];
    for (const [i, pr] of (paramsRaw ?? []).entries()) {
      if (!isObj(pr)) {
        this.err("W1", "E-PARAM-SHAPE", `unit ${id} parameter #${i} must be an object`, `过程 ${id} 的第 ${i} 个参数必须是对象`, id);
        continue;
      }
      this.keys(pr, ["name", "ty"], `unit ${id} parameter #${i}`, "W1", id);
      const name = safeStr(pr.name);
      const ty = safeStr(pr.ty);
      if (name === null || ty === null) {
        this.err("W1", "E-PARAM-SHAPE", `unit ${id} parameter #${i} needs a name and a type`, `过程 ${id} 的第 ${i} 个参数需要名字与类型`, id);
        continue;
      }
      params.push({ name, ty });
    }
    const result = safeStr(raw.result);
    if (result === null) {
      this.err("W8", "E-RESULT-TY", `unit ${id} result must be a type name`, `过程 ${id} 的结果必须是类型名`, id);
    }
    const bodyRaw = Array.isArray(raw.body) ? raw.body : null;
    if (!bodyRaw) this.err("W3", "E-BODY", `unit ${id} body must be a list of icons`, `过程 ${id} 的过程体必须是图标列表`, id);
    const body = this.seq(bodyRaw ?? [], id);
    return { id, title, params, result: result ?? "Unit", body };
  }

  private seq(raw: unknown[], unit: string): Block[] {
    const out: Block[] = [];
    for (const br of raw) {
      const b = this.block(br, unit);
      if (b) out.push(b);
    }
    return out;
  }

  private expr(raw: unknown, unit: string, block: string, where: string): Expr {
    if (!isObj(raw)) {
      this.err("W8", "E-EXPR", `${where}: expression must be an object`, `${where}：表达式必须是对象`, unit, block);
      return { lit: null };
    }
    const keys = Object.keys(raw);
    if ("lit" in raw) {
      this.keys(raw, ["lit"], where, "W8", unit, block);
      return { lit: raw.lit };
    }
    if ("var" in raw) {
      this.keys(raw, ["var"], where, "W8", unit, block);
      if (typeof raw.var !== "string") {
        this.err("W8", "E-EXPR", `${where}: variable name must be text`, `${where}：变量名必须是文本`, unit, block);
        return { lit: null };
      }
      return { var: raw.var };
    }
    if ("op" in raw) {
      this.keys(raw, ["op", "args"], where, "W8", unit, block);
      if (typeof raw.op !== "string") {
        this.err("W8", "E-EXPR", `${where}: operator name must be text`, `${where}：算子名必须是文本`, unit, block);
        return { lit: null };
      }
      if (!Array.isArray(raw.args)) {
        this.err("W8", "E-EXPR", `${where}: operator expression needs an args list`, `${where}：算子表达式需要参数列表`, unit, block);
        return { op: raw.op, args: [] };
      }
      return { op: raw.op, args: raw.args.map((a) => this.expr(a, unit, block, where)) };
    }
    if (keys.length === 0) this.err("W8", "E-EXPR", `${where}: malformed expression`, `${where}：表达式格式错误`, unit, block);
    else this.err("W8", "E-EXPR", `${where}: expression must be a literal, variable or operator`, `${where}：表达式必须是字面量、变量或算子`, unit, block);
    return { lit: null };
  }

  private block(raw: unknown, unit: string): Block | null {
    if (!isObj(raw)) {
      this.err("W2", "E-ICON-SHAPE", "an icon must be an object", "图标必须是对象", unit);
      return null;
    }
    const k = safeStr(raw.k);
    let id = safeStr(raw.id);
    if (id === null) {
      this.synthetic += 1;
      id = `icon${this.synthetic}`;
      this.err("W2", "E-ICON-ID", `icon #${id} has no id`, `图标 #${id} 没有编号`, unit, id);
    }
    let note: I18n | undefined;
    if (raw.note !== undefined) {
      const n = this.i18n(raw.note, `icon ${id} note`, unit, id, true);
      if (n) note = n;
    }
    if (k === "act") {
      this.keys(raw, ["k", "id", "op", "args", "into", "note", "blank"], `icon ${id}`, "W2", unit, id);
      const op = safeStr(raw.op);
      if (op === null) this.err("W6", "E-OP", `icon ${id} has no operator name`, `图标 ${id} 缺少算子名`, unit, id);
      const argsRaw = isObj(raw.args) ? raw.args : null;
      if (!argsRaw) this.err("W6", "E-OP-ARGS", `icon ${id} args must be an object`, `图标 ${id} 的参数必须是对象`, unit, id);
      const args: Record<string, Expr> = {};
      for (const [key, val] of Object.entries(argsRaw ?? {})) args[key] = this.expr(val, unit, id, `icon ${id}.${key}`);
      const b: Block = { k: "act", id, op: op ?? "", args };
      if (raw.into !== undefined && typeof raw.into !== "string") this.err("W2", "E-ICON-FIELD", `icon ${id} into must be text`, `图标 ${id} 的绑定名必须是文本`, unit, id);
      if (typeof raw.into === "string") b.into = raw.into;
      if (note) b.note = note;
      if (raw.blank !== undefined) {
        if (!isObj(raw.blank)) {
          this.err("W2", "E-BLANK", `icon ${id} blank must be an object`, `图标 ${id} 的空白描述必须是对象`, unit, id);
        } else {
          this.keys(raw.blank, ["options"], `icon ${id} blank`, "W2", unit, id);
          if (raw.blank.options !== undefined && !Array.isArray(raw.blank.options)) this.err("W2", "E-BLANK", `icon ${id} blank options must be a list`, `图标 ${id} 的空白选项必须是列表`, unit, id);
          const opts: string[] = [];
          for (const o of Array.isArray(raw.blank.options) ? raw.blank.options : []) {
            if (typeof o !== "string") this.err("W2", "E-BLANK", `icon ${id} blank options must be text`, `图标 ${id} 的空白选项必须是文本`, unit, id);
            else opts.push(o);
          }
          b.blank = Array.isArray(raw.blank.options) ? { options: opts } : {};
        }
      }
      return b;
    }
    if (k === "call") {
      this.keys(raw, ["k", "id", "unit", "args", "into", "note"], `icon ${id}`, "W2", unit, id);
      const cu = safeStr(raw.unit);
      if (cu === null) this.err("W7", "E-CALL", `icon ${id} call has no unit name`, `图标 ${id} 的调用缺少过程名`, unit, id);
      const argsRaw = isObj(raw.args) ? raw.args : null;
      if (!argsRaw) this.err("W7", "E-CALL-ARGS", `icon ${id} call args must be an object`, `图标 ${id} 的调用参数必须是对象`, unit, id);
      const args: Record<string, Expr> = {};
      for (const [key, val] of Object.entries(argsRaw ?? {})) args[key] = this.expr(val, unit, id, `call ${id}.${key}`);
      const b: Block = { k: "call", id, unit: cu ?? "", args };
      if (raw.into !== undefined && typeof raw.into !== "string") this.err("W2", "E-ICON-FIELD", `icon ${id} into must be text`, `图标 ${id} 的绑定名必须是文本`, unit, id);
      if (typeof raw.into === "string") b.into = raw.into;
      if (note) b.note = note;
      return b;
    }
    if (k === "if") {
      this.keys(raw, ["k", "id", "cond", "then", "else", "note"], `icon ${id}`, "W2", unit, id);
      const cond = this.expr(raw.cond, unit, id, `question ${id}`);
      const then = Array.isArray(raw.then) ? this.seq(raw.then, unit) : (this.err("W3", "E-BRANCH", `question ${id} then-branch must be a list`, `判断 ${id} 的“是”分支必须是列表`, unit, id), []);
      const els = Array.isArray(raw.else) ? this.seq(raw.else, unit) : (this.err("W3", "E-BRANCH", `question ${id} else-branch must be a list`, `判断 ${id} 的“否”分支必须是列表`, unit, id), []);
      return { k: "if", id, cond, then, else: els, ...(note ? { note } : {}) } as Block;
    }
    if (k === "loop") {
      this.keys(raw, ["k", "id", "while", "body", "note"], `icon ${id}`, "W2", unit, id);
      const whileExpr = this.expr(raw.while, unit, id, `loop ${id}`);
      const body = Array.isArray(raw.body) ? this.seq(raw.body, unit) : (this.err("W3", "E-BODY", `loop ${id} body must be a list`, `循环 ${id} 的过程体必须是列表`, unit, id), []);
      return { k: "loop", id, while: whileExpr, body, ...(note ? { note } : {}) } as Block;
    }
    if (k === "case") {
      this.keys(raw, ["k", "id", "on", "arms", "else", "note"], `icon ${id}`, "W2", unit, id);
      const on = this.expr(raw.on, unit, id, `case ${id}`);
      const armsRaw = Array.isArray(raw.arms) ? raw.arms : null;
      if (!armsRaw) this.err("W3", "E-ARMS", `case ${id} arms must be a list`, `分情况 ${id} 的分支必须是列表`, unit, id);
      const arms = (armsRaw ?? []).map((ar) => {
        if (!isObj(ar)) {
          this.err("W3", "E-ARM-SHAPE", `case ${id} arm must be an object`, `分情况 ${id} 的分支必须是对象`, unit, id);
          return { when: null, body: [] };
        }
        this.keys(ar, ["when", "body"], `case ${id} arm`, "W3", unit, id);
        if (!Object.prototype.hasOwnProperty.call(ar, "when")) this.err("W3", "E-ARM-WHEN", `case ${id} arm is missing its literal`, `分情况 ${id} 的分支缺少字面量`, unit, id);
        if (!Array.isArray(ar.body)) {
          this.err("W3", "E-ARM-BODY", `case ${id} arm body must be a list`, `分情况 ${id} 的分支体必须是列表`, unit, id);
          return { when: ar.when ?? null, body: [] };
        }
        return { when: ar.when, body: this.seq(ar.body, unit) };
      });
      const els = Array.isArray(raw.else) ? this.seq(raw.else, unit) : (this.err("W3", "E-BRANCH", `case ${id} else-branch must be a list`, `分情况 ${id} 的否则分支必须是列表`, unit, id), []);
      return { k: "case", id, on, arms, else: els, ...(note ? { note } : {}) } as Block;
    }
    if (k === "ret") {
      this.keys(raw, ["k", "id", "value"], `icon ${id}`, "W2", unit, id);
      const value = this.expr(raw.value, unit, id, `return ${id}`);
      return { k: "ret", id, value };
    }
    this.err("W2", "E-ICON-KIND", `unknown icon kind: ${String(k)}`, `未知图标种类：${String(k)}`, unit, id);
    return null;
  }
}

function sanitizeProgram(raw: unknown): { p: Program; errors: Diag[] } {
  const s = new Sanitizer();
  return { p: s.program(raw), errors: s.errors };
}

export function checkProgram(raw: Program | unknown): CheckResult {
  const safe = sanitizeProgram(raw);
  const p = safe.p;
  const c: Ctx = { p, errors: [...safe.errors], drafts: [], warnings: [], icons: {} };
  const ids = allBlockIds(p);

  // W1
  const seenUnits = new Set<string>();
  for (const u of p.units) {
    if (seenUnits.has(u.id)) err(c, "E-UNIT-DUP", "W1", `duplicate unit ${u.id}`, `重复的过程 ${u.id}`);
    seenUnits.add(u.id);
    if (!/^[a-z][a-z0-9-]*$/i.test(u.id)) err(c, "E-UNIT-ID", "W1", `invalid unit id ${u.id}; expected letters, digits and hyphens starting with a letter (e.g. sum-1)`, `非法过程名 ${u.id}；应使用字母、数字和连字符并以字母开头（例如 sum-1）`, u.id);
    if (!u.title || typeof u.title.en !== "string" || typeof u.title.zh !== "string") {
      err(c, "E-UNIT-TITLE", "W1", `unit ${u.id} has no bilingual title`, `过程 ${u.id} 缺少双语标题`, u.id);
    }
    if (!Array.isArray(u.params)) err(c, "E-PARAMS", "W1", `unit ${u.id} has no parameter list`, `过程 ${u.id} 缺少参数表`, u.id);
  }
  if (!unitById(p, p.entry)) err(c, "E-ENTRY", "W1", `entry unit ${p.entry} does not exist`, `入口过程 ${p.entry} 不存在`);
  const seenComponents = new Set<string>();
  for (const comp of p.components ?? []) {
    if (seenComponents.has(comp.id)) err(c, "E-COMPONENT-DUP", "W1", `duplicate component ${comp.id}`, `重复的组件 ${comp.id}`);
    seenComponents.add(comp.id);
    for (const uid of comp.units) {
      if (!unitById(p, uid)) err(c, "E-COMPONENT-UNIT", "W1", `component ${comp.id} refers to missing unit ${uid}`, `组件 ${comp.id} 引用了不存在的过程 ${uid}`);
    }
  }

  // W2
  const seenBlocks = new Set<string>();
  for (const id of ids) {
    if (seenBlocks.has(id)) err(c, "E-BLOCK-DUP", "W2", `duplicate icon id ${id}`, `重复的图标编号 ${id}`);
    seenBlocks.add(id);
    if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) err(c, "E-BLOCK-ID", "W2", `invalid icon id ${id}; expected a letter followed by letters, digits, _ . or - (e.g. a1)`, `非法图标编号 ${id}；应以字母开头并只含字母、数字、_ . -（例如 a1）`);
  }

  for (const u of p.units) checkUnit(c, u);

  // Declared lesson checks must match the unit they invoke.
  for (const [i, chk] of (p.checks ?? []).entries()) {
    const uid = chk.unit ?? p.entry;
    const target = unitById(p, uid);
    if (!target) {
      err(c, "E-CHECK-UNIT", "W1", `check #${i} refers to missing unit ${uid}`, `检查 #${i} 引用了不存在的过程 ${uid}`, uid);
      continue;
    }
    const vals: Value[] = [];
    let bad = false;
    for (const a of chk.args) {
      try {
        vals.push(valueOfLiteral(a));
      } catch (e) {
        err(c, "E-CHECK", "W1", `check #${i}: ${(e as Error).message}`, `检查 #${i}：参数无法解析`, uid);
        bad = true;
        break;
      }
    }
    if (bad) continue;
    if (vals.length !== target.params.length) {
      err(c, "E-CHECK-ARGS", "W7", `check #${i} passes ${vals.length} argument(s), ${uid} expects ${target.params.length}`, `检查 #${i} 传了 ${vals.length} 个参数，${uid} 需要 ${target.params.length} 个`, uid);
      continue;
    }
    for (let k = 0; k < target.params.length; k++) {
      const prm = target.params[k] as Param;
      const got = tyOfValue(vals[k] as Value);
      const want = safeParse(prm.ty);
      if (got.k === "Bad" || !unify(want, got, new Map())) {
        err(c, "E-CHECK-ARGS", "W8", `check #${i} argument ${prm.name} expects ${prm.ty}`, `检查 #${i} 的参数 ${prm.name} 需要 ${prm.ty}`, uid);
      }
    }
    if (chk.expect !== undefined) {
      try {
        const expected = valueOfLiteral(chk.expect);
        const got = tyOfValue(expected);
        const want = safeParse(target.result);
        if (got.k === "Bad" || !unify(want, got, new Map())) {
          err(c, "E-CHECK-EXPECT", "W8", `check #${i} expected value has the wrong type for ${uid}`, `检查 #${i} 的期望值类型与 ${uid} 不符`, uid);
        }
      } catch (e) {
        err(c, "E-CHECK", "W1", `check #${i} expectation: ${(e as Error).message}`, `检查 #${i} 的期望值无法解析`, uid);
      }
    }
  }

  // W5
  for (const u of p.units) {
    if (u.body.length === 0) continue;
    if (!terminates(u.body)) {
      err(c, "E-NO-END", "W5", `unit ${u.id} can fall out of its end without an end icon`, `过程 ${u.id} 可能在没有结束图标的情况下流出末尾`, u.id);
    }
  }

  return {
    ok: c.errors.length === 0,
    runnable: c.errors.length === 0 && c.drafts.length === 0,
    errors: c.errors,
    drafts: c.drafts,
    warnings: c.warnings,
    units: p.units.map((u) => ({
      id: u.id,
      title: u.title,
      params: u.params.map((x) => ({ name: x.name, ty: safeShowTy(x.ty) })),
      result: safeShowTy(u.result),
      icons: countIcons(u.body),
      calls: uniqueCallTargets(u),
    })),
    icons: c.icons,
    hash: programHash(p),
  };
}

function safeShowTy(s: string): string {
  try {
    return showTy(parseTy(s));
  } catch {
    return s;
  }
}

function countIcons(body: Block[]): number {
  let n = 0;
  const walk = (seq: Block[]): void => {
    for (const b of seq) {
      n += 1;
      if (b.k === "if") {
        walk(b.then);
        walk(b.else);
      } else if (b.k === "loop") walk(b.body);
      else if (b.k === "case") {
        for (const a of b.arms) walk(a.body);
        walk(b.else);
      }
    }
  };
  walk(body);
  return n;
}

function uniqueCallTargets(u: Unit): string[] {
  const out = new Set<string>();
  const walk = (seq: Block[]): void => {
    for (const b of seq) {
      if (b.k === "call") out.add(b.unit);
      else if (b.k === "if") {
        walk(b.then);
        walk(b.else);
      } else if (b.k === "loop") walk(b.body);
      else if (b.k === "case") {
        for (const a of b.arms) walk(a.body);
        walk(b.else);
      }
    }
  };
  walk(u.body);
  return [...out];
}

function envCopy(e: Env): Env {
  return new Map(e);
}
function envShow(e: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of e) out[k] = showTy(v);
  return out;
}

function checkUnit(c: Ctx, u: Unit): void {
  const env: Env = new Map();
  for (const prm of u.params) {
    if (!varOk(prm.name)) {
      err(c, "E-PARAM", "W1", `invalid parameter name ${prm.name}`, `非法参数名 ${prm.name}`, u.id);
      continue;
    }
    if (env.has(prm.name)) err(c, "E-PARAM-DUP", "W1", `duplicate parameter ${prm.name}`, `重复的参数 ${prm.name}`, u.id);
    let ty: Ty;
    try {
      ty = parseTy(prm.ty);
      if (ty.k === "Var") throw new Error("parameter types must be concrete");
    } catch (e) {
      err(c, "E-PARAM-TY", "W8", `parameter ${prm.name}: ${(e as Error).message}`, `参数 ${prm.name}：类型无法解析`, u.id);
      ty = ANY;
    }
    env.set(prm.name, ty);
  }
  let result: Ty;
  try {
    result = parseTy(u.result);
    if (result.k === "Var") throw new Error("unit result must be concrete");
  } catch (e) {
    err(c, "E-RESULT-TY", "W8", `unit ${u.id} result: ${(e as Error).message}`, `过程 ${u.id} 的结果类型无法解析`, u.id);
    result = ANY;
  }
  if (u.body.length === 0) err(c, "E-EMPTY", "W3", `unit ${u.id} has an empty body`, `过程 ${u.id} 的过程体为空`, u.id);

  checkRetPositions(c, u.body, u);
  checkSeq(c, u, u.body, env, result);
}

function checkRetPositions(c: Ctx, seq: Block[], u: Unit): void {
  for (let i = 0; i < seq.length; i++) {
    const b = seq[i] as Block;
    if (blockTerminates(b) && i !== seq.length - 1) {
      if (b.k === "ret") {
        err(c, "E-RET-POS", "W4", `end icon ${b.id} is followed by unreachable icons`, `结束图标 ${b.id} 之后还有不可达的图标`, u.id, b.id);
      } else {
        err(c, "E-UNREACHABLE", "W4", `icon ${b.id} always terminates, so the icons after it are unreachable`, `图标 ${b.id} 总会终止，其后的图标不可达`, u.id, b.id);
      }
    }
    if (b.k === "if") {
      checkRetPositions(c, b.then, u);
      checkRetPositions(c, b.else, u);
    } else if (b.k === "loop") checkRetPositions(c, b.body, u);
    else if (b.k === "case") {
      for (const a of b.arms) checkRetPositions(c, a.body, u);
      checkRetPositions(c, b.else, u);
    }
  }
}

function checkSeq(c: Ctx, u: Unit, seq: Block[], env: Env, result: Ty): Env {
  let cur = env;
  for (const b of seq) cur = checkBlock(c, u, b, cur, result);
  return cur;
}

function note(c: Ctx, b: Block, info: Partial<IconInfo>, env: Env): void {
  c.icons[b.id] = { id: b.id, kind: blockKind(b), rule: info.rule ?? "", vars: envShow(env), ...info };
}

function checkBlock(c: Ctx, u: Unit, b: Block, env: Env, unitResult: Ty): Env {
  switch (b.k) {
    case "act": {
      if (b.op === "" || b.op === "?" || b.blank) {
        draft(c, "D-BLANK", `icon ${b.id} has an unfilled operator`, `图标 ${b.id} 的算子尚未填写`, u.id, b.id);
        note(c, b, { rule: "W11", ty: "?", detail: "blank" }, env);
        const out = envCopy(env);
        if (b.into && varOk(b.into)) out.set(b.into, ANY);
        // An argument may itself still be a blank expression.
        return out;
      }
      const op = opByName(b.op);
      if (!op) {
        err(c, "E-OP", "W6", `unknown operator ${b.op}`, `未知算子 ${b.op}`, u.id, b.id);
        return env;
      }
      if (op.kind !== "effect") {
        err(c, "E-PURE-ACT", "W6", `${op.name} is a pure operator; it belongs inside an expression`, `${op.name} 是纯算子，应出现在表达式内`, u.id, b.id);
        return env;
      }
      const out = envCopy(env);
      const subst: Subst = new Map();
      const checked = checkArgs(c, u, b, b.op, op, b.args, env, subst);
      const sig = checked.sig;
      const ty = concrete(checked.result, subst);
      if (b.op === "core/set" && !b.into) {
        err(c, "E-SET-NAME", "W6", "core/set needs a name to bind", "core/set 需要一个绑定的名字", u.id, b.id);
      }
      if (b.into !== undefined) {
        if (!varOk(b.into)) {
          err(c, "E-NAME", "W6", `invalid name ${b.into}`, `非法名字 ${b.into}`, u.id, b.id);
        } else if (out.has(b.into)) {
          const existing = out.get(b.into) as Ty;
          if (!unify(existing, ty, new Map())) {
            err(c, "E-ASSIGN-TY", "W8", `${b.into} is ${showTy(existing)}, cannot bind ${showTy(ty)}`, `${b.into} 的类型是 ${showTy(existing)}，不能绑定 ${showTy(ty)}`, u.id, b.id);
          }
        } else out.set(b.into, ty);
        note(c, b, { rule: "W8", signature: sig, ty: showTy(ty), detail: `${b.into} ← ${showTy(ty)}` }, env);
      } else {
        note(c, b, { rule: "W8", signature: sig, ty: showTy(ty) }, env);
      }
      return out;
    }
    case "call": {
      const callee = unitById(c.p, b.unit);
      if (!callee) {
        err(c, "E-CALL", "W7", `call to missing unit ${b.unit}`, `调用了不存在的过程 ${b.unit}`, u.id, b.id);
        return env;
      }
      const want = new Set(callee.params.map((x) => x.name));
      for (const k of Object.keys(b.args)) {
        if (!want.has(k)) err(c, "E-ARG-NAME", "W7", `call to ${b.unit} has no parameter ${k}`, `调用 ${b.unit} 没有参数 ${k}`, u.id, b.id);
      }
      for (const k of want) if (!(k in b.args)) err(c, "E-ARG-MISSING", "W7", `call to ${b.unit} misses ${k}`, `调用 ${b.unit} 缺少参数 ${k}`, u.id, b.id);
      for (const prm of callee.params) {
        const e = b.args[prm.name];
        if (!e) continue;
        const wantTy = safeParse(prm.ty);
        checkExpr(c, u, b.id, e, env, wantTy, `${b.unit}.${prm.name}`);
      }
      const ty = safeParse(callee.result);
      const out = envCopy(env);
      if (b.into !== undefined) {
        if (!varOk(b.into)) err(c, "E-NAME", "W7", `invalid name ${b.into}`, `非法名字 ${b.into}`, u.id, b.id);
        else if (out.has(b.into) && !unify(out.get(b.into) as Ty, ty, new Map())) {
          err(c, "E-ASSIGN-TY", "W7", `${b.into} is ${showTy(out.get(b.into) as Ty)}, cannot bind ${showTy(ty)}`, `${b.into} 的类型是 ${showTy(out.get(b.into) as Ty)}，不能绑定 ${showTy(ty)}`, u.id, b.id);
        } else out.set(b.into, ty);
      }
      const sig = `${b.unit}(${callee.params.map((x) => x.name + ": " + x.ty).join(", ")}) → ${callee.result}`;
      note(c, b, { rule: "W7", signature: sig, ty: showTy(ty) }, env);
      return out;
    }
    case "if": {
      checkExpr(c, u, b.id, b.cond, env, BOOL, "cond");
      const thenEnv = checkSeq(c, u, b.then, envCopy(env), unitResult);
      const elseEnv = checkSeq(c, u, b.else, envCopy(env), unitResult);
      note(c, b, { rule: "W8", ty: "Bool" }, env);
      return merge(env, thenEnv, elseEnv);
    }
    case "loop": {
      checkExpr(c, u, b.id, b.while, env, BOOL, "while");
      checkSeq(c, u, b.body, envCopy(env), unitResult);
      note(c, b, { rule: "W8", ty: "Bool" }, env);
      return envCopy(env);
    }
    case "case": {
      const onTy = checkExpr(c, u, b.id, b.on, env, undefined, "on");
      const seen = new Set<string>();
      let merged: Env | null = null;
      for (const arm of b.arms) {
        let lit: Value;
        try {
          lit = valueOfLiteral(arm.when);
        } catch {
          err(c, "E-ARM-LIT", "W10", `case ${b.id} has an invalid literal`, `分支 ${b.id} 含非法字面量`, u.id, b.id);
          continue;
        }
        const key = canonicalJson(lit);
        if (seen.has(key)) err(c, "E-ARM-DUP", "W10", `case ${b.id} repeats ${show(lit)}`, `分支 ${b.id} 重复了 ${show(lit)}`, u.id, b.id);
        seen.add(key);
        const litTy = tyOfValue(lit);
        if (litTy.k === "Bad") {
          err(c, "E-ARM-TYPE", "W10", `case ${b.id} arm ${show(lit)} has mixed list element types`, `分支 ${b.id} 的 ${show(lit)} 列表元素类型不一致`, u.id, b.id);
          continue;
        }
        if (!unify(onTy, litTy, new Map())) {
          err(c, "E-ARM-TY", "W10", `case arm ${show(lit)} is ${showTy(litTy)}, scrutinee is ${showTy(onTy)}`, `分支 ${show(lit)} 的类型是 ${showTy(litTy)}，受检值类型是 ${showTy(onTy)}`, u.id, b.id);
        }
        const armEnv = checkSeq(c, u, arm.body, envCopy(env), unitResult);
        merged = merged === null ? armEnv : merge(env, merged, armEnv);
      }
      const elseEnv = checkSeq(c, u, b.else, envCopy(env), unitResult);
      merged = merged === null ? env : merge(env, merged, elseEnv);
      note(c, b, { rule: "W10", ty: showTy(onTy) }, env);
      return merged;
    }
    case "ret": {
      checkExpr(c, u, b.id, b.value, env, unitResult, "result");
      note(c, b, { rule: "W5", ty: showTy(unitResult) }, env);
      return env;
    }
  }
}

function merge(base: Env, a: Env, b: Env): Env {
  const out = envCopy(base);
  for (const [k, va] of a) {
    const vb = b.get(k);
    if (!vb) continue;
    const s: Subst = new Map();
    if (unify(va, vb, s)) out.set(k, concrete(va, s));
  }
  return out;
}

function safeParse(src: string): Ty {
  try {
    return parseTy(src);
  } catch {
    return ANY;
  }
}

function checkArgs(c: Ctx, u: Unit, b: Block, name: string, op: OpDef, args: Record<string, Expr>, env: Env, subst: Subst): { sig: string; result: Ty } {
  const want = new Set(op.params.map((x) => x.name));
  for (const k of Object.keys(args)) {
    if (!want.has(k)) err(c, "E-OP-ARG", "W6", `${name} has no parameter ${k}`, `${name} 没有参数 ${k}`, u.id, b.id);
  }
  const tys = instantiateAll(op.params.map((x) => safeParse(x.ty)).concat([safeParse(op.result)]));
  const paramTys = tys.slice(0, op.params.length);
  const resTy = tys[tys.length - 1] as Ty;
  for (let i = 0; i < op.params.length; i++) {
    const prm = op.params[i] as { name: string; ty: string };
    const e = args[prm.name];
    const wantTy = paramTys[i] as Ty;
    if (!e) {
      err(c, "E-OP-MISS", "W6", `${name} misses ${prm.name}`, `${name} 缺少参数 ${prm.name}`, u.id, b.id);
      continue;
    }
    const got = checkExpr(c, u, b.id, e, env, wantTy, prm.name, subst);
    if (!unify(wantTy, got, subst)) {
      err(c, "E-ARG-TY", "W8", `${name}.${prm.name} expects ${showTy(wantTy)}, found ${showTy(got)}`, `${name}.${prm.name} 需要 ${showTy(wantTy)}，实际为 ${showTy(got)}`, u.id, b.id);
    }
  }
  return { sig: signatureText(op), result: resTy };
}

export function checkExpr(
  c: Ctx,
  u: Unit,
  blockId: string,
  e: Expr,
  env: Env,
  expected: Ty | undefined,
  where: string,
  subst: Subst = new Map(),
): Ty {
  if ("lit" in e) {
    let v: Value;
    try {
      v = valueOfLiteral(e.lit);
    } catch (ex) {
      err(c, "E-LIT", "W8", `${where}: ${(ex as Error).message}`, `${where}：字面量无法解析`, u.id, blockId);
      return ANY;
    }
    const ty = tyOfValue(v);
    if (ty.k === "Bad") {
      err(c, "E-HETERO", "W8", `${where}: list literal elements must all have one type`, `${where}：列表字面量的所有元素必须类型一致`, u.id, blockId);
      return ANY;
    }
    if (expected && !unify(ty, expected, subst)) {
      err(c, "E-TYPE", "W8", `${where} expects ${showTy(expected)}, found literal ${showTy(ty)}`, `${where} 需要 ${showTy(expected)}，字面量类型为 ${showTy(ty)}`, u.id, blockId);
    }
    return ty;
  }
  if ("var" in e) {
    const ty = env.get(e.var);
    if (!ty) {
      err(c, "E-UNBOUND", "W9", `${where}: name ${e.var} is not bound on this path`, `${where}：名字 ${e.var} 在此路径上尚未绑定`, u.id, blockId);
      return expected ?? ANY;
    }
    if (expected && !unify(ty, expected, subst)) {
      err(c, "E-TYPE", "W8", `${where} expects ${showTy(expected)}, found ${e.var}: ${showTy(ty)}`, `${where} 需要 ${showTy(expected)}，而 ${e.var} 是 ${showTy(ty)}`, u.id, blockId);
    }
    return ty;
  }
  const op = opByName(e.op);
  if (!op) {
    err(c, "E-OP", "W6", `${where}: unknown operator ${e.op}`, `${where}：未知算子 ${e.op}`, u.id, blockId);
    return expected ?? ANY;
  }
  if (op.kind === "effect") {
    err(c, "E-EFFECT-EXPR", "W6", `${where}: effect ${e.op} cannot appear inside an expression`, `${where}：副作用算子 ${e.op} 不能出现在表达式内`, u.id, blockId);
    return expected ?? ANY;
  }
  if (e.args.length !== op.params.length) {
    err(c, "E-ARITY", "W8", `${e.op} takes ${op.params.length} arguments, found ${e.args.length}`, `${e.op} 需要 ${op.params.length} 个实参，实际 ${e.args.length} 个`, u.id, blockId);
  }
  const tys = instantiateAll(op.params.map((x) => safeParse(x.ty)).concat([safeParse(op.result)]));
  const s2: Subst = new Map();
  for (let i = 0; i < op.params.length; i++) {
    const prm = op.params[i] as { name: string; ty: string };
    const arg = e.args[i];
    if (!arg) continue;
    const pt = tys[i] as Ty;
    const at = checkExpr(c, u, blockId, arg, env, pt, where + "." + prm.name, s2);
    if (!unify(pt, at, s2)) {
      err(c, "E-ARG-TY", "W8", `${where}: ${e.op}.${prm.name} expects ${showTy(pt)}, found ${showTy(at)}`, `${where}：${e.op}.${prm.name} 需要 ${showTy(pt)}，实际为 ${showTy(at)}`, u.id, blockId);
    }
  }
  const out = concrete(tys[tys.length - 1] as Ty, s2);
  if (expected && !unify(out, expected, subst)) {
    err(c, "E-TYPE", "W8", `${where} expects ${showTy(expected)}, found ${e.op}: ${showTy(out)}`, `${where} 需要 ${showTy(expected)}，而 ${e.op} 的结果是 ${showTy(out)}`, u.id, blockId);
  }
  return out;
}

function blockTerminates(b: Block): boolean {
  if (b.k === "ret") return true;
  if (b.k === "loop" && isLiteralTrue(b.while)) return true;
  if (b.k === "if") return terminates(b.then) && terminates(b.else);
  if (b.k === "case") return b.arms.every((arm) => terminates(arm.body)) && terminates(b.else);
  return false;
}

function terminates(seq: Block[]): boolean {
  return seq.some(blockTerminates);
}

function isLiteralTrue(e: Expr): boolean {
  return "lit" in e && e.lit === true;
}

export function explain(p: Program, blockId: string, lang: Lang): Record<string, unknown> {
  const found = locate(p, blockId);
  if (!found) return { error: "no icon " + blockId };
  const check = checkProgram(p);
  const info = check.icons[blockId] ?? null;
  const b = found.block;
  const unit = found.unit;
  const rule = WF_RULES.find((r) => r.id === (info?.rule ?? ""));
  const out: Record<string, unknown> = {
    id: blockId,
    kind: b.k,
    unit: unit.id,
    path: found.path,
    rule: info?.rule ?? "",
    ruleText: rule ? (lang === "zh" ? rule.zh : rule.en) : "",
    type: info?.ty ?? "",
    signature: info?.signature ?? "",
    vars: info?.vars ?? {},
    diagnostic: [...check.errors, ...check.drafts, ...check.warnings].find((d) => d.block === blockId) ?? null,
  };
  if (b.k === "act") {
    out.op = b.op;
    if (b.note) out.note = b.note;
    out.args = b.args;
    if (b.into) out.into = b.into;
    if (b.blank) out.blank = b.blank;
  } else if (b.k === "call") {
    out.callee = b.unit;
    if (b.into) out.into = b.into;
    out.args = b.args;
  } else if (b.k === "if") {
    out.cond = b.cond;
    out.thenCount = b.then.length;
    out.elseCount = b.else.length;
  } else if (b.k === "loop") {
    out.whileExpr = b.while;
    out.bodyCount = b.body.length;
  } else if (b.k === "case") {
    out.on = b.on;
    out.arms = b.arms.map((a) => ({ when: a.when, count: a.body.length }));
    out.elseCount = b.else.length;
  }
  else if (b.k === "ret") out.valueExpr = b.value;
  return out;
}

export function diagnosticsIn(result: CheckResult, lang: Lang): { severity: string; rule: string; message: string; block?: string }[] {
  const all = [...result.errors, ...result.drafts, ...result.warnings];
  return all.map((d) => ({
    severity: d.severity,
    rule: d.rule,
    message: lang === "zh" ? d.zh : d.en,
    block: d.block,
  }));
}
