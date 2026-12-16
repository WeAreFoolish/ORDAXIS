// The program object: a DRAKON silhouette graph.
//
// A program is a finite map of units. A unit body is a sequence of icons
// (act, call, question, case, loop, end). Structure lives inside the icons, so
// control flow can only be expressed with legal DRAKON silhouettes: there are no
// free-floating edges to cross, and therefore no way to draw a graph that the
// machine does not mean. `cfg.ts` flattens this object into the explicit typed
// control-flow graph that the machine actually walks, and `layout.ts` derives
// the drawing from the same structure — one source of truth, three views.

import { canonicalJson, hashOf } from "./value.ts";

export type Lang = "en" | "zh";
export interface I18n {
  en: string;
  zh: string;
}

export type Expr =
  | { lit: unknown }
  | { var: string }
  | { op: string; args: Expr[] };

export interface ActBlock {
  k: "act";
  id: string;
  op: string;
  args: Record<string, Expr>;
  into?: string;
  note?: I18n;
  blank?: { options?: string[] };
}
export interface CallBlock {
  k: "call";
  id: string;
  unit: string;
  args: Record<string, Expr>;
  into?: string;
  note?: I18n;
}
export interface IfBlock {
  k: "if";
  id: string;
  cond: Expr;
  then: Block[];
  else: Block[];
}
export interface CaseArm {
  when: unknown;
  body: Block[];
}
export interface CaseBlock {
  k: "case";
  id: string;
  on: Expr;
  arms: CaseArm[];
  else: Block[];
}
export interface LoopBlock {
  k: "loop";
  id: string;
  while: Expr;
  body: Block[];
}
export interface RetBlock {
  k: "ret";
  id: string;
  value: Expr;
}
export type Block = ActBlock | CallBlock | IfBlock | CaseBlock | LoopBlock | RetBlock;

export interface Param {
  name: string;
  ty: string;
}

export interface Unit {
  id: string;
  title: I18n;
  params: Param[];
  result: string;
  body: Block[];
}

export interface Check {
  unit?: string;
  args: unknown[];
  expect?: unknown;
  outputContains?: string;
  note?: I18n;
}

export interface ComponentRef {
  id: string;
  title: I18n;
  source: { id: string; hash: string; revision?: number };
  units: string[];
}

export interface Program {
  format: "ordaxis/graph@1";
  id: string;
  title: I18n;
  entry: string;
  units: Unit[];
  components?: ComponentRef[];
  task?: I18n;
  checks?: Check[];
}

export function text(t: I18n | undefined, lang: Lang): string {
  if (!t) return "";
  return t[lang] ?? t.en;
}

export function i18n(en: string, zh: string): I18n {
  return { en, zh };
}

export function blockKind(b: Block): string {
  return b.k;
}

export function blockId(b: Block): string {
  return b.id;
}

export function exprText(e: Expr, depth = 0): string {
  if ("lit" in e) {
    const v = e.lit;
    if (v === null) return "·";
    if (typeof v === "string") return JSON.stringify(v);
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "number" || typeof v === "bigint") return String(v);
    if (Array.isArray(v)) return "[" + v.map((x) => exprText({ lit: x }, depth + 1)).join(" ") + "]";
    return JSON.stringify(v);
  }
  if ("var" in e) return e.var;
  if (depth > 3) return e.op + "(…)";
  return e.op + "(" + e.args.map((a) => exprText(a, depth + 1)).join(", ") + ")";
}

export function argText(args: Record<string, Expr>): string {
  const keys = Object.keys(args);
  if (keys.length === 0) return "";
  if (keys.length === 1 && keys[0] === "value") return exprText(args.value as Expr);
  return keys.map((k) => k + " " + exprText(args[k] as Expr)).join(" · ");
}

export function unitById(p: Program, id: string): Unit | undefined {
  return p.units.find((u) => u.id === id);
}

/** Every block in a program, with the sequence that contains it. */
export interface Located {
  unit: Unit;
  block: Block;
  seq: Block[];
  index: number;
  path: string;
}

export function locate(p: Program, id: string): Located | undefined {
  for (const unit of p.units) {
    const found = locateIn(unit.body, unit, id, unit.id);
    if (found) return found;
  }
  return undefined;
}

function locateIn(seq: Block[], unit: Unit, id: string, path: string): Located | undefined {
  for (let i = 0; i < seq.length; i++) {
    const b = seq[i] as Block;
    if (b.id === id) return { unit, block: b, seq, index: i, path };
    if (b.k === "if") {
      const f = locateIn(b.then, unit, id, path + "/" + b.id + "+");
      if (f) return f;
      const g = locateIn(b.else, unit, id, path + "/" + b.id + "-");
      if (g) return g;
    } else if (b.k === "loop") {
      const f = locateIn(b.body, unit, id, path + "/" + b.id);
      if (f) return f;
    } else if (b.k === "case") {
      for (const arm of b.arms) {
        const f = locateIn(arm.body, unit, id, path + "/" + b.id + ":" + String(arm.when));
        if (f) return f;
      }
      const g = locateIn(b.else, unit, id, path + "/" + b.id + "_");
      if (g) return g;
    }
  }
  return undefined;
}

/** Depth-first walk over blocks. */
export function walkBlocks(body: Block[], fn: (b: Block, parent: Block | null) => void, parent: Block | null = null): void {
  for (const b of body) {
    fn(b, parent);
    if (b.k === "if") {
      walkBlocks(b.then, fn, b);
      walkBlocks(b.else, fn, b);
    } else if (b.k === "loop") {
      walkBlocks(b.body, fn, b);
    } else if (b.k === "case") {
      for (const arm of b.arms) walkBlocks(arm.body, fn, b);
      walkBlocks(b.else, fn, b);
    }
  }
}

export function allBlockIds(p: Program): string[] {
  const ids: string[] = [];
  for (const u of p.units) walkBlocks(u.body, (b) => ids.push(b.id));
  return ids;
}

export function cloneProgram<T>(x: T): T {
  return structuredClone(x) as T;
}

/** Stable identity of a program: its canonical JSON. */
export function canonicalProgram(p: Program): string {
  return canonicalJson({
    format: p.format,
    id: p.id,
    title: p.title,
    entry: p.entry,
    units: p.units,
    components: p.components ?? [],
    task: p.task ?? null,
    checks: p.checks ?? [],
  });
}

export function programHash(p: Program): string {
  return hashOf(JSON.parse(canonicalProgram(p)));
}

export function isLang(x: unknown): x is Lang {
  return x === "en" || x === "zh";
}

export function idOk(s: string): boolean {
  return /^[a-z][a-z0-9-]*$/i.test(s);
}

export function varOk(s: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);
}

/** Ensure the JSON has the shape of a program (cheap structural gate). */
export function asProgram(x: unknown): Program {
  if (!x || typeof x !== "object") throw new Error("program must be an object");
  const p = x as Program;
  if (p.format !== "ordaxis/graph@1") throw new Error("unsupported format: " + String(p.format));
  if (typeof p.id !== "string" || !idOk(p.id)) throw new Error("invalid program id");
  if (!Array.isArray(p.units) || p.units.length === 0) throw new Error("program has no units");
  if (!p.title || typeof p.title.en !== "string") throw new Error("program title missing");
  if (p.components !== undefined && !Array.isArray(p.components)) throw new Error("program components must be a list");
  return p;
}

export function newProgram(id: string, title: I18n): Program {
  return {
    format: "ordaxis/graph@1",
    id,
    title,
    entry: "main",
    units: [
      {
        id: "main",
        title: i18n("main", "主过程"),
        params: [],
        result: "Unit",
        body: [{ k: "ret", id: "b1", value: { lit: null } }],
      },
    ],
  };
}
