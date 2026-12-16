// Traceable program optimization.
//
// Characteristic 2 asks for mathematical definitions to participate in both
// checking and optimization. A constant expression is evaluated only through
// the operator registry's own formal meaning (`OpDef.eval`, whose `law` is the
// mathematical rule), and only after the checker has unified its types. Every
// replacement is recorded with the operator, its law, its signature and the
// before/after text, so the transformation is traceable to the formalized
// element that justified it. If evaluation can fault (for example division by
// zero), the expression is left untouched so runtime fault semantics do not
// change.

import {
  type Block,
  type Expr,
  type Program,
  cloneProgram,
  exprText,
  programHash,
} from "./ir.ts";
import { valueOfLiteral, type Value, type RecordValue } from "./value.ts";
import { applyPure, opByName, signatureText, type EvalCtx } from "./ops.ts";
import { checkProgram } from "./validate.ts";

export interface OptimizeStep {
  unit: string;
  block: string;
  field: string;
  path: number[];
  op: string;
  law: string;
  signature: string;
  before: string;
  after: string;
}

export interface OptimizeResult {
  program: Program;
  changed: boolean;
  beforeHash: string;
  afterHash: string;
  steps: OptimizeStep[];
  check: { ok: boolean; runnable: boolean };
}

function valueToLiteral(v: Value): unknown {
  if (v === null || typeof v === "boolean" || typeof v === "string") return v;
  if (typeof v === "bigint") return Number.isSafeInteger(Number(v)) ? Number(v) : { $int: v.toString() };
  if (Array.isArray(v)) return v.map(valueToLiteral);
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const rec = v as RecordValue;
  for (const k of Object.keys(rec).sort()) out[k] = valueToLiteral(rec[k] as Value);
  return out;
}

const DUMMY_CTX: EvalCtx = {
  program: { format: "ordaxis/graph@1", id: "optimizer", title: { en: "optimizer", zh: "优化器" }, entry: "main", units: [] },
  unit: "",
  revision: 0,
  live: { units: [], ops: [], rules: [], machine: [], methods: [], values: [], kinds: [], spec: [] },
};

function fold(
  e: Expr,
  unit: string,
  block: string,
  field: string,
  path: number[],
  steps: OptimizeStep[],
): Expr {
  if ("lit" in e || "var" in e) return e;
  const args = e.args.map((a, i) => fold(a, unit, block, field, [...path, i], steps));
  const next: Expr = { op: e.op, args };
  const op = opByName(e.op);
  if (!op || op.kind !== "pure" || !op.eval) return next;
  // Context-dependent introspection operators are not compile-time constants.
  if (op.name.startsWith("sys/")) return next;
  if (!args.every((a) => "lit" in a)) return next;
  try {
    const values = args.map((a) => valueOfLiteral((a as { lit: unknown }).lit));
    const out = applyPure(op, values, DUMMY_CTX);
    const literal: Expr = { lit: valueToLiteral(out) };
    steps.push({
      unit,
      block,
      field,
      path,
      op: op.name,
      law: op.law,
      signature: signatureText(op),
      before: exprText(e),
      after: exprText(literal),
    });
    return literal;
  } catch {
    // A fault is observable behaviour; do not fold it away.
    return next;
  }
}

function mapBlocks(seq: Block[], unit: string, steps: OptimizeStep[]): void {
  for (const b of seq) {
    if (b.k === "act" || b.k === "call") {
      for (const k of Object.keys(b.args)) {
        b.args[k] = fold(b.args[k] as Expr, unit, b.id, k, [], steps);
      }
    } else if (b.k === "if") {
      b.cond = fold(b.cond, unit, b.id, "cond", [], steps);
      mapBlocks(b.then, unit, steps);
      mapBlocks(b.else, unit, steps);
    } else if (b.k === "loop") {
      b.while = fold(b.while, unit, b.id, "while", [], steps);
      mapBlocks(b.body, unit, steps);
    } else if (b.k === "case") {
      b.on = fold(b.on, unit, b.id, "on", [], steps);
      for (const arm of b.arms) mapBlocks(arm.body, unit, steps);
      mapBlocks(b.else, unit, steps);
    } else if (b.k === "ret") {
      b.value = fold(b.value, unit, b.id, "value", [], steps);
    }
  }
}

export function optimizeProgram(program: Program): OptimizeResult {
  const beforeHash = programHash(program);
  const prior = checkProgram(program);
  if (!prior.ok) {
    return {
      program: cloneProgram(program),
      changed: false,
      beforeHash,
      afterHash: beforeHash,
      steps: [],
      check: { ok: prior.ok, runnable: prior.runnable },
    };
  }
  const next = cloneProgram(program);
  const steps: OptimizeStep[] = [];
  for (const u of next.units) mapBlocks(u.body, u.id, steps);
  const after = checkProgram(next);
  if (!after.ok) {
    // Never return a transformation that breaks well-formedness.
    return {
      program: cloneProgram(program),
      changed: false,
      beforeHash,
      afterHash: beforeHash,
      steps: [],
      check: { ok: prior.ok, runnable: prior.runnable },
    };
  }
  const afterHash = programHash(next);
  return {
    program: next,
    changed: afterHash !== beforeHash,
    beforeHash,
    afterHash,
    steps,
    check: { ok: after.ok, runnable: after.runnable },
  };
}
