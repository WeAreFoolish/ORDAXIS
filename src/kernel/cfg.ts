// The explicit typed control-flow graph.
//
// A program's structured silhouettes are a finite, well-formed syntax for a
// directed graph. `flatten` is the (total, deterministic) function that turns a
// program into V = (nodes, ports) and E = (edges). The machine walks *this*
// graph; the drawing is a layout of *this* graph. There is no second execution
// path and no handwritten edge table that could disagree with the icons.

import { canonicalJson, valueOfLiteral } from "./value.ts";
import { type Block, type Expr, type Program, unitById } from "./ir.ts";

export type CfgKind = "begin" | "end" | "act" | "call" | "question" | "case" | "loopHead" | "loopEnd" | "ret";

export interface CfgNode {
  id: string;
  kind: CfgKind;
  unit: string;
  block: Block | null;
  ports: string[];
  label: string;
}

export interface CfgEdge {
  id: string;
  from: string;
  port: string;
  to: string;
  label?: string;
}

export interface Cfg {
  unit: string;
  begin: string;
  end: string;
  nodes: CfgNode[];
  edges: CfgEdge[];
}

export function flatten(p: Program, unitId: string): Cfg {
  const u = unitById(p, unitId);
  if (!u) throw new Error("no such unit: " + unitId);
  const g: Cfg = { unit: unitId, begin: unitId + ":begin", end: unitId + ":end", nodes: [], edges: [] };
  g.nodes.push({ id: g.begin, kind: "begin", unit: unitId, block: null, ports: ["next"], label: "begin" });
  // A DRAKON end icon is terminal. The shared unit exit exists only for an
  // ill-formed unit that can fall through; the checker rejects such a unit
  // (W5), but the graph remains total so the drawing can still be produced.
  let endPlaced = false;
  const endNode = (): string => {
    if (!endPlaced) {
      g.nodes.push({ id: g.end, kind: "end", unit: unitId, block: null, ports: [], label: "end" });
      endPlaced = true;
    }
    return g.end;
  };

  const node = (id: string, kind: CfgKind, block: Block | null, ports: string[], label: string): void => {
    g.nodes.push({ id, kind, unit: unitId, block, ports, label });
  };
  const edge = (from: string, port: string, to: string, label?: string): void => {
    const e: CfgEdge = { id: `${from}.${port}->${to}`, from, port, to };
    if (label !== undefined) e.label = label;
    g.edges.push(e);
  };

  type Open = { from: string; port: string; label?: string }[];

  const seq = (body: Block[]): { entry: string | null; open: Open } => {
    let entry: string | null = null;
    let open: Open = [];
    for (const b of body) {
      const nid = b.id;
      if (b.k === "act" || b.k === "call") {
        node(nid, b.k, b, ["next"], b.k === "act" ? b.op : b.unit);
        if (entry === null) entry = nid;
        for (const o of open) edge(o.from, o.port, nid, o.label);
        open = [{ from: nid, port: "next" }];
      } else if (b.k === "ret") {
        node(nid, "ret", b, [], "return");
        if (entry === null) entry = nid;
        for (const o of open) edge(o.from, o.port, nid, o.label);
        open = [];
      } else if (b.k === "if") {
        node(nid, "question", b, ["yes", "no"], exprLabel(b.cond));
        if (entry === null) entry = nid;
        for (const o of open) edge(o.from, o.port, nid, o.label);
        const yes = seq(b.then);
        const no = seq(b.else);
        if (yes.entry) edge(nid, "yes", yes.entry, "yes");
        if (no.entry) edge(nid, "no", no.entry, "no");
        open = [...(yes.entry ? yes.open : [{ from: nid, port: "yes", label: "yes" }]), ...(no.entry ? no.open : [{ from: nid, port: "no", label: "no" }])];
      } else if (b.k === "case") {
        const ports = b.arms.map((a) => casePort(a.when));
        node(nid, "case", b, [...ports, "else"], exprLabel(b.on));
        if (entry === null) entry = nid;
        for (const o of open) edge(o.from, o.port, nid, o.label);
        const opens: Open = [];
        for (let i = 0; i < b.arms.length; i++) {
          const arm = b.arms[i] as { when: unknown; body: Block[] };
          const port = ports[i] as string;
          const sub = seq(arm.body);
          const label = literalText(arm.when);
          if (sub.entry) edge(nid, port, sub.entry, label);
          if (sub.entry) opens.push(...sub.open);
          else opens.push({ from: nid, port, label });
        }
        const els = seq(b.else);
        if (els.entry) edge(nid, "else", els.entry, "else");
        if (els.entry) opens.push(...els.open);
        else opens.push({ from: nid, port: "else", label: "else" });
        open = opens;
      } else if (b.k === "loop") {
        node(nid, "loopHead", b, ["body", "exit"], exprLabel(b.while));
        const endId = nid + ".end";
        node(endId, "loopEnd", b, ["back"], "loop end");
        if (entry === null) entry = nid;
        for (const o of open) edge(o.from, o.port, nid, o.label);
        const body = seq(b.body);
        if (body.entry) edge(nid, "body", body.entry, "body");
        else edge(nid, "body", endId, "body");
        for (const o of body.open) edge(o.from, o.port, endId, o.label);
        edge(endId, "back", nid, "back");
        open = [{ from: nid, port: "exit", label: "exit" }];
      }
    }
    return { entry, open };
  };

  const top = seq(u.body);
  if (top.entry) edge(g.begin, "next", top.entry);
  else edge(g.begin, "next", endNode());
  for (const o of top.open) edge(o.from, o.port, endNode(), o.label);
  return g;
}

export function casePort(when: unknown): string {
  return "case:" + canonicalJson(literal(when));
}

function literal(x: unknown): unknown {
  try {
    return valueOfLiteral(x);
  } catch {
    return x;
  }
}

function literalText(x: unknown): string {
  const v = literal(x);
  if (v === null) return "·";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") return JSON.stringify(v);
  return canonicalJson(v);
}

export function exprLabel(e: Expr): string {
  if ("lit" in e) return literalText(e.lit);
  if ("var" in e) return e.var;
  return e.op;
}

export interface CfgAnalysis {
  unit: string;
  nodes: number;
  edges: number;
  backEdges: number;
  unreachable: string[];
  fanOutViolations: string[];
  joinNodes: number;
  maxFanOut: number;
}

export function analyze(g: Cfg): CfgAnalysis {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const out = new Map<string, number>();
  const inc = new Map<string, number>();
  for (const e of g.edges) {
    out.set(e.from, (out.get(e.from) ?? 0) + 1);
    inc.set(e.to, (inc.get(e.to) ?? 0) + 1);
  }
  const fanOutViolations: string[] = [];
  for (const n of g.nodes) {
    const want = n.ports.length;
    const got = out.get(n.id) ?? 0;
    if (got !== want) fanOutViolations.push(`${n.id}: ${got}/${want}`);
  }
  const reach = new Set<string>();
  const stack = [g.begin];
  const succ = new Map<string, string[]>();
  for (const e of g.edges) {
    const arr = succ.get(e.from) ?? [];
    arr.push(e.to);
    succ.set(e.from, arr);
  }
  while (stack.length) {
    const id = stack.pop() as string;
    if (reach.has(id)) continue;
    reach.add(id);
    for (const t of succ.get(id) ?? []) stack.push(t);
  }
  const unreachable = g.nodes.filter((n) => !reach.has(n.id)).map((n) => n.id);
  const back = g.edges.filter((e) => byId.get(e.from)?.kind === "loopEnd" && byId.get(e.to)?.kind === "loopHead").length;
  let joinNodes = 0;
  for (const n of g.nodes) if ((inc.get(n.id) ?? 0) > 1) joinNodes += 1;
  return {
    unit: g.unit,
    nodes: g.nodes.length,
    edges: g.edges.length,
    backEdges: back,
    unreachable,
    fanOutViolations,
    joinNodes,
    maxFanOut: Math.max(0, ...g.nodes.map((n) => n.ports.length)),
  };
}
