// The self-model: the system's actual structure, expressed as an ORDAXIS graph.
//
// Every table below is read from the live kernel at generation time. The result
// is an ordinary program in the same format as any other, executable by the same
// machine, containing one icon per live concept. Running it prints the
// description and then *checks* the description against the live system through
// introspection operators (`sys/ops`, `sys/rules`, `sys/units`, …). If the graph
// ever described something the system did not have, the run would stop at an
// assertion.

import { type Block, type Expr, type I18n, type Program, type Unit, i18n } from "./ir.ts";
import { allOps, signatureText } from "./ops.ts";
import {
  API_METHODS,
  KIND_TABLE,
  MACHINE_STEPS,
  T_RULES,
  VALUE_TABLE,
  WF_RULES,
  characteristicTable,
  specTable,
} from "./rules.ts";
import { programHash } from "./ir.ts";
import { VERSION, SPEC_VERSION } from "./version.ts";

export interface KernelDescription {
  version: string;
  languages: string[];
  values: { name: string; en: string; zh: string }[];
  kinds: { kind: string; ports: string[]; en: string; zh: string }[];
  rules: { id: string; kind: string; en: string; zh: string }[];
  operators: { name: string; signature: string; kind: string; law: string; en: string; zh: string }[];
  machine: { id: string; en: string; zh: string }[];
  methods: { name: string; en: string; zh: string }[];
  characteristics: { n: number; en: string; zh: string }[];
  spec: { id: string; en: string; zh: string }[];
}

export function kernelDescription(): KernelDescription {
  return {
    version: VERSION,
    languages: ["en", "zh"],
    values: VALUE_TABLE,
    kinds: KIND_TABLE,
    rules: [...WF_RULES, ...T_RULES].map((r) => ({ id: r.id, kind: r.kind, en: r.en, zh: r.zh })),
    operators: allOps().map((o) => ({
      name: o.name,
      signature: signatureText(o),
      kind: o.kind,
      law: o.law,
      en: o.doc.en,
      zh: o.doc.zh,
    })),
    machine: MACHINE_STEPS,
    methods: API_METHODS.map((m) => ({ name: m.name, en: m.en, zh: m.zh })),
    characteristics: characteristicTable(),
    spec: specTable(),
  };
}

export const SELF_ID = "system";

interface G {
  unit: Unit;
  n: number;
}

function gen(id: string, title: I18n, params: { name: string; ty: string }[] = [], result = "Unit"): G {
  return { unit: { id, title, params, result, body: [] }, n: 0 };
}

function id(g: G): string {
  g.n += 1;
  return `${g.unit.id}-${g.n}`;
}

function set(g: G, name: string, value: Expr, note?: I18n): void {
  const b: Block = { k: "act", id: id(g), op: "core/set", args: { value }, into: name };
  if (note) b.note = note;
  g.unit.body.push(b);
}

function act(g: G, op: string, args: Record<string, Expr>, note?: I18n): void {
  const b: Block = { k: "act", id: id(g), op, args };
  if (note) b.note = note;
  g.unit.body.push(b);
}

function print(g: G, value: Expr, note?: I18n): void {
  act(g, "core/print", { value }, note);
}

function assertT(g: G, cond: Expr, message: string): void {
  act(g, "core/assert", { ok: cond, message: { lit: message } });
}

function ret(g: G, value: Expr): void {
  g.unit.body.push({ k: "ret", id: id(g), value });
}

function pushLine(g: G, list: string, text: string, note?: I18n): void {
  set(g, list, { op: "list/push", args: [{ var: list }, { lit: text }] }, note ?? { en: text, zh: text });
}

function join(g: G, listName: string, sep: string): Expr {
  return { op: "text/join", args: [{ var: listName }, { lit: sep }] };
}

function descUnit(unitId: string, title: I18n, header: string, lines: { text: string; note: I18n }[], result = "List Any"): G {
  const g = gen(unitId, title, [], result);
  set(g, "items", { lit: [] }, i18n("the description, built one icon at a time", "逐图标构建的描述"));
  print(g, { lit: header });
  for (const line of lines) pushLine(g, "items", line.text, line.note);
  print(g, join(g, "items", "\n"));
  ret(g, { var: "items" });
  return g;
}

export function selfModel(): Program {
  const k = kernelDescription();
  const unitIds = ["main", "values", "kinds", "rules", "operators", "machine", "methods", "units", "spec", "same", "conform"];

  const values = descUnit(
    "values",
    i18n("value shapes", "值的形态"),
    "VALUES — exactly six shapes of value",
    k.values.map((v) => ({ text: `${v.name} : ${v.en}`, note: i18n(v.en, v.zh) })),
  );

  const kinds = descUnit(
    "kinds",
    i18n("node kinds", "图标种类"),
    "GRAPH NODE KINDS — explicit control-flow nodes and their ports",
    k.kinds.map((x) => ({ text: `${x.kind} : ${x.ports.length ? x.ports.join(", ") : "no exit"} — ${x.en}`, note: i18n(x.en, x.zh) })),
  );

  const rules = descUnit(
    "rules",
    i18n("rules the checker discharges", "检查器执行的规则"),
    "RULES — every rule is enforced by the checker, never just documented",
    k.rules.map((r) => ({ text: `${r.id} : ${r.en}`, note: i18n(`[${r.kind}] ${r.en}`, `[${r.kind}] ${r.zh}`) })),
  );

  const ops = descUnit(
    "operators",
    i18n("operator registry", "算子注册表"),
    "OPERATORS — signature, then law",
    k.operators.map((o) => ({ text: `${o.name} : ${o.signature} — ${o.law}`, note: i18n(`${o.en} · ${o.law}`, `${o.zh} · ${o.law}`) })),
  );

  const machine = descUnit(
    "machine",
    i18n("machine cycle", "机器周期"),
    "MACHINE — one step is one icon",
    k.machine.map((m) => ({ text: `${m.id} : ${m.en}`, note: i18n(m.en, m.zh) })),
  );

  const methods = descUnit(
    "methods",
    i18n("shared dispatcher", "共享调度器"),
    "DISPATCHER — one method table for workspace, CLI and agents",
    API_METHODS.map((m) => ({ text: `${m.name} : ${m.en}`, note: i18n(m.en, m.zh) })),
  );

  const units = descUnit(
    "units",
    i18n("this program's units (including this one)", "本程序的过程（包括本过程）"),
    "UNITS — the description contains itself",
    unitIds.map((u) => ({ text: u, note: i18n(`${u} — unit of the self-description`, `${u} — 自描述的过程`) })),
  );

  const spec = descUnit(
    "spec",
    i18n("specification, characteristics and mission", "规范、特征与使命"),
    `SPEC ${SPEC_VERSION} — positioning, ten characteristics and social-good mission (live-verified table)`,
    k.spec.map((c) => ({ text: `${c.id} : ${c.en}`, note: i18n(c.en, c.zh) })),
  );

  // `same`: compare a described table with the live table, one icon per element.
  const same = gen("same", i18n("compare a description with the live table", "把描述与实时表比较"), [
    { name: "desc", ty: "List Any" },
    { name: "live", ty: "List Any" },
  ], "Bool");
  set(same, "i", { lit: 0 }, i18n("index into both tables", "两个表的下标"));
  set(same, "ok", { lit: true }, i18n("assume equal until a difference is seen", "先假定相等，直到发现差异"));
  set(same, "n", { op: "list/len", args: [{ var: "desc" }] }, i18n("descriptions must have the same length as the live table", "描述的长度必须与实时表相同"));
  same.unit.body.push({
    k: "if",
    id: id(same),
    cond: { op: "core/eq", args: [{ var: "n" }, { op: "list/len", args: [{ var: "live" }] }] },
    then: [
      {
        k: "loop",
        id: id(same),
        while: { op: "int/lt", args: [{ var: "i" }, { var: "n" }] },
        body: [
          { k: "act", id: id(same), op: "core/set", into: "line", args: { value: { op: "list/get", args: [{ var: "desc" }, { var: "i" }] } }, note: i18n("one description line", "一行描述") },
          {
            k: "act",
            id: id(same),
            op: "core/set",
            into: "ok",
            args: {
              value: {
                op: "core/and",
                args: [
                  { var: "ok" },
                  { op: "core/eq", args: [{ var: "line" }, { op: "list/get", args: [{ var: "live" }, { var: "i" }] }] },
                ],
              },
            },
            note: i18n("the whole description line (not just its name) matches at this position", "此位置上的整行描述（不只是名字）一致"),
          },
          { k: "act", id: id(same), op: "core/set", into: "i", args: { value: { op: "int/add", args: [{ var: "i" }, { lit: 1 }] } }, note: i18n("next position", "下一个位置") },
        ],
      },
      { k: "ret", id: id(same), value: { var: "ok" } },
    ],
    else: [{ k: "ret", id: id(same), value: { lit: false } }],
  });

  // `conform`: every described table must equal the live table.
  const conform = gen("conform", i18n("verify the description against the system", "用系统验证描述"), [
    { name: "ops", ty: "List Any" },
    { name: "rules", ty: "List Any" },
    { name: "machine", ty: "List Any" },
    { name: "methods", ty: "List Any" },
    { name: "units", ty: "List Any" },
    { name: "values", ty: "List Any" },
    { name: "kinds", ty: "List Any" },
    { name: "spec", ty: "List Any" },
  ], "List Text");
  const tables: { varName: string; live: string; en: string; zh: string }[] = [
    { varName: "ops", live: "sys/ops", en: "operator table matches the live registry", zh: "算子表与实时注册表一致" },
    { varName: "rules", live: "sys/rules", en: "rule table matches the checker", zh: "规则表与检查器一致" },
    { varName: "machine", live: "sys/machine", en: "machine cycle matches the machine", zh: "机器周期与机器一致" },
    { varName: "methods", live: "sys/methods", en: "dispatcher table matches the live dispatcher", zh: "调度器表与实时调度器一致" },
    { varName: "units", live: "sys/units", en: "unit table matches this very program", zh: "过程表与本程序一致" },
    { varName: "values", live: "sys/values", en: "value table matches the value universe", zh: "值表与值的全域一致" },
    { varName: "kinds", live: "sys/kinds", en: "node-kind table matches the graph model", zh: "节点种类表与图模型一致" },
    { varName: "spec", live: "sys/spec", en: "specification and mission table matches the live kernel", zh: "规范与使命表与实时内核一致" },
  ];
  tables.forEach((t, i) => {
    act(conform, "sys/note", { text: { lit: "check " + t.varName } });
    conform.unit.body.push({
      k: "call",
      id: id(conform),
      unit: "same",
      args: { desc: { var: t.varName }, live: { op: t.live, args: [] } },
      into: "ok" + i,
    });
    assertT(conform, { var: "ok" + i }, t.en);
  });
  assertT(conform, { op: "text/contains", args: [{ op: "text/join", args: [{ var: "units" }, { lit: "|" }] }, { lit: "conform" }] }, "the description contains its own verifier");
  ret(conform, { lit: ["conformance: 9 checks passed", "the graph describes the live system"] });

  const main = gen("main", i18n("run the self-description", "运行自描述"));
  print(main, { lit: `ORDAXIS ${VERSION} — the system describing itself with its own graphs` });
  print(main, { lit: `values ${k.values.length} · kinds ${k.kinds.length} · rules ${k.rules.length} · operators ${k.operators.length} · cycle ${k.machine.length} · methods ${k.methods.length}` });
  const desc: { id: string; into: string }[] = [
    { id: "spec", into: "specList" },
    { id: "values", into: "valuesList" },
    { id: "kinds", into: "kindsList" },
    { id: "rules", into: "rulesList" },
    { id: "operators", into: "opsList" },
    { id: "machine", into: "machineList" },
    { id: "methods", into: "methodsList" },
    { id: "units", into: "unitsList" },
  ];
  for (const d of desc) {
    main.unit.body.push({ k: "call", id: id(main), unit: d.id, args: {}, into: d.into });
  }
  main.unit.body.push({
    k: "call",
    id: id(main),
    unit: "conform",
    args: {
      ops: { var: "opsList" },
      rules: { var: "rulesList" },
      machine: { var: "machineList" },
      methods: { var: "methodsList" },
      units: { var: "unitsList" },
      values: { var: "valuesList" },
      kinds: { var: "kindsList" },
      spec: { var: "specList" },
    },
    into: "report",
  });
  print(main, join(main, "report", "\n"));
  ret(main, { lit: null });

  return {
    format: "ordaxis/graph@1",
    id: SELF_ID,
    title: i18n("ORDAXIS describes itself", "ORDAXIS 自描述"),
    entry: "main",
    units: [main.unit, values.unit, kinds.unit, rules.unit, ops.unit, machine.unit, methods.unit, units.unit, spec.unit, same.unit, conform.unit],
  };
}

export function selfModelHash(): string {
  return programHash(selfModel());
}

export function selfModelSummary(): { units: number; icons: number; hash: string; version: string } {
  const p = selfModel();
  let icons = 0;
  for (const u of p.units) {
    const walk = (bs: Block[]): void => {
      for (const b of bs) {
        icons += 1;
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
    walk(u.body);
  }
  return { units: p.units.length, icons, hash: programHash(p), version: VERSION };
}

export { VERSION };
