// Layout: one deterministic function from the graph to a DRAKON silhouette.
//
// Nothing here is stored in a program, authored by a user, or read back by the
// machine. The same graph therefore cannot have two drawings that disagree, and
// changing the observation depth only changes how much of the same drawing is
// labelled.

import {
  type Block,
  type Expr,
  type Program,
  type Unit,
  type Lang,
  argText,
  exprText,
  programHash,
  text as i18nText,
  unitById,
} from "./ir.ts";
import { parseTy, showTy } from "./types.ts";
import { casePort, flatten, type Cfg } from "./cfg.ts";
import { checkProgram, type CheckResult } from "./validate.ts";
import { opByName } from "./ops.ts";

export interface Port {
  name: string;
  x: number;
  y: number;
  side: "top" | "bottom" | "left" | "right";
}

export interface LayoutNode {
  id: string;
  kind: string;
  shape: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  sub: string;
  depth: number;
  ports: Port[];
  rule: string;
  block: string | null;
}

export interface LayoutEdge {
  id: string;
  from: string;
  port: string;
  to: string;
  points: [number, number][];
  label: string;
  kind: string;
}

export interface LayoutResult {
  unit: string;
  title: { en: string; zh: string };
  lang: Lang;
  depth: number;
  hash: string;
  width: number;
  height: number;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  lanes: number;
  warnings: string[];
  stats: { icons: number; edges: number; branches: number; loops: number; calls: number; nodes: number; backEdges: number; joins: number };
}

const COL_W = 300;
const LANE = 360;
const VGAP = 26;
const PAD = 44;
const Q_H = 88;
const CASE_H = 100;
const BAR_H = 36;

const LAYOUT_CACHE = new Map<string, string>();

export function layout(p: Program, unitId: string, lang: Lang, depth: number): LayoutResult {
  const key = `${programHash(p)}|${unitId}|${lang}|${depth}`;
  const hit = LAYOUT_CACHE.get(key);
  // Cache a serialized snapshot, not a live object: every caller receives an
  // independent drawing that cannot poison the cache for later callers.
  if (hit !== undefined) return JSON.parse(hit) as LayoutResult;
  const u = unitById(p, unitId);
  if (!u) throw new Error("no such unit: " + unitId);
  const check: CheckResult = checkProgram(p);
  const b = new Builder(p, u, lang, depth, check);
  b.run();
  const result = b.result();
  if (LAYOUT_CACHE.size > 64) LAYOUT_CACHE.clear();
  LAYOUT_CACHE.set(key, JSON.stringify(result));
  return result;
}

class Builder {
  private p: Program;
  private u: Unit;
  private lang: Lang;
  private depth: number;
  private check: CheckResult;
  private nodes: LayoutNode[] = [];
  private map = new Map<string, LayoutNode>();
  private cfg: Cfg;
  private occ = new Map<number, number>();
  private backX = new Map<string, number>();
  private warnings: string[] = [];
  private stat = { branches: 0, loops: 0, calls: 0 };
  private boxCells = new Map<string, LayoutNode[]>();
  private segCells = new Map<string, { e: LayoutEdge; a: [number, number]; b: [number, number] }[]>();
  private cellSize = 300;

  constructor(p: Program, u: Unit, lang: Lang, depth: number, check: CheckResult) {
    this.p = p;
    this.u = u;
    this.lang = lang;
    this.depth = depth;
    this.check = check;
    this.cfg = flatten(p, u.id);
  }

  private tr(en: string, zh: string): string {
    return this.lang === "zh" ? zh : en;
  }

  run(): void {
    const title = this.u.params.length
      ? `${this.u.id}(${this.u.params.map((x) => x.name + ": " + safeTy(x.ty)).join(", ")})`
      : `${this.u.id}()`;
    const begin: LayoutNode = {
      id: this.cfg.begin,
      kind: "begin",
      shape: "begin",
      x: PAD,
      y: PAD,
      w: COL_W,
      h: 62,
      title,
      sub: "→ " + safeTy(this.u.result),
      depth: 0,
      ports: [{ name: "next", x: PAD + COL_W / 2, y: PAD + 62, side: "bottom" }],
      rule: "W1",
      block: null,
    };
    this.push(begin);
    const start = PAD + 62 + 40;
    const body = this.seq(this.u.body, 0, start);
    // Only an ill-formed unit that falls through needs the shared exit icon.
    if (this.cfg.edges.some((e) => e.to === this.cfg.end)) {
      const endY = body.out + 40;
      this.push({
        id: this.cfg.end,
        kind: "end",
        shape: "end",
        x: PAD,
        y: endY,
        w: COL_W,
        h: 52,
        title: this.tr("unreachable exit", "未覆盖的出口"),
        sub: "",
        depth: 0,
        ports: [],
        rule: "W5",
        block: null,
      });
    }
  }

  private push(n: LayoutNode): LayoutNode {
    this.nodes.push(n);
    this.map.set(n.id, n);
    this.occ.set(n.depth, Math.max(this.occ.get(n.depth) ?? 0, n.y + n.h));
    return n;
  }

  /** A column may already hold an earlier arm; stack the next one below it. */
  private laneTop(lane: number, y: number): number {
    const used = this.occ.get(lane);
    return used === undefined ? y : Math.max(y, used + 26);
  }

  private iconInfo(id: string): { rule: string; ty: string; signature: string } {
    const info = this.check.icons[id];
    return { rule: info?.rule ?? "", ty: info?.ty ?? "", signature: info?.signature ?? "" };
  }

  private titleOf(b: Block): string {
    switch (b.k) {
      case "act": {
        if (b.note) return i18nText(b.note, this.lang);
        if (b.op === "" || b.op === "?" || b.blank) {
          const inner = argText(b.args);
          return (b.into ? b.into + " ← " : "") + this.tr("?", "？") + (inner ? "(" + inner + ")" : "");
        }
        if (b.op === "core/set" && b.into) return `${b.into} ← ${exprText(b.args.value ?? { lit: null })}`;
        if (b.op === "core/print") return this.tr("print ", "输出 ") + exprText(b.args.value ?? { lit: null });
        if (b.op === "core/write") return this.tr("write ", "写出 ") + exprText(b.args.text ?? { lit: null });
        if (b.op === "core/assert") return this.tr("assert ", "断言 ") + exprText(b.args.ok ?? { lit: null });
        if (b.op === "sys/patch") return this.tr("patch the live graph", "修补实时图");
        if (b.op === "sys/note") return this.tr("note ", "注释 ") + exprText(b.args.text ?? { lit: null });
        const op = opByName(b.op);
        return op ? op.name : b.op;
      }
      case "call": {
        if (b.note) return i18nText(b.note, this.lang);
        const callee = unitById(this.p, b.unit);
        return this.tr("call", "调用") + " " + (callee ? i18nText(callee.title, this.lang) : b.unit);
      }
      case "if":
        return this.depth >= 2 ? exprText(b.cond) : this.tr("question", "判断");
      case "loop":
        return this.depth >= 2 ? this.tr("while ", "当 ") + exprText(b.while) : this.tr("loop", "循环");
      case "case":
        return this.depth >= 2 ? this.tr("case ", "分情况 ") + exprText(b.on) : this.tr("case", "分情况");
      case "ret":
        return this.depth >= 2 && !("lit" in b.value && b.value.lit === null) ? this.tr("return ", "返回 ") + exprText(b.value) : this.tr("return", "返回");
    }
  }

  private subOf(b: Block): string {
    if (this.depth < 2) return "";
    switch (b.k) {
      case "act": {
        if (b.blank) return this.tr("fill the operator", "填写算子");
        if (b.op === "core/set" || b.op === "core/print" || b.op === "core/write" || b.op === "core/assert" || b.op === "sys/note" || b.op === "sys/patch") {
          // The title already carries the meaningful expression.
          return "";
        }
        const parts = argText(b.args);
        const into = b.into ? (parts ? " → " + b.into : "→ " + b.into) : "";
        return parts + into;
      }
      case "call": {
        const args = Object.keys(b.args).map((k) => k + " " + exprText(b.args[k] as Expr)).join(" · ");
        return args + (b.into ? "  → " + b.into : "");
      }
      case "case": {
        return b.arms.map((a) => literalLabel(a.when)).join(" · ") + (b.else.length ? " · else" : "");
      }
      case "loop":
        return "";
      case "if":
        return "";
      case "ret":
        return "";
    }
  }

  private makeBlockNode(b: Block, lane: number, y: number, shape: string, h: number): LayoutNode {
    const x = PAD + lane * LANE;
    const info = this.iconInfo(b.id);
    const n: LayoutNode = {
      id: b.id,
      kind: b.k === "if" ? "question" : b.k === "case" ? "case" : b.k === "loop" ? "loopHead" : b.k,
      shape,
      x,
      y,
      w: COL_W,
      h,
      title: this.titleOf(b),
      sub: this.subOf(b),
      depth: lane,
      ports: [],
      rule: info.rule,
      block: b.id,
    };
    return n;
  }

  /** Lay out a sequence; returns the y where its flow leaves (content bottom). */
  private seq(body: Block[], lane: number, y0: number): { out: number } {
    let y = y0;
    let last = y0;
    for (const b of body) {
      if (b.k === "act" || b.k === "call" || b.k === "ret") {
        const h = b.k === "ret" ? 56 : 66;
        const n = this.makeBlockNode(b, lane, y, b.k === "call" ? "call" : b.k === "ret" ? "end" : "action", h);
        n.ports = b.k === "ret" ? [] : [{ name: "next", x: n.x + n.w / 2, y: n.y + h, side: "bottom" }];
        this.push(n);
        if (b.k === "call") this.stat.calls += 1;
        last = y + h;
        y = last + VGAP;
      } else if (b.k === "if") {
        this.stat.branches += 1;
        const n = this.makeBlockNode(b, lane, y, "question", Q_H);
        n.ports = [
          { name: "yes", x: n.x + n.w, y: n.y + Q_H * 0.42, side: "right" },
          { name: "no", x: n.x + n.w / 2, y: n.y + Q_H, side: "bottom" },
        ];
        this.push(n);
        const thenTop = this.laneTop(lane + 1, y);
        const thenOut = this.seq(b.then, lane + 1, thenTop).out;
        const elseTop = y + Q_H + VGAP;
        const elseOut = this.seq(b.else, lane, elseTop).out;
        const merge = Math.max(thenOut + 26, elseOut, y + Q_H) + 16;
        last = merge;
        y = merge + VGAP;
      } else if (b.k === "loop") {
        this.stat.loops += 1;
        const n = this.makeBlockNode(b, lane, y, "loop", BAR_H);
        n.ports = [
          { name: "body", x: n.x + n.w, y: n.y + BAR_H * 0.66, side: "right" },
          { name: "back", x: n.x + n.w, y: n.y + BAR_H * 0.24, side: "right" },
          { name: "exit", x: n.x + n.w / 2, y: n.y + BAR_H, side: "bottom" },
        ];
        this.push(n);
        const bodyTop = this.laneTop(lane + 1, y + BAR_H + 46);
        const bodyStart = this.nodes.length;
        const bodyOut = this.seq(b.body, lane + 1, bodyTop).out;
        let maxRight = PAD + (lane + 1) * LANE + COL_W;
        for (let i = bodyStart; i < this.nodes.length; i++) maxRight = Math.max(maxRight, (this.nodes[i] as LayoutNode).x + (this.nodes[i] as LayoutNode).w);
        const endY = bodyOut + 26;
        const endNode: LayoutNode = {
          id: b.id + ".end",
          kind: "loopEnd",
          shape: "loop",
          x: PAD + (lane + 1) * LANE,
          y: endY,
          w: COL_W,
          h: BAR_H,
          title: this.tr("loop end", "循环结束"),
          sub: "",
          depth: lane + 1,
          ports: [{ name: "back", x: PAD + (lane + 1) * LANE + COL_W, y: endY + BAR_H / 2, side: "right" }],
          rule: "W5",
          block: b.id,
        };
        this.push(endNode);
        this.backX.set(endNode.id, maxRight + 34 + Math.max(0, 4 - lane) * 14);
        last = endY + BAR_H;
        y = last + VGAP;
      } else if (b.k === "case") {
        this.stat.branches += 1;
        const n = this.makeBlockNode(b, lane, y, "select", CASE_H);
        const ports: Port[] = [];
        const count = b.arms.length;
        for (let i = 0; i < count; i++) {
          ports.push({ name: casePort(b.arms[i]?.when), x: n.x + n.w, y: n.y + 22 + ((CASE_H - 44) * (i + 0.5)) / Math.max(1, count), side: "right" });
        }
        ports.push({ name: "else", x: n.x + n.w / 2, y: n.y + CASE_H, side: "bottom" });
        n.ports = ports;
        this.push(n);
        let armY = y;
        let armMax = y + CASE_H;
        for (const arm of b.arms) {
          armY = this.laneTop(lane + 1, armY);
          const sub = this.seq(arm.body, lane + 1, armY);
          armMax = Math.max(armMax, sub.out);
          armY = sub.out + 40;
        }
        const elseTop = y + CASE_H + VGAP;
        const elseOut = this.seq(b.else, lane, elseTop).out;
        const merge = Math.max(armMax + 30, elseOut, y + CASE_H) + 16;
        last = merge;
        y = merge + VGAP;
      }
    }
    return { out: last };
  }

  result(): LayoutResult {
    const edges: LayoutEdge[] = [];
    const routed: LayoutEdge[] = [];
    const geom = this.geometry();
    this.buildBoxIndex();
    // Route ordinary flows first and reserve loop-return corridors last, so a
    // loop return must go around the already-routed exit path instead of
    // cutting across it.
    const ordered = [
      ...this.cfg.edges.filter((e) => e.port !== "back"),
      ...this.cfg.edges.filter((e) => e.port === "back"),
    ];
    for (const e of ordered) {
      const from = this.map.get(e.from);
      const to = this.map.get(e.to);
      if (!from || !to) continue;
      // Fast path: the direct route is almost always clean. Only expand the
      // corridor/candidate search when the direct route is blocked.
      const base = this.route(from, e.port, to);
      let chosen = base;
      let cleanFound = this.clean(base, from.id, to.id, routed);
      if (!cleanFound) {
        const candidates = this.routeVariants(from, e.port, to, geom, routed);
        for (const pts of candidates) {
          if (this.clean(pts, from.id, to.id, routed)) {
            chosen = pts;
            cleanFound = true;
            break;
          }
        }
      }
      if (!cleanFound) {
        const gridPath = this.gridRoute(from, e.port, to, geometryBounds(this.nodes, routed), routed);
        if (gridPath && this.clean(gridPath, from.id, to.id, routed)) {
          chosen = gridPath;
          cleanFound = true;
        }
      }
      if (!cleanFound) this.warnings.push(`no clean route for ${e.id}`);
      const kind = this.edgeKind(e.port, from);
      const edge: LayoutEdge = {
        id: e.id,
        from: e.from,
        port: e.port,
        to: e.to,
        points: chosen,
        label: this.edgeLabel(e.port, from, to),
        kind,
      };
      edges.push(edge);
      routed.push(edge);
      this.indexEdge(edge);
    }
    const incoming = new Map<string, number>();
    let backCount = 0;
    for (const e of this.cfg.edges) {
      incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
      if (e.port === "back") backCount += 1;
    }
    let joinCount = 0;
    for (const n of this.nodes) if ((incoming.get(n.id) ?? 0) > 1) joinCount += 1;
    let maxX = 0;
    let maxY = 0;
    for (const n of this.nodes) {
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }
    for (const e of edges) {
      for (const p of e.points) {
        maxX = Math.max(maxX, p[0]);
        maxY = Math.max(maxY, p[1]);
      }
    }
    const visible = this.nodes.map((n) => ({
      ...n,
      sub: this.depth >= 2 ? n.sub : "",
    }));
    return {
      unit: this.u.id,
      title: this.u.title,
      lang: this.lang,
      depth: this.depth,
      hash: this.check.hash,
      width: maxX + PAD,
      height: maxY + PAD,
      nodes: visible,
      edges: this.depth >= 2 ? edges : edges.map((e) => ({ ...e, label: "" })),
      lanes: this.laneCount(),
      warnings: this.warnings.slice(),
      stats: {
        icons: this.nodes.length,
        edges: this.cfg.edges.length,
        ...this.stat,
        nodes: this.cfg.nodes.length,
        backEdges: backCount,
        joins: joinCount,
      },
    };
  }

  private laneCount(): number {
    let max = 0;
    for (const n of this.nodes) if (n.depth > max) max = n.depth;
    return max + 1;
  }

  private cellsOf(minx: number, maxx: number, miny: number, maxy: number, fn: (key: string) => void): void {
    const cs = this.cellSize;
    const x0 = Math.floor(minx / cs);
    const x1 = Math.floor(maxx / cs);
    const y0 = Math.floor(miny / cs);
    const y1 = Math.floor(maxy / cs);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) fn(cx + "," + cy);
  }

  private buildBoxIndex(): void {
    this.boxCells.clear();
    this.segCells.clear();
    for (const n of this.nodes) {
      this.cellsOf(n.x + 4, n.x + n.w - 4, n.y + 4, n.y + n.h - 4, (key) => {
        const arr = this.boxCells.get(key) ?? [];
        arr.push(n);
        this.boxCells.set(key, arr);
      });
    }
  }

  private indexEdge(edge: LayoutEdge): void {
    for (let i = 0; i < edge.points.length - 1; i++) {
      const a = edge.points[i] as [number, number];
      const b = edge.points[i + 1] as [number, number];
      const seg = { e: edge, a, b };
      this.cellsOf(Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1]), (key) => {
        const arr = this.segCells.get(key) ?? [];
        arr.push(seg);
        this.segCells.set(key, arr);
      });
    }
  }

  private queryBoxes(p: [number, number], q: [number, number]): LayoutNode[] {
    const out: LayoutNode[] = [];
    const seen = new Set<string>();
    this.cellsOf(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), (key) => {
      for (const n of this.boxCells.get(key) ?? []) {
        if (seen.has(n.id)) continue;
        seen.add(n.id);
        out.push(n);
      }
    });
    return out;
  }

  private querySegs(p: [number, number], q: [number, number]): { e: LayoutEdge; a: [number, number]; b: [number, number] }[] {
    const out: { e: LayoutEdge; a: [number, number]; b: [number, number] }[] = [];
    const seen = new Set<object>();
    this.cellsOf(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), (key) => {
      for (const seg of this.segCells.get(key) ?? []) {
        if (seen.has(seg)) continue;
        seen.add(seg);
        out.push(seg);
      }
    });
    return out;
  }

  private geometry(): { minX: number; maxRight: number; minY: number; maxBottom: number } {
    let minX = Number.POSITIVE_INFINITY;
    let maxRight = 0;
    let minY = Number.POSITIVE_INFINITY;
    let maxBottom = 0;
    for (const n of this.nodes) {
      minX = Math.min(minX, n.x);
      maxRight = Math.max(maxRight, n.x + n.w);
      minY = Math.min(minY, n.y);
      maxBottom = Math.max(maxBottom, n.y + n.h);
    }
    if (!Number.isFinite(minX)) minX = PAD;
    if (!Number.isFinite(minY)) minY = PAD;
    return { minX, maxRight, minY, maxBottom };
  }

  /** Try the direct route first, then dedicated corridors, then outer channels. */
  private routeVariants(from: LayoutNode, port: string, to: LayoutNode, geom: { minX: number; maxRight: number; minY: number; maxBottom: number }, routed: LayoutEdge[]): [number, number][][] {
    const out: [number, number][][] = [];
    const add = (pts: [number, number][]): void => {
      const p = dedupe(pts);
      if (p.length >= 2) out.push(p);
    };
    add(this.route(from, port, to));
    const a = from.ports.find((p) => p.name === port) ?? { x: from.x + from.w / 2, y: from.y + from.h, side: "bottom" as const };
    const tx = to.x + to.w / 2;
    const ty = to.y;
    let minY = geom.minY;
    let maxBottom = geom.maxBottom;
    let minX = geom.minX;
    let maxRight = geom.maxRight;
    for (const other of routed) {
      for (const pt of other.points) {
        minY = Math.min(minY, pt[1]);
        maxBottom = Math.max(maxBottom, pt[1]);
        minX = Math.min(minX, pt[0]);
        maxRight = Math.max(maxRight, pt[0]);
      }
    }
    const topChannels = [0, 1, 2, 3].map((k) => minY - 16 - k * 10);
    const bottomChannels = [0, 1, 2, 3].map((k) => maxBottom + 20 + k * 10);
    const leftCorridors = [0, 1, 2, 3, 4, 5].map((k) => minX - 16 - k * 12);
    const rightCorridors = [0, 1, 2, 3, 4, 5].map((k) => maxRight + 16 + k * 12);
    const ringTop = [minY - 22, minY - 36, minY - 50];
    const ringBottom = [maxBottom + 26, maxBottom + 40, maxBottom + 54];

    if (port === "back" && from.kind === "loopEnd") {
      const head = this.map.get(from.block ?? "");
      if (head) {
        const target = head.ports.find((p) => p.name === "back");
        const hy = target ? target.y : head.y + 10;
        const startLeft = from.x;
        const startRight = from.x + from.w;
        const headLeft = head.x;
        const headRight = head.x + head.w;
        for (const xr of rightCorridors) add([[a.x, a.y], [xr, a.y], [xr, hy], [headRight, hy]]);
        for (const xl of leftCorridors) add([[startLeft, a.y], [xl, a.y], [xl, hy], [headLeft, hy]]);
        // Channel routes: leave the loopEnd along a column boundary, travel
        // above or below all icons, then descend the target's column boundary.
        for (const sx of [startLeft, startRight]) {
          for (const hx of [headLeft, headRight]) {
            for (const ych of [...topChannels, ...bottomChannels]) {
              add([[sx, a.y], [sx, ych], [hx, ych], [hx, hy]]);
            }
          }
        }
        for (const xr of rightCorridors) {
          for (const hx of [headLeft, headRight]) {
            for (const ych of [...topChannels, ...bottomChannels]) {
              add([[a.x, a.y], [xr, a.y], [xr, ych], [hx, ych], [hx, hy]]);
            }
          }
        }
        for (const xl of leftCorridors) {
          for (const hx of [headLeft, headRight]) {
            for (const ych of [...topChannels, ...bottomChannels]) {
              add([[startLeft, a.y], [xl, a.y], [xl, ych], [hx, ych], [hx, hy]]);
            }
          }
        }
        // Outside-all ring routes approaching the loop head along its own
        // top edge: they cannot be blocked by interior flow trunks.
        for (const sx of [startLeft, startRight, startLeft - 8, startRight + 8]) {
          for (const hx of [headLeft, headRight, headLeft - 8, headRight + 8]) {
            for (const ych of [...ringTop, ...ringBottom]) {
              add([[sx, a.y], [sx, ych], [hx, ych], [hx, head.y], [head.x + head.w / 2, head.y]]);
              add([[sx, a.y], [sx, ych], [hx, ych], [hx, hy]]);
            }
          }
        }
        return sortRoutes(out);
      }
    }

    // Generic outer-corridor routes: leave the icon's row, travel in a
    // corridor outside every icon, then approach the target along its own row
    // or through a top/bottom channel.
    for (const xOut of [...leftCorridors, ...rightCorridors]) {
      const pre: [number, number][] = a.side === "bottom"
        ? [[a.x, a.y], [a.x, a.y + 12], [xOut, a.y + 12]]
        : [[a.x, a.y], [xOut, a.y]];
      add([...pre, [xOut, ty], [tx, ty]]);
      add([...pre, [xOut, ty - 12], [tx, ty - 12], [tx, ty]]);
      for (const ych of [...topChannels, ...bottomChannels]) {
        for (const targetX of [to.x, to.x + to.w]) {
          add([...pre, [xOut, ych], [targetX, ych], [targetX, ty - 12], [tx, ty - 12], [tx, ty]]);
        }
      }
    }

    // Generic column-boundary channel routes for ordinary edges.
    const startXs: number[] = [];
    if (a.side === "right") startXs.push(from.x + from.w);
    else if (a.side === "left") startXs.push(from.x);
    else {
      startXs.push(from.x, from.x + from.w);
    }
    for (const sx of startXs) {
      const pre: [number, number][] = a.side === "bottom"
        ? [[a.x, a.y], [a.x, a.y + 12], [sx, a.y + 12]]
        : [[a.x, a.y], [sx, a.y]];
      for (const ych of [...topChannels, ...bottomChannels]) {
        for (const targetX of [to.x, to.x + to.w]) {
          add([...pre, [sx, ych], [targetX, ych], [targetX, ty - 12], [tx, ty - 12], [tx, ty]]);
        }
      }
    }

    if (port === "exit" && tx < a.x - 1) {
      for (let k = 0; k <= 3; k++) {
        const x = from.x - 16 - k * 10;
        add([[a.x, a.y], [a.x, a.y + 12], [x, a.y + 12], [x, ty - 24], [tx, ty - 24], [tx, ty]]);
      }
    }
    if (a.side === "bottom") {
      const y0 = a.y + 12;
      if (tx < a.x - 1 && from.depth > 0) {
        for (let k = 1; k <= 3; k++) {
          const x = geom.maxRight + 26 + k * 14;
          add([[a.x, a.y], [a.x, y0], [x, y0], [x, ty - 24], [tx, ty - 24], [tx, ty]]);
        }
        for (let k = 1; k <= 3; k++) {
          const x = from.x - 16 - k * 10;
          add([[a.x, a.y], [a.x, y0], [x, y0], [x, ty - 24], [tx, ty - 24], [tx, ty]]);
        }
        for (let k = 0; k <= 5; k++) {
          const x = from.x + from.w + 16 + k * 8;
          add([[a.x, a.y], [a.x, y0], [x, y0], [x, ty - 24], [tx, ty - 24], [tx, ty]]);
        }
      } else if (tx > a.x + 1) {
        for (const mid of [ty - 12, ty - 20, ty - 28]) {
          add([[a.x, a.y], [a.x, mid], [tx, mid], [tx, ty]]);
        }
      }
    }
    if (a.side === "right") {
      for (let k = 0; k <= 4; k++) {
        const outX = a.x + 18 + k * 8;
        for (const mid of [ty - 12, ty - 20, ty - 28]) {
          add([[a.x, a.y], [outX, a.y], [outX, mid], [tx, mid], [tx, ty]]);
        }
      }
    }
    for (const sx of [...startXs, from.x - 8, from.x + from.w + 8]) {
      const pre: [number, number][] = a.side === "bottom"
        ? [[a.x, a.y], [a.x, a.y + 12], [sx, a.y + 12]]
        : [[a.x, a.y], [sx, a.y]];
      for (const hx of [to.x, to.x + to.w, to.x - 8, to.x + to.w + 8]) {
        for (const ych of [...ringTop, ...ringBottom]) {
          add([...pre, [sx, ych], [hx, ych], [hx, ty], [tx, ty]]);
          add([...pre, [sx, ych], [hx, ych], [hx, ty - 12], [tx, ty - 12], [tx, ty]]);
        }
      }
    }
    if (a.side === "bottom") {
      add([[a.x, a.y], [a.x, ty - 12], [tx, ty - 12], [tx, ty]]);
      add([[a.x, a.y], [a.x, ty], [tx, ty]]);
    }
    // Merge onto the tail of an already routed flow to the same target: a
    // merge may share its trunk, while a crossing away from the merge is not
    // allowed by `clean`.
    for (const other of routed) {
      if (other.to !== to.id) continue;
      for (let k = 0; k < other.points.length - 1; k++) {
        const m = other.points[k] as [number, number];
        const tail = other.points.slice(k + 1);
        if (a.side === "bottom") {
          if (m[1] >= a.y) {
            add([[a.x, a.y], [a.x, m[1]], [m[0], m[1]], ...tail]);
            add([[a.x, a.y], [a.x, a.y + 12], [m[0], a.y + 12], [m[0], m[1]], ...tail]);
          }
        } else {
          add([[a.x, a.y], [m[0], a.y], [m[0], m[1]], ...tail]);
          add([[a.x, a.y], [a.x, m[1]], [m[0], m[1]], ...tail]);
        }
      }
    }
    return sortRoutes(out);
  }

  /** Orthogonal A* search over a sparse grid, used when heuristic routes are
   *  blocked. It treats icons and proper crossings as obstacles and allows
   *  shared merge points (touching endpoints) so branches can join a trunk. */
  private gridRoute(
    from: LayoutNode,
    port: string,
    to: LayoutNode,
    bounds: { minX: number; maxRight: number; minY: number; maxBottom: number },
    routed: LayoutEdge[],
  ): [number, number][] | null {
    const portPoint = from.ports.find((p) => p.name === port) ?? { x: from.x + from.w / 2, y: from.y + from.h, side: "bottom" as const };
    const starts: [number, number][] = [[portPoint.x, portPoint.y]];
    const targets: [number, number][] = [[to.x + to.w / 2, to.y]];
    if (port === "back" && from.kind === "loopEnd") {
      const head = this.map.get(from.block ?? "");
      if (head) {
        const p = head.ports.find((x) => x.name === "back");
        const hy = p ? p.y : head.y + 10;
        starts.push([from.x, portPoint.y], [from.x + from.w, portPoint.y]);
        targets.length = 0;
        targets.push([head.x + head.w, hy], [head.x, hy], [head.x + head.w / 2, head.y]);
      }
    } else if (portPoint.side === "bottom") {
      starts.push([from.x, portPoint.y], [from.x + from.w, portPoint.y]);
    }
    const xsSet = new Set<number>();
    const ysSet = new Set<number>();
    for (const n of this.nodes) {
      xsSet.add(n.x - 8); xsSet.add(n.x); xsSet.add(n.x + n.w); xsSet.add(n.x + n.w + 8); xsSet.add(n.x + n.w / 2);
      ysSet.add(n.y - 8); ysSet.add(n.y); ysSet.add(n.y + n.h); ysSet.add(n.y + n.h + 8); ysSet.add(n.y + n.h / 2);
    }
    for (let k = 0; k < 4; k++) {
      xsSet.add(bounds.minX - 14 - k * 12);
      xsSet.add(bounds.maxRight + 14 + k * 12);
      ysSet.add(bounds.minY - 18 - k * 10);
      ysSet.add(bounds.maxBottom + 18 + k * 10);
    }
    for (const e of routed) for (const pt of e.points) { xsSet.add(pt[0]); ysSet.add(pt[1]); }
    for (const pt of [...starts, ...targets]) { xsSet.add(pt[0]); ysSet.add(pt[1]); }
    const xs = [...xsSet].sort((a, b) => a - b);
    const ys = [...ysSet].sort((a, b) => a - b);
    const xi = new Map<number, number>();
    const yi = new Map<number, number>();
    xs.forEach((v, i) => xi.set(v, i));
    ys.forEach((v, i) => yi.set(v, i));
    const W = xs.length;
    const H = ys.length;
    const cellBlocked = (x: number, y: number, skipBox: string | null): boolean => {
      for (const n of this.nodes) {
        if (n.id === from.id || n.id === to.id || n.id === skipBox) continue;
        if (x > n.x + 4 && x < n.x + n.w - 4 && y > n.y + 4 && y < n.y + n.h - 4) return true;
      }
      return false;
    };
    const segOk = (p: [number, number], q: [number, number]): boolean => {
      const minx = Math.min(p[0], q[0]) - 0.01;
      const maxx = Math.max(p[0], q[0]) + 0.01;
      const miny = Math.min(p[1], q[1]) - 0.01;
      const maxy = Math.max(p[1], q[1]) + 0.01;
      for (const n of this.nodes) {
        if (n.id === from.id || n.id === to.id) continue;
        const bx1 = n.x + 4;
        const bx2 = n.x + n.w - 4;
        const by1 = n.y + 4;
        const by2 = n.y + n.h - 4;
        if (p[1] === q[1]) {
          if (p[1] > by1 && p[1] < by2 && maxx > bx1 && minx < bx2) return false;
        } else if (p[0] === q[0]) {
          if (p[0] > bx1 && p[0] < bx2 && maxy > by1 && miny < by2) return false;
        }
      }
      for (const other of routed) {
        for (let j = 0; j < other.points.length - 1; j++) {
          const c = other.points[j] as [number, number];
          const d = other.points[j + 1] as [number, number];
          if (properCross(p, q, c, d)) return false;
        }
      }
      return true;
    };
    const neighbors = (idx: number): number[] => {
      const x = idx % W;
      const y = Math.floor(idx / W);
      const out: number[] = [];
      if (x > 0) out.push(idx - 1);
      if (x < W - 1) out.push(idx + 1);
      if (y > 0) out.push(idx - W);
      if (y < H - 1) out.push(idx + W);
      return out;
    };
    for (const start of starts) {
      const sx = xi.get(start[0]);
      const sy = yi.get(start[1]);
      if (sx === undefined || sy === undefined) continue;
      const startIdx = sy * W + sx;
      for (const target of targets) {
        const tx = xi.get(target[0]);
        const ty = yi.get(target[1]);
        if (tx === undefined || ty === undefined) continue;
        const goalIdx = ty * W + tx;
        const gScore = new Map<number, number>();
        const came = new Map<number, number>();
        const open: { idx: number; f: number; g: number }[] = [{ idx: startIdx, f: 0, g: 0 }];
        gScore.set(startIdx, 0);
        let found: number | null = null;
        let guard = 0;
        while (open.length && guard < 200000) {
          guard += 1;
          let bestI = 0;
          for (let i = 1; i < open.length; i++) if ((open[i] as { f: number }).f < (open[bestI] as { f: number }).f) bestI = i;
          const cur = open.splice(bestI, 1)[0] as { idx: number; f: number; g: number };
          if (cur.idx === goalIdx) { found = cur.idx; break; }
          const cx = cur.idx % W;
          const cy = Math.floor(cur.idx / W);
          const cp: [number, number] = [xs[cx] as number, ys[cy] as number];
          for (const nb of neighbors(cur.idx)) {
            const nx = nb % W;
            const ny = Math.floor(nb / W);
            const np: [number, number] = [xs[nx] as number, ys[ny] as number];
            if (nb !== goalIdx && cellBlocked(np[0], np[1], null)) continue;
            if (!segOk(cp, np)) continue;
            const step = Math.abs(cp[0] - np[0]) + Math.abs(cp[1] - np[1]);
            const ng = cur.g + step;
            const prev = gScore.get(nb);
            if (prev !== undefined && prev <= ng) continue;
            gScore.set(nb, ng);
            came.set(nb, cur.idx);
            const h = Math.abs(np[0] - target[0]) + Math.abs(np[1] - target[1]);
            open.push({ idx: nb, f: ng + h, g: ng });
          }
        }
        if (found === null) continue;
        const rev: [number, number][] = [];
        let cur: number | undefined = found;
        while (cur !== undefined) {
          const x = cur % W;
          const y = Math.floor(cur / W);
          rev.push([xs[x] as number, ys[y] as number]);
          cur = came.get(cur);
        }
        rev.reverse();
        return dedupe(rev);
      }
    }
    return null;
  }

  /** A route is clean if it misses icon boxes and unrelated routed flows. */
  private clean(points: [number, number][], fromId: string, toId: string, routed: LayoutEdge[]): boolean {
    const inside = (x: number, y: number, n: LayoutNode): boolean =>
      x > n.x + 4 && x < n.x + n.w - 4 && y > n.y + 4 && y < n.y + n.h - 4;
    for (let i = 0; i < points.length - 1; i++) {
      const p = points[i] as [number, number];
      const q = points[i + 1] as [number, number];
      const boxes = this.boxCells.size ? this.queryBoxes(p, q) : this.nodes;
      if (boxes.length) {
        const steps = Math.max(2, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 7));
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const x = p[0] + (q[0] - p[0]) * t;
          const y = p[1] + (q[1] - p[1]) * t;
          for (const n of boxes) {
            if (n.id === fromId || n.id === toId) continue;
            if (inside(x, y, n)) return false;
          }
        }
      }
    }
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i] as [number, number];
      const b = points[i + 1] as [number, number];
      if (this.segCells.size) {
        for (const seg of this.querySegs(a, b)) {
          if (properCross(a, b, seg.a, seg.b)) return false;
        }
      } else {
        for (const other of routed) {
          for (let j = 0; j < other.points.length - 1; j++) {
            const c = other.points[j] as [number, number];
            const d = other.points[j + 1] as [number, number];
            if (properCross(a, b, c, d)) return false;
          }
        }
      }
    }
    return true;
  }

  private edgeKind(port: string, from: LayoutNode): string {
    if (port === "yes") return "yes";
    if (port === "no") return "no";
    if (port === "body") return "loop-body";
    if (port === "back") return "loop-back";
    if (port === "exit") return "exit";
    if (port.startsWith("case:")) return "case";
    if (port === "else") return "else";
    if (from.kind === "ret") return "ret";
    return "seq";
  }

  private edgeLabel(port: string, from: LayoutNode, to: LayoutNode): string {
    if (this.depth < 2) return "";
    if (from.kind === "question") return port === "yes" ? this.tr("yes", "是") : this.tr("no", "否");
    if (from.kind === "case") {
      if (port === "else") return this.tr("else", "其他");
      return port.slice(5).replace(/^"|"$/g, "");
    }
    if (port === "exit") return this.tr("exit", "退出");
    if (port === "body") return this.tr("body", "循环体");
    if (port === "back") return this.tr("back", "返回");
    if (to.kind === "end" && from.kind === "ret") return "";
    return "";
  }

  private route(from: LayoutNode, port: string, to: LayoutNode): [number, number][] {
    const a = from.ports.find((p) => p.name === port) ?? { x: from.x + from.w / 2, y: from.y + from.h, side: "bottom" as const };
    // Loop return: go around the body on the outside, then into the loop head.
    if (port === "back" && from.kind === "loopEnd") {
      const head = this.map.get(from.block ?? "");
      if (head) {
        const xr = this.backX.get(from.id) ?? from.x + from.w + 48;
        const target = head.ports.find((p) => p.name === "back");
        const ty = target ? target.y : head.y + 10;
        return dedupe([
          [a.x, a.y],
          [xr, a.y],
          [xr, ty],
          [target ? target.x : head.x + head.w, ty],
        ]);
      }
    }
    const tx = to.x + to.w / 2;
    const ty = to.y;
    if (Math.abs(tx - a.x) < 1.5) {
      if (Math.abs(a.y - ty) < 1.5) return [[a.x, a.y]];
      return dedupe([[a.x, a.y], [tx, ty]]);
    }
    if (a.side === "bottom") {
      // A loop's exit leaves on the left side of its column, into the gap
      // between columns, so it never shares a corridor with a branch tail.
      if (port === "exit" && tx < a.x - 1) {
        const xl = from.x - 16;
        return dedupe([[a.x, a.y], [a.x, a.y + 12], [xl, a.y + 12], [xl, ty - 24], [tx, ty - 24], [tx, ty]]);
      }
      // A branch tail returning to a merge on a column to its left must not
      // cut through siblings stacked below it in the same column: step into a
      // side gap first, then down, then back to the merge. Left and right gaps
      // alternate so sibling tails do not share a corridor.
      if (from.depth > 0 && tx < a.x - 1) {
        const suffix = Number(/(\d+)$/.exec(from.id)?.[1] ?? "0");
        const xg = from.x - 16 - (suffix % 3) * 14;
        const y0 = a.y + 12;
        return dedupe([[a.x, a.y], [a.x, y0], [xg, y0], [xg, ty - 24], [tx, ty - 24], [tx, ty]]);
      }
      const midY = ty - 24;
      return dedupe([[a.x, a.y], [a.x, midY], [tx, midY], [tx, ty]]);
    }
    // right side: step out, run vertically, arrive just above the target
    const outX = a.x + 18;
    const midY = ty - 12;
    return dedupe([[a.x, a.y], [outX, a.y], [outX, midY], [tx, midY], [tx, ty]]);
  }
}

function geometryBounds(nodes: LayoutNode[], routed: LayoutEdge[]): { minX: number; maxRight: number; minY: number; maxBottom: number } {
  let minX = Number.POSITIVE_INFINITY;
  let maxRight = 0;
  let minY = Number.POSITIVE_INFINITY;
  let maxBottom = 0;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxRight = Math.max(maxRight, n.x + n.w);
    minY = Math.min(minY, n.y);
    maxBottom = Math.max(maxBottom, n.y + n.h);
  }
  for (const e of routed) for (const p of e.points) {
    minX = Math.min(minX, p[0]);
    maxRight = Math.max(maxRight, p[0]);
    minY = Math.min(minY, p[1]);
    maxBottom = Math.max(maxBottom, p[1]);
  }
  if (!Number.isFinite(minX)) minX = 0;
  if (!Number.isFinite(minY)) minY = 0;
  return { minX, maxRight, minY, maxBottom };
}

function orientPoint(a: [number, number], b: [number, number], c: [number, number]): number {
  return Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
}

/** True only for a proper interior crossing; shared endpoints do not count. */
function properCross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const o1 = orientPoint(a, b, c);
  const o2 = orientPoint(a, b, d);
  const o3 = orientPoint(c, d, a);
  const o4 = orientPoint(c, d, b);
  if (o1 === 0 || o2 === 0 || o3 === 0 || o4 === 0) return false;
  return o1 !== o2 && o3 !== o4;
}

function routeLength(pts: [number, number][]): number {
  let len = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as [number, number];
    const b = pts[i + 1] as [number, number];
    len += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  }
  return len;
}

function sortRoutes(routes: [number, number][][]): [number, number][][] {
  const seen = new Set<string>();
  const unique: [number, number][][] = [];
  for (const r of routes) {
    const key = r.map((p) => p[0] + "," + p[1]).join(";");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(r);
  }
  unique.sort((a, b) => routeLength(a) - routeLength(b));
  return unique;
}

function dedupe(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last[0] - p[0]) > 0.01 || Math.abs(last[1] - p[1]) > 0.01) out.push(p);
  }
  return out;
}

function literalLabel(x: unknown): string {
  if (x === null) return "·";
  if (typeof x === "string") return JSON.stringify(x);
  return String(x);
}

function safeTy(s: string): string {
  try {
    return showTy(parseTy(s));
  } catch {
    return s;
  }
}

/** L0: the program as a call graph of units. */
export interface Overview {
  id: string;
  hash: string;
  title: { en: string; zh: string };
  lang: Lang;
  units: { id: string; title: { en: string; zh: string }; x: number; y: number; w: number; h: number; icons: number; entry: boolean; component?: string; componentTitle?: { en: string; zh: string }; missing?: boolean }[];
  edges: { from: string; to: string; points: [number, number][]; missing?: boolean }[];
  width: number;
  height: number;
}

export function overview(p: Program, lang: Lang): Overview {
  const check = checkProgram(p);
  const level = new Map<string, number>();
  const order: string[] = [];
  const q = [p.entry];
  level.set(p.entry, 0);
  while (q.length) {
    const id = q.shift() as string;
    order.push(id);
    const u = unitById(p, id);
    if (!u) continue;
    for (const target of unitCallTargets(u)) {
      if (!level.has(target)) {
        level.set(target, (level.get(id) ?? 0) + 1);
        q.push(target);
      }
    }
  }
  for (const u of p.units) if (!level.has(u.id)) {
    level.set(u.id, 0);
    order.push(u.id);
  }
  const byLevel = new Map<number, string[]>();
  for (const id of order) {
    const l = level.get(id) ?? 0;
    const arr = byLevel.get(l) ?? [];
    arr.push(id);
    byLevel.set(l, arr);
  }
  const W = 320;
  const H = 96;
  const GX = 90;
  const GY = 66;
  const MAX_COLS = 6;
  const iconsOf = new Map<string, number>();
  for (const u of check.units) iconsOf.set(u.id, u.icons);
  const nodes: Overview["units"] = [];
  const compOf = new Map<string, { id: string; title: { en: string; zh: string } }>();
  for (const c of p.components ?? []) for (const uid of c.units) compOf.set(uid, { id: c.id, title: c.title });
  const pos = new Map<string, { x: number; y: number }>();
  let maxRow = 0;
  let rowCursor = 0;
  const placeRows = (ids: string[], missing = false): void => {
    if (ids.length === 0) return;
    const cols = Math.min(MAX_COLS, ids.length);
    ids.forEach((id, i) => {
      const u = unitById(p, id);
      if (!missing && !u) return;
      const col = i % cols;
      const row = rowCursor + Math.floor(i / cols);
      const x = PAD + col * (W + GX);
      const y = PAD + row * (H + GY);
      pos.set(id, { x, y });
      maxRow = Math.max(maxRow, x + W);
      if (missing) {
        nodes.push({ id, title: { en: `missing: ${id}`, zh: `缺失：${id}` }, x, y, w: W, h: H, icons: 0, entry: false, missing: true });
      } else if (u) {
        const comp = compOf.get(id);
        nodes.push({
          id,
          title: u.title,
          x,
          y,
          w: W,
          h: H,
          icons: iconsOf.get(id) ?? 0,
          entry: id === p.entry,
          ...(comp ? { component: comp.id, componentTitle: comp.title } : {}),
        });
      }
    });
    rowCursor += Math.ceil(ids.length / cols);
  };
  for (const [, ids] of [...byLevel.entries()].sort((a, b) => a[0] - b[0])) placeRows(ids);
  const missingTargets = new Set<string>();
  for (const u of p.units) for (const target of unitCallTargets(u)) if (!unitById(p, target)) missingTargets.add(target);
  placeRows([...missingTargets].sort(), true);
  const edges: Overview["edges"] = [];
  const gapX = (g: number): number => (g === 0 ? PAD / 2 : PAD + g * (W + GX) - GX / 2);
  for (const u of p.units) {
    const a = pos.get(u.id);
    if (!a) continue;
    for (const target of unitCallTargets(u)) {
      const b = pos.get(target);
      if (!a || !b) continue;
      const x1 = a.x + W / 2;
      const x2 = b.x + W / 2;
      const sourceCol = Math.round((a.x - PAD) / (W + GX));
      const targetCol = Math.round((b.x - PAD) / (W + GX));
      const nearGap = a.x < b.x ? targetCol : targetCol + 1;
      const lane = gapX(Math.max(0, nearGap));
      const yOut = a.y + H + 12;
      const yIn = Math.max(18, b.y - 14);
      edges.push({
        from: u.id,
        to: target,
        points: dedupe([
          [x1, a.y + H],
          [x1, yOut],
          [lane, yOut],
          [lane, yIn],
          [x2, yIn],
          [x2, b.y],
        ]),
        missing: !unitById(p, target),
      });
      void sourceCol;
    }
  }
  let maxPX = maxRow;
  let maxPY = PAD + Math.max(1, rowCursor) * (H + GY);
  for (const e of edges) for (const pt of e.points) {
    maxPX = Math.max(maxPX, pt[0]);
    maxPY = Math.max(maxPY, pt[1]);
  }
  return {
    id: p.id,
    hash: check.hash,
    title: p.title,
    lang,
    units: nodes,
    edges,
    width: maxPX + PAD / 2,
    height: maxPY,
  };
}

function unitCallTargets(u: Unit): string[] {
  const out: string[] = [];
  const walk = (seq: Block[]): void => {
    for (const b of seq) {
      if (b.k === "call") out.push(b.unit);
      else if (b.k === "if") {
        walk(b.then);
        walk(b.else);
      } else if (b.k === "loop") walk(b.body);
      else if (b.k === "case") {
        for (const arm of b.arms) walk(arm.body);
        walk(b.else);
      }
    }
  };
  walk(u.body);
  return [...new Set(out)];
}


/** Mechanical visual-quality checks: no overlapping icons, no flow through an
 *  unrelated icon, and no crossing between flows that do not meet at a merge.
 *  Uses a spatial cell index so 10,000-icon drawings check quickly. */
export function drawingProblems(l: LayoutResult): string[] {
  const problems = new Set<string>();
  for (const w of l.warnings ?? []) problems.add(w);
  const rects = l.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }));
  const CELL = 400;
  const cellKey = (cx: number, cy: number): string => cx + "," + cy;
  const cellsOf = (minx: number, maxx: number, miny: number, maxy: number): string[] => {
    const out: string[] = [];
    const x0 = Math.floor(minx / CELL);
    const x1 = Math.floor(maxx / CELL);
    const y0 = Math.floor(miny / CELL);
    const y1 = Math.floor(maxy / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) out.push(cellKey(cx, cy));
    return out;
  };
  const rectGrid = new Map<string, number[]>();
  rects.forEach((r, i) => {
    for (const key of cellsOf(r.x, r.x + r.w, r.y, r.y + r.h)) {
      const arr = rectGrid.get(key) ?? [];
      arr.push(i);
      rectGrid.set(key, arr);
    }
  });
  const checkedPairs = new Set<string>();
  for (const arr of rectGrid.values()) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const ia = arr[i] as number;
        const ib = arr[j] as number;
        const lo = Math.min(ia, ib);
        const hi = Math.max(ia, ib);
        const pair = lo + ":" + hi;
        if (checkedPairs.has(pair)) continue;
        checkedPairs.add(pair);
        const a = rects[lo] as { id: string; x: number; y: number; w: number; h: number };
        const b = rects[hi] as { id: string; x: number; y: number; w: number; h: number };
        if (a.x < b.x + b.w - 2 && b.x < a.x + a.w - 2 && a.y < b.y + b.h - 2 && b.y < a.y + a.h - 2) {
          problems.add(`icons ${a.id} and ${b.id} overlap`);
        }
      }
    }
  }
  const inside = (x: number, y: number, r: { x: number; y: number; w: number; h: number }): boolean =>
    x > r.x + 4 && x < r.x + r.w - 4 && y > r.y + 4 && y < r.y + r.h - 4;
  for (const e of l.edges) {
    for (let i = 0; i < e.points.length - 1; i++) {
      const p = e.points[i] as [number, number];
      const q = e.points[i + 1] as [number, number];
      const candidates = new Set<number>();
      for (const key of cellsOf(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]))) {
        for (const idx of rectGrid.get(key) ?? []) candidates.add(idx);
      }
      if (!candidates.size) continue;
      const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 6));
      for (let st = 1; st < steps; st++) {
        const tt = st / steps;
        const x = p[0] + (q[0] - p[0]) * tt;
        const y = p[1] + (q[1] - p[1]) * tt;
        for (const idx of candidates) {
          const r = rects[idx] as { id: string; x: number; y: number; w: number; h: number };
          if (r.id === e.from || r.id === e.to) continue;
          if (inside(x, y, r)) {
            problems.add(`flow ${e.from}->${e.to} passes through ${r.id}`);
            break;
          }
        }
      }
    }
  }
  const segs: { e: LayoutEdge; a: [number, number]; b: [number, number] }[] = [];
  for (const e of l.edges) for (let i = 0; i < e.points.length - 1; i++) segs.push({ e, a: e.points[i] as [number, number], b: e.points[i + 1] as [number, number] });
  const segGrid = new Map<string, number[]>();
  segs.forEach((seg, i) => {
    for (const key of cellsOf(Math.min(seg.a[0], seg.b[0]), Math.max(seg.a[0], seg.b[0]), Math.min(seg.a[1], seg.b[1]), Math.max(seg.a[1], seg.b[1]))) {
      const arr = segGrid.get(key) ?? [];
      arr.push(i);
      segGrid.set(key, arr);
    }
  });
  const checkedSegPairs = new Set<string>();
  for (const arr of segGrid.values()) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const ia = arr[i] as number;
        const ib = arr[j] as number;
        const lo = Math.min(ia, ib);
        const hi = Math.max(ia, ib);
        const pair = lo + ":" + hi;
        if (checkedSegPairs.has(pair)) continue;
        checkedSegPairs.add(pair);
        const s = segs[lo] as { e: LayoutEdge; a: [number, number]; b: [number, number] };
        const t = segs[hi] as { e: LayoutEdge; a: [number, number]; b: [number, number] };
        if (s.e.id === t.e.id) continue;
        if (properCross(s.a, s.b, t.a, t.b)) problems.add(`flows ${s.e.from}->${s.e.to} and ${t.e.from}->${t.e.to} cross`);
      }
    }
  }
  return [...problems].slice(0, 8);
}

export function overviewProblems(o: Overview): string[] {
  const problems = new Set<string>();
  const CELL = 400;
  const cellsOf = (minx: number, maxx: number, miny: number, maxy: number): string[] => {
    const out: string[] = [];
    for (let cx = Math.floor(minx / CELL); cx <= Math.floor(maxx / CELL); cx++) {
      for (let cy = Math.floor(miny / CELL); cy <= Math.floor(maxy / CELL); cy++) out.push(cx + "," + cy);
    }
    return out;
  };
  const rectGrid = new Map<string, number[]>();
  o.units.forEach((u, i) => {
    for (const key of cellsOf(u.x, u.x + u.w, u.y, u.y + u.h)) {
      const arr = rectGrid.get(key) ?? [];
      arr.push(i);
      rectGrid.set(key, arr);
    }
  });
  const pairs = new Set<string>();
  for (const arr of rectGrid.values()) {
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const lo = Math.min(arr[i] as number, arr[j] as number);
      const hi = Math.max(arr[i] as number, arr[j] as number);
      const key = lo + ":" + hi;
      if (pairs.has(key)) continue;
      pairs.add(key);
      const a = o.units[lo] as Overview["units"][number];
      const b = o.units[hi] as Overview["units"][number];
      if (a.x < b.x + b.w - 2 && b.x < a.x + a.w - 2 && a.y < b.y + b.h - 2 && b.y < a.y + a.h - 2) problems.add(`overview cards ${a.id} and ${b.id} overlap`);
    }
  }
  const inside = (x: number, y: number, r: { x: number; y: number; w: number; h: number }): boolean =>
    x > r.x + 4 && x < r.x + r.w - 4 && y > r.y + 4 && y < r.y + r.h - 4;
  for (const e of o.edges) {
    for (let i = 0; i < e.points.length - 1; i++) {
      const p = e.points[i] as [number, number];
      const q = e.points[i + 1] as [number, number];
      const candidates = new Set<number>();
      for (const key of cellsOf(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]))) {
        for (const idx of rectGrid.get(key) ?? []) candidates.add(idx);
      }
      const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 7));
      for (let st = 1; st < steps; st++) {
        const tt = st / steps;
        const x = p[0] + (q[0] - p[0]) * tt;
        const y = p[1] + (q[1] - p[1]) * tt;
        for (const idx of candidates) {
          const r = o.units[idx] as Overview["units"][number];
          if (r.id === e.from || r.id === e.to) continue;
          if (inside(x, y, r)) {
            problems.add(`overview flow ${e.from}->${e.to} passes through ${r.id}`);
            break;
          }
        }
      }
    }
  }
  return [...problems].slice(0, 8);
}
