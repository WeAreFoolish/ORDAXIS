// The machine: a state machine over the explicit control-flow graph.
//
// One step = one icon. The cursor is a (frame, node) pair; a frame carries the
// unit's environment. Calls push frames; end icons pop them. The machine never
// interprets source text, and it never consults the drawing.

import { type Value, canonicalJson, encodeValue, eqValue, show, valueOfLiteral } from "./value.ts";
import { type Expr, type Program, type Block, unitById, programHash } from "./ir.ts";
import { parseTy, tyOfValue, unify } from "./types.ts";
import { flatten, type Cfg } from "./cfg.ts";
import { Fault, applyPure, ensureValueBudget, opByName, opNames, type EvalCtx } from "./ops.ts";
import { kernelDescription } from "./model.ts";
import { decodePatchValue, type PatchOp } from "./patch.ts";

export interface RuntimeHost {
  applyPatch(ops: PatchOp[], note: string): { program: Program; revision: number; hash: string; summary: string };
  methodNames(): string[];
  dataDir?: string;
}

export interface FrameView {
  unit: string;
  node: string;
  vars: Record<string, unknown>;
  into?: string;
}

export interface RunState {
  id: string;
  programId: string;
  revision: number;
  hash: string;
  unit: string;
  status: "ready" | "running" | "done" | "error" | "paused";
  steps: number;
  maxSteps: number;
  frames: FrameView[];
  depth: number;
  current: { unit: string; node: string; kind: string } | null;
  output: { step: number; text: string }[];
  notes: { step: number; text: string }[];
  result: unknown;
  error: { code: string; en: string; zh: string; node?: string; unit?: string } | null;
  trace: { step: number; node: string; unit: string }[];
  counts: Record<string, number>;
  observations: Record<string, { label: string; value: unknown }>;
  patches: { step: number; revision: number; hash: string; summary: string }[];
  budgetPaused: boolean;
  elapsedMs: number;
}

interface Frame {
  unit: string;
  node: string;
  vars: Record<string, Value>;
  into?: string;
  result?: Value;
  callSite?: string;
}

const OUT_LIMIT = 200_000; // bytes
const NOTE_LIMIT = 200;
const WALL_LIMIT_MS = 60_000;

export const DEFAULT_MAX_STEPS = 200_000;

function newMap<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

export class Run {
  id: string;
  programId: string;
  program: Program;
  revision: number;
  entryUnit: string;
  frames: Frame[] = [];
  status: RunState["status"] = "ready";
  steps = 0;
  maxSteps: number;
  output: { step: number; text: string }[] = [];
  outputLen = 0;
  notes: { step: number; text: string }[] = [];
  trace: { step: number; node: string; unit: string }[] = [];
  counts: Record<string, number> = newMap<number>();
  observations: Record<string, { label: string; value: unknown }> = newMap<{ label: string; value: unknown }>();
  patches: { step: number; revision: number; hash: string; summary: string }[] = [];
  result: Value = null;
  error: RunState["error"] = null;
  activeMs = 0;
  ended = 0;
  private cfgs = new Map<string, Cfg>();
  private succ = new Map<string, string>();
  private host: RuntimeHost;
  args: unknown[];

  constructor(id: string, program: Program, revision: number, host: RuntimeHost, unit?: string, args: unknown[] = [], maxSteps = DEFAULT_MAX_STEPS) {
    this.id = id;
    this.programId = program.id;
    this.program = program;
    this.revision = revision;
    this.entryUnit = unit ?? program.entry;
    this.host = host;
    this.args = args;
    this.maxSteps = maxSteps;
    this.rebuild();
    const u = unitById(program, this.entryUnit);
    if (!u) {
      this.status = "error";
      this.error = { code: "E-CALL", en: "no such unit: " + this.entryUnit, zh: "不存在的过程：" + this.entryUnit };
      return;
    }
    const vars: Record<string, Value> = newMap<Value>();
    if (this.args.length !== u.params.length) {
      this.status = "error";
      this.error = {
        code: "E-ARGS",
        en: `${this.entryUnit} expects ${u.params.length} argument(s), got ${this.args.length}`,
        zh: `${this.entryUnit} 需要 ${u.params.length} 个参数，实际 ${this.args.length} 个`,
      };
      return;
    }
    for (let i = 0; i < u.params.length; i++) {
      const prm = u.params[i] as { name: string; ty: string };
      let value: Value;
      try {
        value = valueOfLiteral(this.args[i]);
      } catch (e) {
        this.status = "error";
        this.error = { code: "E-PARAM", en: `argument ${prm.name}: ${(e as Error).message}`, zh: `参数 ${prm.name} 无法解析` };
        return;
      }
      let want;
      try {
        want = parseTy(prm.ty);
      } catch {
        this.status = "error";
        this.error = { code: "E-PARAM", en: `parameter ${prm.name} has an invalid type`, zh: `参数 ${prm.name} 的类型无效` };
        return;
      }
      const got = tyOfValue(value);
      if (got.k === "Bad" || !unify(want, got, new Map())) {
        this.status = "error";
        this.error = { code: "E-ARGS", en: `argument ${prm.name} expects ${prm.ty}`, zh: `参数 ${prm.name} 需要类型 ${prm.ty}` };
        return;
      }
      vars[prm.name] = value;
    }
    this.frames.push({ unit: this.entryUnit, node: this.entryUnit + ":begin", vars });
    this.status = "ready";
  }

  private rebuild(): void {
    this.cfgs.clear();
    this.succ.clear();
    for (const u of this.program.units) {
      const g = flatten(this.program, u.id);
      this.cfgs.set(u.id, g);
      for (const e of g.edges) this.succ.set(e.from + "\u0000" + e.port, e.to);
    }
  }

  private cfg(unit: string): Cfg {
    const g = this.cfgs.get(unit);
    if (!g) throw new Fault("E-UNIT", "no unit " + unit, "不存在的过程 " + unit);
    return g;
  }

  private frame(): Frame {
    const f = this.frames[this.frames.length - 1];
    if (!f) throw new Fault("E-FRAME", "run has no active frame", "运行没有活动帧");
    return f;
  }

  private node() {
    const f = this.frame();
    const n = this.cfg(f.unit).nodes.find((x) => x.id === f.node);
    if (!n) throw new Fault("E-NODE", `icon ${f.node} no longer exists in ${f.unit}`, `图标 ${f.node} 已不在过程 ${f.unit} 中`);
    return n;
  }

  private next(port: string): void {
    const f = this.frame();
    const to = this.succ.get(f.node + "\u0000" + port);
    if (!to) throw new Fault("E-FLOW", `icon ${f.node} has no ${port} exit`, `图标 ${f.node} 没有 ${port} 出口`);
    f.node = to;
  }

  private evalCtx(): EvalCtx {
    const k = kernelDescription();
    const methods = this.host.methodNames();
    return {
      program: this.program,
      unit: this.frame().unit,
      revision: this.revision,
      dataDir: this.host.dataDir,
      live: {
        units: this.program.units.map((u) => u.id),
        ops: registryNames().map((name) => {
          const o = k.operators.find((x) => x.name === name);
          return o ? `${o.name} : ${o.signature} — ${o.law}` : name;
        }),
        rules: k.rules.map((r) => `${r.id} : ${r.en}`),
        machine: k.machine.map((m) => `${m.id} : ${m.en}`),
        methods: methods.map((name) => {
          const m = k.methods.find((x) => x.name === name);
          return m ? `${m.name} : ${m.en}` : name;
        }),
        values: k.values.map((v) => `${v.name} : ${v.en}`),
        kinds: k.kinds.map((x) => `${x.kind} : ${x.ports.length ? x.ports.join(", ") : "no exit"} — ${x.en}`),
        spec: k.spec.map((x) => `${x.id} : ${x.en}`),
      },
    };
  }

  evalExpr(e: Expr): Value {
    if ("lit" in e) return valueOfLiteral(e.lit);
    if ("var" in e) {
      const f = this.frame();
      if (!Object.prototype.hasOwnProperty.call(f.vars, e.var)) throw new Fault("E-UNBOUND", `name ${e.var} is not bound`, `名字 ${e.var} 尚未绑定`);
      return f.vars[e.var] as Value;
    }
    const op = opByName(e.op);
    if (!op) throw new Fault("E-OP", `unknown operator ${e.op}`, `未知算子 ${e.op}`);
    const args = e.args.map((a) => this.evalExpr(a));
    return applyChecked(op.name, args, this.evalCtx());
  }

  step(n = 1): void {
    if (this.status === "done" || this.status === "error") return;
    // A budget pause is an observation boundary, not a dead end: continuing
    // grants another window.
    if (this.status === "paused") this.maxSteps = Math.max(this.maxSteps, this.steps + 50_000);
    this.status = "running";
    const callStart = Date.now();
    const activeElapsed = (): number => this.activeMs + Math.max(0, Date.now() - callStart);
    try {
      for (let i = 0; i < n; i++) {
        if (this.steps >= this.maxSteps) {
          this.status = "paused";
          return;
        }
        this.one();
        this.steps += 1;
        // Only active execution time counts; time spent idle between user
        // steps is never charged to the program.
        if ((this.steps & 255) === 0 && activeElapsed() > WALL_LIMIT_MS) {
          throw new Fault("E-BUDGET", "active time budget reached", "超过活动时间预算");
        }
        const at: string = this.status;
        if (at === "done" || at === "error") break;
      }
      const after: string = this.status;
      if (after === "running") this.status = this.frames.length ? "ready" : "done";
    } catch (e) {
      this.status = "error";
      const f = e instanceof Fault ? e : new Fault("E-INTERNAL", String((e as Error).message ?? e), "内部错误：" + String((e as Error).message ?? e));
      const node = this.frames[this.frames.length - 1];
      this.error = { code: f.code, en: f.en, zh: f.zh, node: node?.node, unit: node?.unit };
      this.ended = Date.now();
    } finally {
      this.activeMs += Math.max(0, Date.now() - callStart);
    }
  }

  finish(): void {
    let guard = 0;
    while (this.status !== "done" && this.status !== "error" && guard < 10_000_000) {
      const before = this.steps;
      this.step(Math.max(1, Math.min(50_000, this.maxSteps - this.steps || 1)));
      if (this.status === "paused") return;
      if (this.steps === before) break;
      guard += 1;
    }
  }

  private one(): void {
    const f = this.frame();
    const node = this.node();
    this.counts[node.id] = (this.counts[node.id] ?? 0) + 1;
    this.trace.push({ step: this.steps + 1, node: node.id, unit: f.unit });
    if (this.trace.length > 120) this.trace.shift();
    switch (node.kind) {
      case "begin":
        this.next("next");
        return;
      case "act": {
        const b = node.block as Extract<Block, { k: "act" }>;
        const op = opByName(b.op);
        if (!op) throw new Fault("E-OP", "unknown operator " + b.op, "未知算子 " + b.op);
        const args = op.params.map((prm) => {
          const e = b.args[prm.name];
          if (!e) throw new Fault("E-OP", `${b.op} misses ${prm.name}`, `${b.op} 缺少参数 ${prm.name}`);
          return this.evalExpr(e);
        });
        this.effect(b, op.name, args);
        if (op.name === "core/set" && b.into) this.observations[node.id] = { label: b.into, value: encodeValue(args[0] as Value) };
        else if (args.length > 0) this.observations[node.id] = { label: op.params[0]?.name ?? "value", value: encodeValue(args[0] as Value) };
        this.next("next");
        return;
      }
      case "call": {
        const b = node.block as Extract<Block, { k: "call" }>;
        const callee = unitById(this.program, b.unit);
        if (!callee) throw new Fault("E-CALL", "no such unit " + b.unit, "不存在的过程 " + b.unit);
        const vars: Record<string, Value> = newMap<Value>();
        for (const prm of callee.params) {
          const e = b.args[prm.name];
          if (!e) throw new Fault("E-ARG", `call to ${b.unit} misses ${prm.name}`, `调用 ${b.unit} 缺少参数 ${prm.name}`);
          const value = this.evalExpr(e);
          ensureValueBudget(value);
          vars[prm.name] = value;
        }
        this.observations[node.id] = { label: b.unit, value: Object.entries(vars).map(([k, x]) => [k, encodeValue(x)]) };
        this.next("next");
        if (this.frames.length > 2000) throw new Fault("E-STACK", "call stack too deep", "调用栈过深");
        const frame: Frame = { unit: callee.id, node: callee.id + ":begin", vars };
        if (b.into) frame.into = b.into;
        frame.callSite = node.id;
        this.frames.push(frame);
        return;
      }
      case "question": {
        const b = node.block as Extract<Block, { k: "if" }>;
        const v = this.evalExpr(b.cond);
        if (typeof v !== "boolean") throw new Fault("E-TYPE", "condition is not Bool", "条件不是 Bool");
        this.observations[node.id] = { label: "cond", value: v };
        this.next(v ? "yes" : "no");
        return;
      }
      case "loopHead": {
        const b = node.block as Extract<Block, { k: "loop" }>;
        const v = this.evalExpr(b.while);
        if (typeof v !== "boolean") throw new Fault("E-TYPE", "loop condition is not Bool", "循环条件不是 Bool");
        this.observations[node.id] = { label: "while", value: v };
        this.next(v ? "body" : "exit");
        return;
      }
      case "loopEnd":
        this.next("back");
        return;
      case "case": {
        const b = node.block as Extract<Block, { k: "case" }>;
        const on = this.evalExpr(b.on);
        this.observations[node.id] = { label: "on", value: encodeValue(on) };
        // The port name is the canonical form of the matched arm's literal.
        let port = "else";
        for (const arm of b.arms) {
          let lit: Value;
          try {
            lit = valueOfLiteral(arm.when);
          } catch {
            continue;
          }
          if (eqValue(on, lit)) {
            port = casePortName(lit);
            break;
          }
        }
        this.next(port);
        return;
      }
      case "ret": {
        const b = node.block as Extract<Block, { k: "ret" }>;
        f.result = this.evalExpr(b.value);
        this.observations[node.id] = { label: "return", value: encodeValue(f.result) };
        this.popFrame();
        return;
      }
      case "end":
        this.popFrame();
        return;
    }
  }

  private popFrame(): void {
    const f = this.frames.pop();
    if (!f) return;
    if (this.frames.length === 0) {
      this.result = f.result ?? null;
      this.status = "done";
      this.ended = Date.now();
      return;
    }
    const parent = this.frames[this.frames.length - 1] as Frame;
    if (f.into) parent.vars[f.into] = f.result ?? null;
    if (f.callSite) this.observations[f.callSite] = { label: f.into ?? f.unit, value: encodeValue(f.result ?? null) };
  }

  private effect(b: Extract<Block, { k: "act" }>, op: string, args: Value[]): void {
    const f = this.frame();
    if (op === "core/set") {
      if (!b.into) throw new Fault("E-SET", "core/set needs a name", "core/set 需要名字");
      const value = args[0] as Value;
      ensureValueBudget(value);
      f.vars[b.into] = value;
      return;
    }
    if (op === "core/print") {
      this.emit(show(args[0] as Value) + "\n");
      return;
    }
    if (op === "core/write") {
      this.emit(String(args[0]));
      return;
    }
    if (op === "core/assert") {
      if (args[0] !== true) throw new Fault("E-ASSERT", String(args[1] ?? "assertion failed"), "断言失败：" + String(args[1] ?? ""));
      return;
    }
    if (op === "sys/note") {
      if (this.notes.length >= NOTE_LIMIT) this.notes.shift();
      this.notes.push({ step: this.steps + 1, text: String(args[0]) });
      return;
    }
    if (op === "sys/patch") {
      try {
        const ops = decodePatchValue(args[0] as Value);
        const res = this.host.applyPatch(ops, "applied by a running graph");
        this.program = res.program;
        this.revision = res.revision;
        this.rebuild();
        this.patches.push({ step: this.steps + 1, revision: res.revision, hash: res.hash, summary: res.summary });
        if (b.into) f.vars[b.into] = BigInt(res.revision);
        const still = this.cfg(f.unit).nodes.find((n) => n.id === f.node);
        if (!still) throw new Fault("E-PATCH", "the running icon was removed by its own patch", "正在运行的图标被自身的补丁移除");
      } catch (e) {
        if (e instanceof Fault) throw e;
        const msg = (e as Error).message ?? String(e);
        throw new Fault("E-PATCH", msg, `图编辑被拒绝：${msg}`);
      }
      return;
    }
    const def = opByName(op);
    if (def?.effect) {
      const value = def.effect(args, this.evalCtx());
      ensureValueBudget(value);
      if (b.into) f.vars[b.into] = value;
      return;
    }
    throw new Fault("E-EFFECT", "unknown effect " + op, "未知副作用 " + op);
  }

  private emit(text: string): void {
    this.outputLen += Buffer.byteLength(text);
    if (this.outputLen > OUT_LIMIT) throw new Fault("E-OUTPUT", "output limit reached", "输出超出上限");
    this.output.push({ step: this.steps + 1, text });
  }

  state(): RunState {
    const top = this.frames[this.frames.length - 1];
    let node: RunState["current"] = null;
    if (top) {
      const n = this.cfg(top.unit).nodes.find((x) => x.id === top.node);
      if (n) node = { unit: top.unit, node: n.id, kind: n.kind };
    }
    return {
      id: this.id,
      programId: this.programId,
      revision: this.revision,
      hash: programHash(this.program),
      unit: this.entryUnit,
      status: this.status,
      steps: this.steps,
      maxSteps: this.maxSteps,
      frames: this.frames.map((f) => ({ unit: f.unit, node: f.node, vars: encodeVars(f.vars), ...(f.into ? { into: f.into } : {}) })),
      depth: this.frames.length,
      current: node,
      output: this.output.slice(-400),
      notes: this.notes.slice(-50),
      result: this.status === "done" ? encodeValue(this.result) : null,
      error: this.error,
      trace: this.trace.slice(-60),
      counts: copyMap(this.counts),
      observations: copyMap(this.observations),
      patches: this.patches,
      budgetPaused: this.status === "paused",
      elapsedMs: this.activeMs,
    };
  }
}

function encodeVars(vars: Record<string, Value>): Record<string, unknown> {
  const out: Record<string, unknown> = newMap<unknown>();
  for (const [k, v] of Object.entries(vars)) out[k] = encodeValue(v);
  return out;
}

function copyMap<T>(src: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = newMap<T>();
  for (const k of Object.keys(src)) out[k] = src[k] as T;
  return out;
}

function casePortName(v: Value): string {
  return "case:" + canonicalJson(v);
}

function registryNames(): string[] {
  return RUNTIME_OP_NAMES;
}

const RUNTIME_OP_NAMES = opNames();

/** Apply a pure operator, turning any host exception into a controlled fault. */
function applyChecked(name: string, args: Value[], ctx: EvalCtx): Value {
  const op = opByName(name);
  if (!op) throw new Fault("E-OP", "unknown operator " + name, "未知算子 " + name);
  try {
    return applyPure(op, args, ctx);
  } catch (e) {
    if (e instanceof Fault) throw e;
    throw new Fault("E-OP", `${name}: ${(e as Error).message}`, `${name}：运算失败`);
  }
}
