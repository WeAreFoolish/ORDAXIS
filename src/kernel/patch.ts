// Graph edits.
//
// A patch is a list of operations over the structured graph. Every patch is
// applied to a clone, re-checked, and only then committed as a new revision —
// so a running program can rewrite itself without ever leaving a ill-formed
// graph behind. Agent edits and human edits use these same operations.

import { type Block, type Expr, type Program, type I18n, type Unit, type ComponentRef, cloneProgram, locate, unitById, walkBlocks } from "./ir.ts";
import type { RecordValue, Value } from "./value.ts";
import { canonicalJson, isRecordValue, valueOfLiteral } from "./value.ts";
import { checkProgram } from "./validate.ts";

export type PatchOp =
  | { op: "set-op"; block: string; opName: string }
  | { op: "set-arg"; block: string; arg: string; expr: Expr }
  | { op: "set-lit"; block: string; arg: string; value: unknown }
  | { op: "set-var"; block: string; arg: string; name: string }
  | { op: "set-call"; block: string; unit: string; into?: string | null }
  | { op: "set-into"; block: string; name: string | null }
  | { op: "set-args"; block: string; args: Record<string, Expr> }
  | { op: "set-ret"; block: string; expr: Expr }
  | { op: "set-cond"; block: string; expr: Expr }
  | { op: "set-op-at"; block: string; arg: string; path: number[]; opName: string }
  | { op: "set-lit-at"; block: string; arg: string; path: number[]; value: unknown }
  | { op: "set-title"; unit?: string; title: I18n }
  | { op: "set-note"; block: string; note: I18n | null }
  | { op: "insert"; unit: string; after: string | null; block: Block }
  | { op: "insert-before"; unit: string; before: string; block: Block }
  | { op: "insert-into"; owner: string; arm: "then" | "else" | "body" | "case-arm" | "case-else"; when?: unknown; block: Block; index?: number }
  | { op: "add-unit"; unit: Unit }
  | { op: "remove-unit"; unit: string }
  | { op: "set-entry"; unit: string }
  | { op: "set-params"; unit: string; params: { name: string; ty: string }[] }
  | { op: "set-result"; unit: string; result: string }
  | { op: "add-component"; componentId: string; title?: I18n; program: Program; sourceId?: string; sourceHash?: string; sourceRevision?: number }
  | { op: "update-component"; componentId: string; program: Program; title?: I18n; sourceId?: string; sourceHash?: string; sourceRevision?: number }
  | { op: "remove-component"; componentId: string }
  | { op: "delete"; block: string }
  | { op: "wrap"; block: string; kind: "if" | "loop" | "case"; cond?: Expr; when?: unknown }
  | { op: "add-arm"; block: string; when: unknown }
  | { op: "remove-arm"; block: string; when: unknown }
  | { op: "rename-var"; unit: string; from: string; to: string }
  | { op: "rename-unit"; from: string; to: string }
  | { op: "rename-var-all"; from: string; to: string }
  | { op: "duplicate"; block: string; newId: string; after?: string | null }
  | { op: "move-block"; block: string; unit: string; after: string | null };

export interface PatchDiff {
  added: string[];
  removed: string[];
  changed: string[];
  summary: string;
}

export function applyOps(program: Program, ops: PatchOp[]): { program: Program; diff: PatchDiff } {
  if (!Array.isArray(ops) || ops.length === 0) throw new Error("a patch needs at least one operation");
  const next = cloneProgram(program);
  const before = blockMap(program);
  for (const op of ops) applyOne(next, op);
  const after = blockMap(next);
  const diff = diffOf(before, after);
  return { program: next, diff };
}

function blockMap(p: Program): Map<string, string> {
  const m = new Map<string, string>();
  for (const u of p.units) walkBlocks(u.body, (b) => m.set(b.id, canonicalJson(b)));
  return m;
}

function diffOf(a: Map<string, string>, b: Map<string, string>): PatchDiff {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [id, v] of b) {
    const old = a.get(id);
    if (old === undefined) added.push(id);
    else if (old !== v) changed.push(id);
  }
  for (const id of a.keys()) if (!b.has(id)) removed.push(id);
  const parts: string[] = [];
  if (added.length) parts.push("+" + added.join(",+"));
  if (removed.length) parts.push("-" + removed.join(",-"));
  if (changed.length) parts.push("~" + changed.join(",~"));
  return { added, removed, changed, summary: parts.join(" ") || "no structural change" };
}

function applyOne(p: Program, op: PatchOp): void {
  switch (op.op) {
    case "set-title": {
      if (op.unit) {
        const u = unitById(p, op.unit);
        if (!u) throw new Error("no such unit: " + op.unit);
        u.title = op.title;
      } else p.title = op.title;
      return;
    }
    case "insert": {
      const u = unitById(p, op.unit);
      if (!u) throw new Error("no such unit: " + op.unit);
      if (findAnywhere(p, op.block.id)) throw new Error("icon id already exists: " + op.block.id);
      if (op.after === null) {
        u.body.unshift(op.block);
        return;
      }
      const loc = locate(p, op.after);
      if (!loc) throw new Error("no such icon: " + op.after);
      if (loc.unit.id !== op.unit) throw new Error(`icon ${op.after} belongs to unit ${loc.unit.id}, not ${op.unit}`);
      loc.seq.splice(loc.index + 1, 0, op.block);
      return;
    }
    case "insert-before": {
      if (findAnywhere(p, op.block.id)) throw new Error("icon id already exists: " + op.block.id);
      const loc = locate(p, op.before);
      if (!loc) throw new Error("no such icon: " + op.before);
      loc.seq.splice(loc.index, 0, op.block);
      return;
    }
    case "insert-into": {
      if (!op.block || typeof op.block !== "object" || typeof op.block.id !== "string") throw new Error("insert-into needs a block with an id");
      if (findAnywhere(p, op.block.id)) throw new Error("icon id already exists: " + op.block.id);
      const loc = locate(p, op.owner);
      if (!loc) throw new Error("no such icon: " + op.owner);
      const b = loc.block;
      let seq: Block[];
      if (op.arm === "then") {
        if (b.k !== "if") throw new Error("then-arm applies to a question icon");
        seq = b.then;
      } else if (op.arm === "else") {
        if (b.k !== "if") throw new Error("else-arm applies to a question icon");
        seq = b.else;
      } else if (op.arm === "body") {
        if (b.k !== "loop") throw new Error("body applies to a loop icon");
        seq = b.body;
      } else if (op.arm === "case-else") {
        if (b.k !== "case") throw new Error("case-else applies to a case icon");
        seq = b.else;
      } else if (op.arm === "case-arm") {
        if (b.k !== "case") throw new Error("case-arm applies to a case icon");
        const key = canonicalJson(valueOfLiteral(op.when));
        const arm = b.arms.find((a) => canonicalJson(valueOfLiteral(a.when)) === key);
        if (!arm) throw new Error("case has no such arm");
        seq = arm.body;
      } else {
        throw new Error("unknown branch arm: " + String((op as { arm: unknown }).arm));
      }
      const at = typeof op.index === "number" && Number.isInteger(op.index) ? Math.max(0, Math.min(seq.length, op.index)) : seq.length;
      seq.splice(at, 0, cloneProgram(op.block));
      return;
    }
    case "add-unit": {
      const u = op.unit;
      if (!u || typeof u !== "object" || typeof u.id !== "string") throw new Error("add-unit needs a unit with an id");
      if (unitById(p, u.id)) throw new Error("unit already exists: " + u.id);
      if (!Array.isArray(u.body)) throw new Error("unit body must be a list");
      p.units.push(cloneProgram(u));
      return;
    }
    case "remove-unit": {
      const i = p.units.findIndex((u) => u.id === op.unit);
      if (i < 0) throw new Error("no such unit: " + op.unit);
      if (p.entry === op.unit) throw new Error("cannot remove the entry unit; set another entry first");
      p.units.splice(i, 1);
      if (p.components) {
        const kept: ComponentRef[] = [];
        for (const comp of p.components) {
          const units = comp.units.filter((id) => id !== op.unit);
          if (units.length > 0) kept.push({ ...comp, units });
        }
        if (kept.length) p.components = kept;
        else delete p.components;
      }
      return;
    }
    case "remove-component": {
      const all = p.components ?? [];
      const doomed = all.filter((c) => c.id === op.componentId || c.id.startsWith(op.componentId + "."));
      if (doomed.length === 0) throw new Error("no such component: " + op.componentId);
      const unitsToRemove = new Set<string>();
      for (const c of doomed) for (const id of c.units) unitsToRemove.add(id);
      if (unitsToRemove.has(p.entry)) throw new Error("cannot remove a component that owns the entry unit; set another entry first");
      p.units = p.units.filter((u) => !unitsToRemove.has(u.id));
      const remaining = all.filter((c) => !doomed.includes(c));
      if (remaining.length) p.components = remaining;
      else delete p.components;
      return;
    }
    case "set-entry": {
      if (!unitById(p, op.unit)) throw new Error("no such unit: " + op.unit);
      p.entry = op.unit;
      return;
    }
    case "set-params": {
      const u = unitById(p, op.unit);
      if (!u) throw new Error("no such unit: " + op.unit);
      if (!Array.isArray(op.params)) throw new Error("params must be a list");
      const seen = new Set<string>();
      const params = op.params.map((prm) => {
        if (!prm || typeof prm.name !== "string" || typeof prm.ty !== "string") throw new Error("each parameter needs a name and a type");
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prm.name)) throw new Error("invalid parameter name: " + prm.name);
        if (seen.has(prm.name)) throw new Error("duplicate parameter name: " + prm.name);
        seen.add(prm.name);
        return { name: prm.name, ty: prm.ty };
      });
      u.params = params;
      return;
    }
    case "set-result": {
      const u = unitById(p, op.unit);
      if (!u) throw new Error("no such unit: " + op.unit);
      if (typeof op.result !== "string") throw new Error("result must be a type name");
      u.result = op.result;
      return;
    }
    case "add-component": {
      const compId = op.componentId;
      if (typeof compId !== "string" || !/^[a-z][a-z0-9-]*$/i.test(compId)) throw new Error("invalid component id: " + String(compId));
      if ((p.components ?? []).some((c) => c.id === compId || c.id.startsWith(compId + "."))) throw new Error("component already exists: " + compId);
      if (p.units.some((u) => u.id.startsWith(compId + "--"))) throw new Error("component unit prefix already in use: " + compId);
      const built = buildComponent(compId, op.program, op.title, op.sourceId, op.sourceHash, op.sourceRevision);
      for (const u of built.units) {
        if (unitById(p, u.id)) throw new Error("unit id collision: " + u.id);
        for (const b of collectBlockIds(u.body)) if (findAnywhere(p, b)) throw new Error("icon id collision: " + b);
      }
      p.units.push(...built.units);
      p.components = [...(p.components ?? []), ...built.refs];
      return;
    }
    case "update-component": {
      const compId = op.componentId;
      if (typeof compId !== "string" || !/^[a-z][a-z0-9-]*$/i.test(compId)) throw new Error("invalid component id: " + String(compId));
      const all = p.components ?? [];
      const doomed = all.filter((c) => c.id === compId || c.id.startsWith(compId + "."));
      if (doomed.length === 0) throw new Error("no such component: " + compId);
      const oldUnits = new Set<string>();
      for (const c of doomed) for (const id of c.units) oldUnits.add(id);
      if (oldUnits.has(p.entry)) throw new Error("cannot update a component that owns the entry unit; set another entry first");
      const built = buildComponent(compId, op.program, op.title, op.sourceId, op.sourceHash, op.sourceRevision);
      for (const u of built.units) {
        if (unitById(p, u.id) && !oldUnits.has(u.id)) throw new Error("unit id collision: " + u.id);
        for (const b of collectBlockIds(u.body)) {
          if (findAnywhereOutside(p, b, oldUnits)) throw new Error("icon id collision: " + b);
        }
      }
      const firstIdx = p.units.findIndex((u) => oldUnits.has(u.id));
      p.units = p.units.filter((u) => !oldUnits.has(u.id));
      const at = firstIdx >= 0 ? Math.min(firstIdx, p.units.length) : p.units.length;
      p.units.splice(at, 0, ...built.units);
      const firstCompIdx = all.indexOf(doomed[0] as ComponentRef);
      const remaining = all.filter((c) => !doomed.includes(c));
      remaining.splice(firstCompIdx >= 0 ? Math.min(firstCompIdx, remaining.length) : remaining.length, 0, ...built.refs);
      p.components = remaining;
      return;
    }
    case "rename-unit": {
      if (!/^[a-z][a-z0-9-]*$/i.test(op.to)) throw new Error("invalid unit id: " + op.to);
      if (op.from === op.to) return;
      const u = unitById(p, op.from);
      if (!u) throw new Error("no such unit: " + op.from);
      if (unitById(p, op.to)) throw new Error("unit already exists: " + op.to);
      u.id = op.to;
      if (p.entry === op.from) p.entry = op.to;
      for (const unit of p.units) {
        walkBlocks(unit.body, (b) => {
          if (b.k === "call" && b.unit === op.from) b.unit = op.to;
        });
      }
      for (const comp of p.components ?? []) comp.units = comp.units.map((id) => (id === op.from ? op.to : id));
      return;
    }
    case "rename-var-all": {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(op.to)) throw new Error("invalid name: " + op.to);
      if (op.from === op.to) return;
      const renamedParamUnits = new Set<string>();
      for (const unit of p.units) {
        const names = unitNames(unit);
        if (!names.has(op.from)) continue;
        if (names.has(op.to)) throw new Error(`${unit.id}: rename target already exists: ${op.to}`);
        if (unit.params.some((prm) => prm.name === op.from)) renamedParamUnits.add(unit.id);
        for (const prm of unit.params) if (prm.name === op.from) prm.name = op.to;
        walkBlocks(unit.body, (b) => renameInBlock(b, op.from, op.to));
      }
      for (const unit of p.units) {
        walkBlocks(unit.body, (b) => {
          if (b.k !== "call") return;
          if (!renamedParamUnits.has(b.unit)) return;
          if (!Object.prototype.hasOwnProperty.call(b.args, op.from)) return;
          if (Object.prototype.hasOwnProperty.call(b.args, op.to)) throw new Error(`${unit.id}/${b.id}: call already has argument ${op.to}`);
          b.args[op.to] = b.args[op.from] as Expr;
          delete b.args[op.from];
        });
      }
      return;
    }
    case "duplicate": {
      const loc = locate(p, op.block);
      if (!loc) throw new Error("no such icon: " + op.block);
      if (!op.newId || findAnywhere(p, op.newId)) throw new Error("icon id already exists: " + op.newId);
      const copy = cloneBlockFresh(loc.block, op.newId, op.newId);
      for (const bid of collectBlockIds([copy])) if (findAnywhere(p, bid)) throw new Error("icon id already exists: " + bid);
      if (op.after !== undefined && op.after !== null) {
        if (op.after === op.block) throw new Error("duplicate cannot insert after itself");
        const afterLoc = locate(p, op.after);
        if (!afterLoc) throw new Error("no such icon: " + op.after);
        if (afterLoc.unit.id !== loc.unit.id) throw new Error(`icon ${op.after} belongs to unit ${afterLoc.unit.id}, not ${loc.unit.id}`);
        afterLoc.seq.splice(afterLoc.index + 1, 0, copy);
      } else {
        loc.seq.splice(loc.index + 1, 0, copy);
      }
      return;
    }
    case "move-block": {
      const target = unitById(p, op.unit);
      if (!target) throw new Error("no such unit: " + op.unit);
      if (op.after === op.block) throw new Error("cannot move an icon after itself");
      const loc = locate(p, op.block);
      if (!loc) throw new Error("no such icon: " + op.block);
      if (op.after !== null) {
        const afterCheck = locate(p, op.after);
        if (!afterCheck) throw new Error("no such icon: " + op.after);
        if (afterCheck.unit.id !== op.unit) throw new Error(`icon ${op.after} belongs to unit ${afterCheck.unit.id}, not ${op.unit}`);
      }
      const [moved] = loc.seq.splice(loc.index, 1);
      if (!moved) throw new Error("no such icon: " + op.block);
      if (op.after === null) target.body.unshift(moved);
      else {
        const afterLoc = locate(p, op.after);
        if (!afterLoc) {
          loc.seq.splice(loc.index, 0, moved);
          throw new Error("no such icon: " + op.after);
        }
        afterLoc.seq.splice(afterLoc.index + 1, 0, moved);
      }
      return;
    }
    case "delete": {
      const loc = locate(p, op.block);
      if (!loc) throw new Error("no such icon: " + op.block);
      if (loc.seq.length === 1 && loc.unit.body === loc.seq) {
        // Leave the unit empty; the checker reports W3 rather than silently
        // inventing a replacement icon.
      }
      loc.seq.splice(loc.index, 1);
      return;
    }
    case "wrap": {
      const loc = locate(p, op.block);
      if (!loc) throw new Error("no such icon: " + op.block);
      const id = freshId(p, op.block + "." + op.kind);
      const cond: Expr = op.cond ?? { lit: true };
      const wrapper: Block =
        op.kind === "loop"
          ? { k: "loop", id, while: cond, body: [loc.block] }
          : op.kind === "case"
            ? { k: "case", id, on: cond, arms: [{ when: op.when ?? 0, body: [loc.block] }], else: [] }
            : { k: "if", id, cond, then: [loc.block], else: [] };
      loc.seq.splice(loc.index, 1, wrapper);
      return;
    }
    case "rename-var": {
      const u = unitById(p, op.unit);
      if (!u) throw new Error("no such unit: " + op.unit);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(op.to)) throw new Error("invalid name: " + op.to);
      if (op.from === op.to) return;
      const names = unitNames(u);
      if (names.has(op.to)) throw new Error(`rename target already exists: ${op.to}`);
      if (!names.has(op.from)) throw new Error(`no such name: ${op.from}`);
      for (const prm of u.params) if (prm.name === op.from) prm.name = op.to;
      walkBlocks(u.body, (b) => {
        renameInBlock(b, op.from, op.to);
      });
      return;
    }
    default:
      break;
  }
  const loc = op.op === "add-arm" || op.op === "remove-arm" ? locate(p, op.block) : locate(p, op.block);
  if (!loc) throw new Error("no such icon: " + (op as { block: string }).block);
  const b = loc.block;
  switch (op.op) {
    case "set-op": {
      if (b.k !== "act") throw new Error("set-op applies to an action icon");
      b.op = op.opName;
      if (op.opName !== "" && op.opName !== "?") delete b.blank;
      return;
    }
    case "set-arg": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-arg applies to an action or call icon");
      b.args[op.arg] = op.expr;
      return;
    }
    case "set-lit": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-lit applies to an action or call icon");
      b.args[op.arg] = { lit: op.value };
      return;
    }
    case "set-var": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-var applies to an action or call icon");
      b.args[op.arg] = { var: op.name };
      return;
    }
    case "set-call": {
      if (b.k !== "call") throw new Error("set-call applies to a call icon");
      b.unit = op.unit;
      if (op.into !== undefined) {
        if (op.into === null) delete b.into;
        else b.into = op.into;
      }
      return;
    }
    case "set-into": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-into applies to an action or call icon");
      if (op.name === null) delete b.into;
      else b.into = op.name;
      return;
    }
    case "set-args": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-args applies to an action or call icon");
      b.args = op.args;
      return;
    }
    case "set-ret": {
      if (b.k !== "ret") throw new Error("set-ret applies to an end icon");
      b.value = op.expr;
      return;
    }
    case "set-cond": {
      if (b.k === "if") b.cond = op.expr;
      else if (b.k === "loop") b.while = op.expr;
      else if (b.k === "case") b.on = op.expr;
      else throw new Error("set-cond applies to a question, case or loop icon");
      return;
    }
    case "set-op-at": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-op-at applies to an action or call icon");
      const root = b.args[op.arg];
      if (!root) throw new Error(`no argument ${op.arg}`);
      const at = walkExpr(root, op.path);
      if (!("op" in at)) throw new Error("the selected expression is not an operator application");
      at.op = op.opName;
      return;
    }
    case "set-lit-at": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-lit-at applies to an action or call icon");
      const root = b.args[op.arg];
      if (!root) throw new Error(`no argument ${op.arg}`);
      if (op.path.length === 0) {
        b.args[op.arg] = { lit: op.value };
        return;
      }
      const parent = walkExpr(root, op.path.slice(0, -1));
      const idx = op.path[op.path.length - 1];
      if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0) throw new Error("expression path index is invalid");
      if (!("op" in parent)) throw new Error("the path does not lead through an operator application");
      if (idx >= parent.args.length) throw new Error(`expression path index ${idx} is out of range`);
      parent.args[idx] = { lit: op.value };
      return;
    }
    case "set-note": {
      if (b.k !== "act" && b.k !== "call") throw new Error("set-note applies to an action or call icon");
      if (op.note === null) delete b.note;
      else b.note = op.note;
      return;
    }
    case "add-arm": {
      if (b.k !== "case") throw new Error("add-arm applies to a case icon");
      if (b.arms.some((a) => canonicalJson(valueOfLiteral(a.when)) === canonicalJson(valueOfLiteral(op.when)))) {
        throw new Error("case already has that arm");
      }
      b.arms.push({ when: op.when, body: [] });
      return;
    }
    case "remove-arm": {
      if (b.k !== "case") throw new Error("remove-arm applies to a case icon");
      const key = canonicalJson(valueOfLiteral(op.when));
      const i = b.arms.findIndex((a) => canonicalJson(valueOfLiteral(a.when)) === key);
      if (i < 0) throw new Error("case has no such arm");
      b.arms.splice(i, 1);
      return;
    }
    default:
      throw new Error("unknown patch operation: " + (op as { op: string }).op);
  }
}

function walkExpr(e: Expr, path: number[]): Expr {
  let cur = e;
  for (const i of path) {
    if (!("op" in cur)) throw new Error("expression path leaves the operator tree");
    const next = cur.args[i];
    if (!next) throw new Error("expression path out of range");
    cur = next;
  }
  return cur;
}

function unitNames(u: Unit): Set<string> {
  const names = new Set<string>();
  for (const prm of u.params) names.add(prm.name);
  const exprNames = (e: Expr): void => {
    if ("var" in e) names.add(e.var);
    else if ("op" in e) e.args.forEach(exprNames);
  };
  walkBlocks(u.body, (b) => {
    if (b.k === "act" || b.k === "call") {
      if (b.into) names.add(b.into);
      for (const e of Object.values(b.args)) exprNames(e);
    } else if (b.k === "if") exprNames(b.cond);
    else if (b.k === "loop") exprNames(b.while);
    else if (b.k === "case") exprNames(b.on);
    else if (b.k === "ret") exprNames(b.value);
  });
  return names;
}

function renameInBlock(b: Block, from: string, to: string): void {
  const inExpr = (e: Expr): Expr => {
    if ("var" in e) return e.var === from ? { var: to } : e;
    if ("op" in e) return { op: e.op, args: e.args.map(inExpr) };
    return e;
  };
  if (b.k === "act" || b.k === "call") {
    for (const k of Object.keys(b.args)) b.args[k] = inExpr(b.args[k] as Expr);
    if (b.into === from) b.into = to;
  } else if (b.k === "if") b.cond = inExpr(b.cond);
  else if (b.k === "loop") b.while = inExpr(b.while);
  else if (b.k === "case") b.on = inExpr(b.on);
  else if (b.k === "ret") b.value = inExpr(b.value);
}

function collectBlockIds(body: Block[]): string[] {
  const ids: string[] = [];
  walkBlocks(body, (b) => ids.push(b.id));
  return ids;
}

function cloneBlockFresh(b: Block, newRootId: string, prefix: string): Block {
  const copy = cloneProgram(b);
  const walk = (node: Block, root: boolean): void => {
    const oldId = node.id;
    node.id = root ? newRootId : `${prefix}.${oldId}`;
    if (node.k === "if") {
      for (const x of node.then) walk(x, false);
      for (const x of node.else) walk(x, false);
    } else if (node.k === "loop") {
      for (const x of node.body) walk(x, false);
    } else if (node.k === "case") {
      for (const arm of node.arms) for (const x of arm.body) walk(x, false);
      for (const x of node.else) walk(x, false);
    }
  };
  walk(copy, true);
  return copy;
}

function buildComponent(
  compId: string,
  src: Program,
  title?: I18n,
  sourceId?: string,
  sourceHash?: string,
  sourceRevision?: number,
): { units: Unit[]; refs: ComponentRef[] } {
  if (!src || typeof src !== "object" || !Array.isArray(src.units)) throw new Error("component update needs a source program");
  const srcCheck = checkProgram(src);
  if (!srcCheck.ok) throw new Error("source program is not well-formed: " + (srcCheck.errors[0]?.en ?? "invalid"));
  const unitMap = new Map<string, string>();
  for (const u of src.units) unitMap.set(u.id, `${compId}--${u.id}`);
  const rewriteBlock = (b: Block): Block => {
    const c = cloneProgram(b);
    c.id = `${compId}.${b.id}`;
    if (c.k === "call" && unitMap.has(c.unit)) c.unit = unitMap.get(c.unit) as string;
    if (c.k === "if") {
      c.then = c.then.map(rewriteBlock);
      c.else = c.else.map(rewriteBlock);
    } else if (c.k === "loop") {
      c.body = c.body.map(rewriteBlock);
    } else if (c.k === "case") {
      c.arms = c.arms.map((arm) => ({ when: arm.when, body: arm.body.map(rewriteBlock) }));
      c.else = c.else.map(rewriteBlock);
    }
    return c;
  };
  const units: Unit[] = src.units.map((u) => ({
    ...cloneProgram(u),
    id: `${compId}--${u.id}`,
    title: { en: `${title?.en ?? src.title.en} · ${u.title.en}`, zh: `${title?.zh ?? src.title.zh} · ${u.title.zh}` },
    body: u.body.map(rewriteBlock),
  }));
  const refs: ComponentRef[] = [{
    id: compId,
    title: title ?? src.title,
    source: {
      id: sourceId ?? src.id,
      hash: sourceHash ?? "",
      ...(sourceRevision !== undefined ? { revision: sourceRevision } : {}),
    },
    units: units.map((u) => u.id),
  }];
  for (const nested of src.components ?? []) {
    refs.push({
      id: `${compId}.${nested.id}`,
      title: nested.title,
      source: nested.source,
      units: nested.units.map((uid) => `${compId}--${uid}`),
    });
  }
  return { units, refs };
}

function findAnywhereOutside(p: Program, id: string, excluded: Set<string>): Block | undefined {
  let found: Block | undefined;
  for (const u of p.units) {
    if (excluded.has(u.id)) continue;
    walkBlocks(u.body, (b) => {
      if (b.id === id) found = b;
    });
  }
  return found;
}

function findAnywhere(p: Program, id: string): Block | undefined {
  let found: Block | undefined;
  for (const u of p.units) walkBlocks(u.body, (b) => {
    if (b.id === id) found = b;
  });
  return found;
}

function freshId(p: Program, base: string): string {
  let id = base;
  let n = 1;
  while (findAnywhere(p, id)) {
    n += 1;
    id = base + "-" + n;
  }
  return id;
}

/** Validate a candidate program without touching the store. */

// ---------------------------------------------------------------------------
// In-graph patch encoding.
//
// A graph program can only name values, so a patch made from inside a run is
// encoded as nested lists. The encoding is deliberately small and declarative:
//
//   ["set-op", icon, "int/mul"]
//   ["set-lit", icon, arg, 42]
//   ["set-var", icon, arg, "x"]
//   ["set-call", icon, "unit"]
//   ["set-into", icon, "x"] | ["set-into", icon, null]
//   ["set-cond", icon, expr]
//   ["insert-after", after, id, unit, "core/print", null, [["value", ["lit", 1]]]]
//   ["delete", icon]
//   ["wrap", icon, "if", expr]
//
// expr ::= ["lit", v] | ["var", "x"] | ["op", "name", expr...]

export function decodePatchValue(v: Value): PatchOp[] {
  if (!Array.isArray(v)) throw new Error("patch ops must be a list of records");
  return v.map((item) => (isRecordValue(item) ? decodeRecord(item) : decodeOne(item)));
}

function recField(r: RecordValue, key: string, fallback: Value = null): Value {
  return Object.prototype.hasOwnProperty.call(r, key) ? (r[key] as Value) : fallback;
}

function recText(r: RecordValue, key: string): string {
  const v = recField(r, key);
  if (typeof v !== "string") throw new Error(`${key} must be text`);
  return v;
}

function recExpr(v: Value): Expr {
  if (!isRecordValue(v)) return decodeExpr(v);
  if (Object.prototype.hasOwnProperty.call(v, "lit")) return { lit: literalJson(recField(v, "lit")) };
  if (typeof v.var === "string") return { var: v.var };
  if (typeof v.op === "string") {
    const args = Array.isArray(v.args) ? v.args.map((a) => recExpr(a)) : [];
    return { op: v.op, args };
  }
  return decodeExpr(v);
}

function decodeRecord(r: RecordValue): PatchOp {
  const tag = recText(r, "op");
  const blockOf = (): string => recText(r, "block");
  switch (tag) {
    case "remove-component":
      return { op: "remove-component", componentId: recText(r, "componentId") };
    case "rename-unit":
      return { op: "rename-unit", from: recText(r, "from"), to: recText(r, "to") };
    case "rename-var-all":
      return { op: "rename-var-all", from: recText(r, "from"), to: recText(r, "to") };
    case "duplicate": {
      const after = recField(r, "after");
      return { op: "duplicate", block: recText(r, "block"), newId: recText(r, "newId"), after: after === null || after === undefined || after === "" ? null : asText(after, "icon id") };
    }
    case "move-block": {
      const after = recField(r, "after");
      return { op: "move-block", block: recText(r, "block"), unit: recText(r, "unit"), after: after === null || after === "" ? null : asText(after, "icon id") };
    }
    case "update-component": {
      const program = literalJson(recField(r, "program")) as Program;
      const titleRaw = recField(r, "title");
      const title = isRecordValue(titleRaw) && typeof titleRaw.en === "string" && typeof titleRaw.zh === "string" ? { en: titleRaw.en, zh: titleRaw.zh } : undefined;
      const sr = recField(r, "sourceRevision");
      return {
        op: "update-component",
        componentId: recText(r, "componentId"),
        program,
        ...(title ? { title } : {}),
        ...(typeof recField(r, "sourceId") === "string" ? { sourceId: recField(r, "sourceId") as string } : {}),
        ...(typeof recField(r, "sourceHash") === "string" ? { sourceHash: recField(r, "sourceHash") as string } : {}),
        ...(typeof sr === "bigint" ? { sourceRevision: Number(sr) } : {}),
      };
    }
    case "set-op":
      return { op: "set-op", block: blockOf(), opName: recText(r, "opName") };
    case "set-lit":
      return { op: "set-lit", block: blockOf(), arg: recText(r, "arg"), value: literalJson(recField(r, "value")) };
    case "set-var":
      return { op: "set-var", block: blockOf(), arg: recText(r, "arg"), name: recText(r, "name") };
    case "set-call":
      return { op: "set-call", block: blockOf(), unit: recText(r, "unit") };
    case "set-into": {
      const name = recField(r, "name");
      return { op: "set-into", block: blockOf(), name: name === null || name === "" ? null : asText(name, "name") };
    }
    case "set-cond":
      return { op: "set-cond", block: blockOf(), expr: recExpr(recField(r, "expr")) };
    case "set-ret":
      return { op: "set-ret", block: blockOf(), expr: recExpr(recField(r, "expr")) };
    case "set-op-at":
      return { op: "set-op-at", block: blockOf(), arg: recText(r, "arg"), path: pathOf(recField(r, "path")), opName: recText(r, "opName") };
    case "set-lit-at":
      return { op: "set-lit-at", block: blockOf(), arg: recText(r, "arg"), path: pathOf(recField(r, "path")), value: literalJson(recField(r, "value")) };
    case "set-note": {
      const text = recText(r, "note");
      return { op: "set-note", block: blockOf(), note: { en: text, zh: text } };
    }
    case "delete":
      return { op: "delete", block: blockOf() };
    case "wrap":
      return { op: "wrap", block: blockOf(), kind: recText(r, "kind") === "loop" ? "loop" : "if", cond: recExpr(recField(r, "cond")) };
    case "insert-after":
    case "insert": {
      const after = recField(r, "block");
      const id = recText(r, "id");
      const unit = recText(r, "unit");
      const opName = recText(r, "opName");
      const intoRaw = recField(r, "into");
      const into = intoRaw === null || intoRaw === "" ? undefined : asText(intoRaw, "name");
      const argsRaw = recField(r, "args");
      const args: Record<string, Expr> = {};
      if (isRecordValue(argsRaw)) {
        for (const [k, x] of Object.entries(argsRaw)) args[k] = recExpr(x as Value);
      }
      const b: Block = { k: "act", id, op: opName, args };
      if (into !== undefined) b.into = into;
      return { op: "insert", unit, after: after === null || after === "" ? null : asText(after, "icon id"), block: b };
    }
    default:
      throw new Error("unknown record patch op: " + tag);
  }
}

function decodeOne(item: Value): PatchOp {
  if (!Array.isArray(item) || typeof item[0] !== "string") throw new Error("each patch op must be a record with an op field");
  const tag = item[0];
  const blockOf = (): string => asText(item[1], "icon id");
  switch (tag) {
    case "remove-component":
      return { op: "remove-component", componentId: asText(item[1], "component id") };
    case "set-op":
      return { op: "set-op", block: blockOf(), opName: asText(item[2], "operator") };
    case "set-lit":
      return { op: "set-lit", block: blockOf(), arg: asText(item[2], "argument"), value: literalJson(item[3]) };
    case "set-var":
      return { op: "set-var", block: blockOf(), arg: asText(item[2], "argument"), name: asText(item[3], "name") };
    case "set-call":
      return { op: "set-call", block: blockOf(), unit: asText(item[2], "unit") };
    case "set-into": {
      const name = item[2] === null || item[2] === "" ? null : asText(item[2], "name");
      return { op: "set-into", block: blockOf(), name };
    }
    case "set-cond":
      return { op: "set-cond", block: blockOf(), expr: decodeExpr(item[2]) };
    case "set-ret":
      return { op: "set-ret", block: blockOf(), expr: decodeExpr(item[2]) };
    case "set-op-at": {
      const arg = asText(item[2], "argument");
      const path = pathOf(item[3]);
      return { op: "set-op-at", block: blockOf(), arg, path, opName: asText(item[4], "operator") };
    }
    case "set-lit-at": {
      const arg = asText(item[2], "argument");
      const path = pathOf(item[3]);
      return { op: "set-lit-at", block: blockOf(), arg, path, value: literalJson(item[4]) };
    }
    case "set-note": {
      const text = asText(item[2], "note");
      return { op: "set-note", block: blockOf(), note: { en: text, zh: text } };
    }
    case "delete":
      return { op: "delete", block: blockOf() };
    case "rename-unit":
      return { op: "rename-unit", from: asText(item[1], "unit id"), to: asText(item[2], "unit id") };
    case "rename-var-all":
      return { op: "rename-var-all", from: asText(item[1], "name"), to: asText(item[2], "name") };
    case "duplicate":
      return { op: "duplicate", block: blockOf(), newId: asText(item[2], "new icon id"), after: item[3] === null || item[3] === undefined || item[3] === "" ? null : asText(item[3], "icon id") };
    case "move-block":
      return { op: "move-block", block: blockOf(), unit: asText(item[2], "unit"), after: item[3] === null || item[3] === undefined || item[3] === "" ? null : asText(item[3], "icon id") };
    case "wrap":
      return { op: "wrap", block: blockOf(), kind: asText(item[2], "kind") === "loop" ? "loop" : "if", cond: decodeExpr(item[3]) };
    case "insert-after": {
      const after = item[1] === null || item[1] === "" ? null : asText(item[1], "icon id");
      const id = asText(item[2], "new icon id");
      const unit = asText(item[3], "unit");
      const opName = asText(item[4], "operator");
      const into = item[5] === null || item[5] === "" ? undefined : asText(item[5], "name");
      const argsRaw = item[6];
      const args: Record<string, Expr> = {};
      if (Array.isArray(argsRaw)) {
        for (const pair of argsRaw) {
          if (!Array.isArray(pair) || pair.length < 2) throw new Error("argument pairs must be [name, expr]");
          args[asText(pair[0], "argument")] = decodeExpr(pair[1]);
        }
      }
      const b: Block = { k: "act", id, op: opName, args };
      if (into !== undefined) b.into = into;
      return { op: "insert", unit, after, block: b };
    }
    default:
      throw new Error("unknown in-graph patch op: " + tag);
  }
}

function pathOf(v: Value | undefined): number[] {
  if (!Array.isArray(v)) throw new Error("expression path must be a list of indices");
  return v.map((x) => {
    if (typeof x !== "bigint" || x < 0n) throw new Error("expression path indices must be non-negative integers");
    const n = Number(x);
    if (!Number.isSafeInteger(n)) throw new Error("expression path index is too large");
    return n;
  });
}

function asText(v: Value | undefined, what: string): string {
  if (typeof v !== "string") throw new Error(what + " must be text");
  return v;
}

function literalJson(v: Value | undefined): unknown {
  if (v === undefined) return null;
  if (v === null || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "bigint") return Number.isSafeInteger(Number(v)) ? Number(v) : { $int: v.toString() };
  if (Array.isArray(v)) return v.map(literalJson);
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = literalJson(x as Value);
  return out;
}

export function decodeExpr(v: Value | undefined): Expr {
  if (!Array.isArray(v)) return { lit: literalJson(v) };
  if (v.length === 0) return { lit: [] };
  const tag = v[0];
  if (tag === "lit") return { lit: literalJson(v[1]) };
  if (tag === "var") return { var: asText(v[1], "name") };
  if (tag === "op") {
    const name = asText(v[1], "operator");
    return { op: name, args: v.slice(2).map((x) => decodeExpr(x)) };
  }
  // A bare list is a literal list.
  return { lit: v.map(literalJson) };
}


