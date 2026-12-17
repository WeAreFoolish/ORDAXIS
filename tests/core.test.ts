// Kernel tests: the definitions the product claims, exercised directly.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJson, eqValue, hashOf, show, valueOfLiteral, type Value } from "../src/kernel/value.ts";
import { instantiateAll, parseTy, resolve, showTy, unify, type Subst } from "../src/kernel/types.ts";
import { type Block, type Expr, type Program, type Unit, asProgram, cloneProgram, programHash, unitById } from "../src/kernel/ir.ts";
import { checkProgram } from "../src/kernel/validate.ts";
import { analyze, flatten } from "../src/kernel/cfg.ts";
import { drawingProblems, layout, overview } from "../src/kernel/layout.ts";
import { Run } from "../src/kernel/machine.ts";
import { METHOD_NAMES } from "../src/kernel/rules.ts";
import { SELF_ID, selfModel } from "../src/kernel/model.ts";
import { Store } from "../src/kernel/store.ts";
import { Api } from "../src/kernel/api.ts";
import { mcpHandle } from "../src/transports/mcp.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GRAPHS = path.join(ROOT, "graphs");

function seed(id: string): Program {
  return asProgram(JSON.parse(fs.readFileSync(path.join(GRAPHS, id + ".ord.json"), "utf8")));
}

function program(body: Block[], params: { name: string; ty: string }[] = [], result = "Unit"): Program {
  const main: Unit = { id: "main", title: { en: "main", zh: "主过程" }, params, result, body };
  return { format: "ordaxis/graph@1", id: "t", title: { en: "t", zh: "t" }, entry: "main", units: [main] };
}

const l = (v: unknown) => ({ lit: v });
const v = (x: string) => ({ var: x });
const op = (name: string, ...args: { lit: unknown }[]) => ({ op: name, args });

test("values: six shapes, structural equality, canonical identity", () => {
  const a: Value = [1n, "two", true, null];
  const b: Value = [1n, "two", true, null];
  assert.equal(eqValue(a, b), true);
  assert.equal(eqValue(a, [1n, "two", false, null]), false);
  assert.equal(show(a), "[1 \"two\" true ·]");
  assert.deepEqual(valueOfLiteral({ $int: "123456789012345678901234567890" }), 123456789012345678901234567890n);
  assert.equal(canonicalJson({ b: 1, a: [true, null] }), '{"a":[true,null],"b":1}');
  assert.equal(hashOf({ a: 1, b: 2 }), hashOf({ b: 2, a: 1 }));
  assert.notEqual(hashOf({ a: 1 }), hashOf({ a: 2 }));
});

test("types: unification, polymorphism and the occurs check", () => {
  const [listA, listInt] = instantiateAll([parseTy("List a"), parseTy("List Int")]) as [ReturnType<typeof parseTy>, ReturnType<typeof parseTy>];
  const s: Subst = new Map();
  assert.equal(unify(listA, listInt, s), true);
  assert.equal(showTy(resolve(listA, s)), "List Int");
  assert.equal(showTy(parseTy("List(List Int)")), "List (List Int)");
  const [x, y] = instantiateAll([parseTy("a"), parseTy("List a")]) as [ReturnType<typeof parseTy>, ReturnType<typeof parseTy>];
  const s2: Subst = new Map();
  assert.equal(unify(x, y, s2), false, "occurs check rejects a = List a");
});

test("checker: every seeded program is well formed; exercises are drafts", () => {
  for (const f of fs.readdirSync(GRAPHS)) {
    const p = asProgram(JSON.parse(fs.readFileSync(path.join(GRAPHS, f), "utf8")));
    const c = checkProgram(p);
    assert.equal(c.ok, true, `${p.id} should be well formed: ${c.errors.map((e) => e.rule + " " + e.en).join("; ")}`);
    assert.equal(c.hash, programHash(p));
    if (p.checks) assert.ok(c.drafts.length > 0, "an exercise starts with a blank");
  }
});

test("checker: each rule names and rejects an actual violation", () => {
  const cases: { name: string; p: Program; rule: string }[] = [
    {
      name: "W6 pure operator used as an act",
      p: program([{ k: "act", id: "a1", op: "int/add", args: { left: l(1), right: l(2) } }, { k: "ret", id: "r1", value: l(null) }]),
      rule: "W6",
    },
    {
      name: "W7 call to a missing unit",
      p: program([{ k: "call", id: "c1", unit: "nope", args: {} }, { k: "ret", id: "r1", value: l(null) }]),
      rule: "W7",
    },
    {
      name: "W9 name is not bound",
      p: program([{ k: "ret", id: "r1", value: v("x") }], [], "Int"),
      rule: "W9",
    },
    {
      name: "W8 wrong argument type",
      p: program(
        [
          { k: "act", id: "a1", op: "core/set", args: { value: op("text/concat", l("a"), l(1)) }, into: "x" },
          { k: "ret", id: "r1", value: l(null) },
        ],
        [],
        "Unit",
      ),
      rule: "W8",
    },
    {
      name: "W5 can fall out without an end icon",
      p: program([{ k: "act", id: "a1", op: "core/print", args: { value: l("x") } }]),
      rule: "W5",
    },
    {
      name: "W4 an end icon is not last",
      p: program([
        { k: "ret", id: "r1", value: l(null) },
        { k: "act", id: "a1", op: "core/print", args: { value: l("x") } },
      ]),
      rule: "W4",
    },
    {
      name: "W2 duplicate icon ids",
      p: program([
        { k: "act", id: "x", op: "core/print", args: { value: l(1) } },
        { k: "act", id: "x", op: "core/print", args: { value: l(2) } },
        { k: "ret", id: "r1", value: l(null) },
      ]),
      rule: "W2",
    },
    {
      name: "W10 duplicate case arms",
      p: program(
        [
          { k: "case", id: "s1", on: v("n"), arms: [{ when: 1, body: [] }, { when: 1, body: [] }], else: [] },
          { k: "ret", id: "r1", value: l(null) },
        ],
        [{ name: "n", ty: "Int" }],
      ),
      rule: "W10",
    },
  ];
  for (const c of cases) {
    const r = checkProgram(c.p);
    assert.equal(r.ok, false, c.name);
    assert.ok(r.errors.some((e) => e.rule === c.rule), `${c.name}: expected ${c.rule}, got ${r.errors.map((e) => e.rule).join(",")}`);
  }
});

test("cfg: explicit graph, exact fan-out, one drawing = one graph", () => {
  for (const f of fs.readdirSync(GRAPHS)) {
    const p = asProgram(JSON.parse(fs.readFileSync(path.join(GRAPHS, f), "utf8")));
    for (const u of p.units) {
      const g = flatten(p, u.id);
      const an = analyze(g);
      assert.deepEqual(an.unreachable, [], `${p.id}/${u.id} unreachable`);
      assert.deepEqual(an.fanOutViolations, [], `${p.id}/${u.id} fan-out`);
      const l = layout(p, u.id, "en", 2);
      assert.deepEqual(new Set(l.edges.map((e) => e.id)), new Set(g.edges.map((e) => e.id)), `${p.id}/${u.id} edge identity`);
      assert.deepEqual(layout(p, u.id, "en", 2).hash, l.hash);
      assert.deepEqual(drawingProblems(l), [], `${p.id}/${u.id} drawing: ${drawingProblems(l).join("; ")}`);
    }
  }
});

function runOf(p: Program, unit = "main", args: unknown[] = [], max = 500_000): Run {
  const r = new Run("t", p, 1, { applyPatch: () => { throw new Error("no patch"); }, methodNames: () => METHOD_NAMES }, unit, args, max);
  r.finish();
  return r;
}

test("machine: algorithms compute; the graph is a general computer", () => {
  const alg = runOf(seed("algorithms"));
  assert.equal(alg.status, "done");
  const out = alg.state().output.map((o) => o.text).join("");
  for (const want of ["120", "21", "111", "[1 3 5 5 7 9]"]) assert.ok(out.includes(want), `algorithms output should contain ${want}\n${out}`);

  const rec = runOf(seed("recursion"));
  assert.equal(rec.status, "done");
  const rout = rec.state().output.map((o) => o.text).join("");
  for (const want of ["fib(10) =\n55", "sumr(100) =\n5050", "zero", "one", "many"]) assert.ok(rout.includes(want), `recursion output should contain ${want}\n${rout}`);

  const urm = runOf(seed("urm"));
  assert.equal(urm.status, "done");
  const uout = urm.state().output.map((o) => o.text).join("");
  for (const want of ["add(7,5) -> 12", "monus(7,3) -> 4", "double(6) -> 12", "multiply(3,4) -> 12"]) assert.ok(uout.includes(want), `URM output should contain ${want}\n${uout}`);
});

test("machine: budget pauses, runtime faults are controlled, case and calls work", () => {
  const paused = runOf(seed("urm"), "main", [], 20);
  assert.equal(paused.status, "paused");
  const keepGoing = runOf(seed("urm"), "main", [], 20);
  keepGoing.step(1);
  assert.equal(keepGoing.steps, 21, "a paused run can continue");

  const fault = runOf(
    program(
      [
        { k: "act", id: "a1", op: "core/set", args: { value: op("int/div", l(1), l(0)) }, into: "x" },
        { k: "ret", id: "r1", value: l(null) },
      ],
    ),
  );
  assert.equal(fault.status, "error");
  assert.equal(fault.state().error?.code, "E-DIV0");

  const classer = program(
    [
      {
        k: "case",
        id: "s1",
        on: v("n"),
        arms: [
          { when: 0, body: [{ k: "act", id: "a0", op: "core/set", args: { value: l("zero") }, into: "r" }] },
          { when: 1, body: [{ k: "act", id: "a1", op: "core/set", args: { value: l("one") }, into: "r" }] },
        ],
        else: [{ k: "act", id: "ae", op: "core/set", args: { value: l("many") }, into: "r" }],
      },
      { k: "ret", id: "r1", value: v("r") },
    ],
    [{ name: "n", ty: "Int" }],
    "Text",
  );
  assert.equal(checkProgram(classer).ok, true);
  assert.equal(runOf(classer, "main", [0]).state().result, "zero");
  assert.equal(runOf(classer, "main", [1]).state().result, "one");
  assert.equal(runOf(classer, "main", [7]).state().result, "many");
});

test("self-model: a graph that describes and checks the live system", () => {
  const m = selfModel();
  const c = checkProgram(m);
  assert.equal(c.runnable, true);
  assert.equal(m.units.length, 11);
  const r = runOf(m);
  assert.equal(r.status, "done");
  const text = r.state().output.map((o) => o.text).join("");
  assert.ok(text.includes("conformance: 9 checks passed"), text.slice(-500));
  assert.ok(text.includes("int/add"), "the operator table is printed");
});

function tempStore(): { store: Store; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-test-"));
  const store = new Store(dir, GRAPHS);
  store.init();
  return { store, dir };
}

test("store: patches are atomic, validated and revisioned", () => {
  const { store, dir } = tempStore();
  try {
    const before = store.mustGet("selfmod");
    const bad = () => store.patch("selfmod", [{ op: "set-op", block: "target-1", opName: "int/mul" }], "human", "bad");
    assert.throws(bad, /rejected/);
    assert.equal(store.mustGet("selfmod").hash, before.hash, "a rejected patch changes nothing");

    const good = store.patch(
      "selfmod",
      [
        { op: "set-op-at", block: "target-1", arg: "value", path: [], opName: "int/mul" },
        { op: "set-lit-at", block: "target-1", arg: "value", path: [1], value: 3 },
      ],
      "agent",
      "change the operator",
    );
    assert.equal(good.record.revision, 2);
    assert.notEqual(good.record.hash, before.hash);
    const u = good.record.program.units.find((x) => x.id === "target");
    assert.ok(u);
    const c = checkProgram(good.record.program);
    assert.equal(c.ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("api: one dispatcher, depth/language identity, lessons graded by running", () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    const read = api.call("graph.read", { id: "algorithms" }) as { hash: string };
    assert.equal(read.hash, store.mustGet("algorithms").hash);
    const depths = [0, 1, 2, 3].map((d) => (api.call("graph.view", { id: "algorithms", depth: d, lang: "en" }) as { hash: string }).hash);
    assert.equal(new Set(depths).size, 1);
    const zh = (api.call("graph.view", { id: "algorithms", depth: 2, lang: "zh" }) as { hash: string }).hash;
    assert.equal(zh, depths[2]);
    assert.throws(() => api.call("graph.view", { id: "algorithms", lang: "fr" }), /English and Chinese/);

    // Fill the sum exercise exactly as the workspace does, then grade it.
    api.call("graph.patch", {
      id: "lesson-sum",
      ops: [
        { op: "set-op", block: "s3", opName: "core/set" },
        { op: "set-args", block: "s3", args: { value: { op: "int/add", args: [{ var: "total" }, { var: "i" }] } } },
      ],
      note: "test fill",
    });
    const grade = api.call("lesson.check", { id: "lesson-sum" }) as { pass: boolean; items: { pass: boolean }[] };
    assert.equal(grade.pass, true);
    assert.equal(grade.items.length, 3);

    const session = api.call("session.put", { program: "algorithms", unit: "sort", depth: 2, lang: "zh", note: "next: lists" }) as { program: string; lang: string };
    assert.equal(session.program, "algorithms");
    assert.equal(session.lang, "zh");
    assert.equal((api.call("session.get", {}) as { note: string }).note, "next: lists");

    const checks = api.call("system.selfcheck", {}) as { ok: boolean; items: { pass: boolean }[] };
    assert.equal(checks.ok, true, "self-check should pass");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mcp: initialize, tools and calls reach the same dispatcher", () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    const init = mcpHandle(api, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) as {
      result: { protocolVersion: string; serverInfo: { name: string } };
    };
    assert.equal(init.result.serverInfo.name, "ordaxis");
    assert.equal(init.result.protocolVersion, "2025-06-18");
    const tools = mcpHandle(api, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) as { result: { tools: { name: string }[] } };
    assert.equal(tools.result.tools.length, METHOD_NAMES.length);

    const read = mcpHandle(api, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "graph_read", arguments: { id: "start" } },
    }) as { result: { isError: boolean; structuredContent: { hash: string } } };
    assert.equal(read.result.isError, false);
    assert.equal(read.result.structuredContent.hash, store.mustGet("start").hash);

    const self = mcpHandle(api, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "graph_read", arguments: { id: SELF_ID } } }) as {
      result: { structuredContent: { derived: boolean; program: { id: string } } };
    };
    assert.equal(self.result.structuredContent.derived, true);
    assert.equal(self.result.structuredContent.program.id, "system");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("patch language: insert, wrap, delete, case arms and end-icon results", async () => {
  const { applyOps } = await import("../src/kernel/patch.ts");
  const start = seed("start");
  const firstId = (start.units.find((u) => u.id === "main")?.body[0]?.id ?? "m1") as string;
  const ins = applyOps(start, [
    { op: "insert", unit: "main", after: firstId, block: { k: "act", id: "z1", op: "core/print", args: { value: { lit: "inserted" } } } },
  ]);
  assert.equal(checkProgram(ins.program).ok, true);
  assert.deepEqual(ins.diff.added, ["z1"]);

  const wrapped = applyOps(ins.program, [{ op: "wrap", block: "z1", kind: "if", cond: { lit: false } }]);
  assert.equal(checkProgram(wrapped.program).ok, true);
  const main = wrapped.program.units.find((u) => u.id === "main");
  if (!main) throw new Error("main missing");
  const hasIf = main.body.some((b) => b.k === "if" && b.then.some((x) => x.id === "z1"));
  assert.equal(hasIf, true);

  const deleted = applyOps(wrapped.program, [{ op: "delete", block: "z1" }]);
  assert.equal(checkProgram(deleted.program).ok, true);
  assert.ok(deleted.diff.removed.includes("z1"));

  const classer = program(
    [
      {
        k: "case",
        id: "s1",
        on: v("n"),
        arms: [{ when: 0, body: [] }],
        else: [],
      },
      { k: "ret", id: "r1", value: l(null) },
    ],
    [{ name: "n", ty: "Int" }],
  );
  const armed = applyOps(classer, [{ op: "add-arm", block: "s1", when: 2 }]);
  assert.equal(checkProgram(armed.program).ok, true);
  const removed = applyOps(armed.program, [{ op: "remove-arm", block: "s1", when: 2 }]);
  assert.equal(checkProgram(removed.program).ok, true);

  const intProgram = program([{ k: "ret", id: "r1", value: l(1) }], [], "Int");
  const changed = applyOps(intProgram, [{ op: "set-ret", block: "r1", expr: { op: "int/mul", args: [{ lit: 6 }, { lit: 7 }] } }]);
  assert.equal(checkProgram(changed.program).ok, true);
  assert.equal(runOf(changed.program, "main").state().result, 42);
});

test("records and JSON: structural values, lookup, persistence", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-host-"));
  try {
    const ex = (name: string, ...args: Expr[]): Expr => ({ op: name, args });
    const p = program(
      [
        { k: "act", id: "r1", op: "core/set", into: "r", args: { value: l({ name: "Ada", n: 2 }) } },
        { k: "act", id: "r2", op: "core/set", into: "j", args: { value: ex("json/stringify", v("r")) } },
        { k: "act", id: "r3", op: "core/set", into: "r2", args: { value: ex("json/parse", v("j")) } },
        { k: "act", id: "r4", op: "host/save", args: { name: l("state"), value: v("r2") } },
        { k: "act", id: "r5", op: "host/load", into: "back", args: { name: l("state"), default: l({}) } },
        { k: "ret", id: "r6", value: ex("core/get", v("back"), l("n"), l(0)) },
      ],
      [],
      "Int",
    );
    assert.equal(checkProgram(p).ok, true);
    const run = new Run("t", p, 1, { applyPatch: () => { throw new Error("x"); }, methodNames: () => METHOD_NAMES, dataDir: dir }, "main", [], 500_000);
    run.finish();
    assert.equal(run.status, "done", run.error?.en ?? "");
    assert.equal(run.state().result, 2);
    assert.ok(fs.existsSync(path.join(dir, "host", "state.json")));

    const keys = program(
      [
        { k: "act", id: "k1", op: "core/set", into: "r", args: { value: l({ b: 2, a: 1 }) } },
        { k: "ret", id: "k2", value: ex("core/keys", v("r")) },
      ],
      [],
      "List Text",
    );
    const kr = runOf(keys, "main");
    assert.deepEqual(kr.state().result, ["a", "b"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("host networking: whitelist, redirects and HTML reading", async () => {
  const { allowedBy } = await import("../src/kernel/net.ts");
  const { htmlLinks, htmlText, htmlTitle } = await import("../src/kernel/html.ts");
  assert.equal(allowedBy("https://example.com/a", ["example.com"]), true);
  assert.equal(allowedBy("https://sub.example.com/a", ["*.example.com"]), true);
  assert.equal(allowedBy("https://sub.example.com/a", ["example.com"]), false);
  assert.equal(allowedBy("http://127.0.0.1:8500/", ["127.0.0.1:8500"]), true);
  assert.equal(allowedBy("http://127.0.0.1:8501/", ["127.0.0.1:8500"]), false);
  assert.equal(allowedBy("http://user:pass@example.com/", ["example.com"]), false);
  assert.equal(htmlTitle("<title>A &amp; B</title>"), "A & B");
  assert.equal(htmlText("<p>Hello <b>world</b></p><script>x</script>").includes("Hello world"), true);
  assert.deepEqual(htmlLinks("http://x.test/a/", '<a href="/b">b</a><a href="http://x.test/c">c</a>'), ["http://x.test/b", "http://x.test/c"]);

  const blocked = program(
    [
      { k: "act", id: "n1", op: "net/get", into: "r", args: { url: l("http://127.0.0.1:1/"), allowed: l([]) } },
      { k: "ret", id: "n2", value: { op: "core/get", args: [{ var: "r" }, l("blocked"), l(false)] } },
    ],
    [],
    "Bool",
  );
  const br = runOf(blocked, "main");
  assert.equal(br.state().result, true);
  const refused = program(
    [
      { k: "act", id: "n1", op: "net/get", into: "r", args: { url: l("http://127.0.0.1:1/"), allowed: l(["127.0.0.1:1"]) } },
      { k: "ret", id: "n2", value: { op: "core/get", args: [{ var: "r" }, l("ok"), l(true)] } },
    ],
    [],
    "Bool",
  );
  const rr = runOf(refused, "main");
  assert.equal(rr.state().result, false);
});

test("checker: total over malformed input and negative rules W1/W3/W11", () => {
  const malformed: unknown[] = [
    null,
    { units: null },
    { format: "ordaxis/graph@1", id: "t", title: { en: "T" }, entry: "main", units: [] },
    { format: "ordaxis/graph@1", id: "t", title: { en: "T", zh: "T" }, entry: "main", units: [{ id: "main", title: { en: "m", zh: "m" }, params: null, result: "Unit", body: [] }] },
    { format: "ordaxis/graph@1", id: "t", title: { en: "T", zh: "T" }, entry: "main", units: [{ id: "main", title: { en: "m", zh: "m" }, params: [], result: "Unit", body: [{ k: "if", id: "q1", cond: { lit: true }, then: null, else: [] }] }] },
  ];
  for (const raw of malformed) {
    const c = checkProgram(raw);
    assert.equal(c.ok, false, "malformed input must be rejected with diagnostics");
    assert.ok(c.errors.length > 0, "malformed input must produce diagnostics");
  }
  const noTitle = program([{ k: "ret", id: "r1", value: l(null) }]);
  noTitle.title = { en: "Only English", zh: "" };
  assert.ok(checkProgram(noTitle).errors.some((e) => e.rule === "W1" && e.code === "E-PROGRAM-TITLE"));
  const empty = program([{ k: "act", id: "a1", op: "core/print", args: { value: l("x") } }]);
  assert.ok(checkProgram(empty).errors.some((e) => e.rule === "W5"));
  const blank = program([{ k: "act", id: "a1", op: "?", args: {}, blank: {} }, { k: "ret", id: "r1", value: l(null) }]);
  const bc = checkProgram(blank);
  assert.equal(bc.ok, true);
  assert.equal(bc.runnable, false);
  assert.ok(bc.drafts.some((d) => d.rule === "W11"));
});

test("values: heterogeneous list literals are rejected; json and html are exact and total", () => {
  const hetero = program([{ k: "ret", id: "r1", value: l([1, "a"]) }], [], "List Int");
  const hc = checkProgram(hetero);
  assert.equal(hc.ok, false);
  assert.ok(hc.errors.some((e) => e.rule === "W8" && e.code === "E-HETERO"));

  const exact = program([
    { k: "act", id: "a1", op: "core/set", into: "n", args: { value: { op: "json/parse", args: [l("9007199254740993")] } } },
    { k: "act", id: "a2", op: "core/set", into: "s", args: { value: { op: "json/stringify", args: [{ var: "n" }] } } },
    { k: "act", id: "a3", op: "core/set", into: "back", args: { value: { op: "json/parse", args: [{ var: "s" }] } } },
    { k: "act", id: "a4", op: "core/set", into: "ok", args: { value: { op: "core/eq", args: [{ var: "back" }, { lit: { $int: "9007199254740993" } }] } } },
    { k: "ret", id: "r1", value: { var: "ok" } },
  ], [], "Bool");
  assert.equal(runOf(exact, "main").state().result, true);
  const html = program([{ k: "ret", id: "r1", value: { op: "html/text", args: [l("<p>&#x99999999;&amp;</p>")] } }], [], "Text");
  const hr = runOf(html, "main");
  assert.equal(hr.status, "done");
  assert.equal(hr.state().result, "&");
});

test("self-model: compares complete lines, not only names", () => {
  const m = selfModel();
  const desc = ["x : signature A", "y : law B"];
  const same = runOf(m, "same", [desc, ["x : signature A", "y : law B"]]);
  assert.equal(same.state().result, true);
  const wrongLaw = runOf(m, "same", [desc, ["x : signature A", "y : law C"]]);
  assert.equal(wrongLaw.state().result, false);
  const wrongSig = runOf(m, "same", [desc, ["x : signature Z", "y : law B"]]);
  assert.equal(wrongSig.state().result, false);
  const wrongLen = runOf(m, "same", [desc, ["x : signature A"]]);
  assert.equal(wrongLen.state().result, false);
});

test("authoring: units, signatures, branches, calls and wrap-case from draft", async () => {
  const { applyOps } = await import("../src/kernel/patch.ts");
  let base = program([{ k: "ret", id: "r1", value: l(null) }]);
  const added = applyOps(base, [
    { op: "add-unit", unit: { id: "helper", title: { en: "Helper", zh: "助手" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [{ k: "ret", id: "h1", value: { var: "n" } }] } },
    { op: "set-params", unit: "helper", params: [{ name: "n", ty: "Int" }] },
    { op: "set-result", unit: "helper", result: "Int" },
    { op: "set-title", unit: "helper", title: { en: "Helper", zh: "助手过程" } },
    { op: "insert", unit: "main", after: null, block: { k: "call", id: "c1", unit: "helper", args: { n: { lit: 4 } } } },
    { op: "wrap", block: "c1", kind: "case", cond: { lit: 4 }, when: 4 },
    { op: "insert-into", owner: "c1.case", arm: "case-arm", when: 4, block: { k: "act", id: "p3", op: "core/print", args: { value: l("four") } } },
    { op: "insert-into", owner: "c1.case", arm: "case-else", block: { k: "act", id: "p4", op: "core/print", args: { value: l("other") } } },
    { op: "insert", unit: "main", after: "c1.case", block: { k: "if", id: "q1", cond: { lit: true }, then: [], else: [] } },
    { op: "insert-into", owner: "q1", arm: "then", block: { k: "act", id: "p1", op: "core/print", args: { value: l("yes") } } },
    { op: "insert-into", owner: "q1", arm: "else", block: { k: "act", id: "p2", op: "core/print", args: { value: l("no") } } },
  ]);
  const c = checkProgram(added.program);
  assert.equal(c.ok, true, c.errors.map((e) => e.rule + " " + e.en).join("; "));
  const addedEntry = applyOps(added.program, [{ op: "set-entry", unit: "helper" }]);
  assert.equal(addedEntry.program.entry, "helper");
  const removed = applyOps(addedEntry.program, [{ op: "remove-unit", unit: "main" }]);
  assert.equal(checkProgram(removed.program).ok, true);
});

test("api: resume refuses unsafe replay, budget finish honors larger budget, session validates lastRun", async () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    assert.throws(() => api.call("run.start", { id: "selfmod", seek: 10 }), /effects|replay/i);
    assert.throws(() => api.call("graph.create", { id: "badtitle", title: { en: "Only English" } }), /title/i);
    assert.throws(() => api.call("session.put", { lastRun: { program: "start", unit: "main", args: [], step: -1, status: "weird", hash: "x" } }), /lastRun/i);
    const pure = api.call("run.start", { id: "start", seek: 5 }) as { state: { steps: number } };
    assert.equal(pure.state.steps, 5);

    const loop = program([
      { k: "act", id: "a0", op: "core/set", into: "i", args: { value: { lit: 0 } } },
      { k: "loop", id: "lp", while: { op: "int/lt", args: [{ var: "i" }, { lit: 180000 }] }, body: [
        { k: "act", id: "a1", op: "core/set", into: "i", args: { value: { op: "int/add", args: [{ var: "i" }, { lit: 1 }] } } },
      ] },
      { k: "ret", id: "r1", value: { var: "i" } },
    ], [], "Int");
    api.call("graph.create", { id: "longloop", title: { en: "Long loop", zh: "长循环" } });
    const rec = store.mustGet("longloop");
    const committed = store.commit("longloop", { ...loop, id: "longloop", title: { en: "Long loop", zh: "长循环" } }, "agent", "install loop", { added: ["lp"], removed: [], changed: [], summary: "loop" });
    assert.ok(committed.record.hash !== rec.hash);
    const started = api.call("run.start", { id: "longloop", maxSteps: 100 }) as { run: string };
    const paused = api.call("run.step", { run: started.run, n: 101 }) as { state: { status: string; steps: number } };
    assert.equal(paused.state.status, "paused");
    const finished = api.call("run.finish", { run: started.run, maxSteps: 1_000_000 }) as { state: { status: string; steps: number } };
    assert.equal(finished.state.status, "done");
    assert.ok(finished.state.steps > 180000, "the larger requested budget must be honored");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("layout: nested user authoring shapes draw without overlaps or crossings", () => {
  const bodies: Block[][] = [
    [
      { k: "loop", id: "l1", while: { op: "int/gt", args: [{ var: "n" }, { lit: 0 }] }, body: [
        { k: "if", id: "q1", cond: { op: "int/lt", args: [{ var: "n" }, { lit: 5 }] }, then: [
          { k: "act", id: "a1", op: "core/print", args: { value: { var: "n" } } },
        ], else: [
          { k: "case", id: "s1", on: { var: "n" }, arms: [{ when: 0, body: [{ k: "act", id: "a2", op: "core/print", args: { value: l("zero") } }] }, { when: 1, body: [] }], else: [] },
        ] },
        { k: "act", id: "a3", op: "core/set", into: "n", args: { value: { op: "int/sub", args: [{ var: "n" }, { lit: 1 }] } } },
      ] },
      { k: "ret", id: "r1", value: l(null) },
    ],
    [
      { k: "if", id: "q2", cond: { op: "int/gt", args: [{ var: "n" }, { lit: 10 }] }, then: [
        { k: "if", id: "q3", cond: { op: "int/gt", args: [{ var: "n" }, { lit: 20 }] }, then: [{ k: "act", id: "a4", op: "core/print", args: { value: l("big") } }], else: [] },
      ], else: [
        { k: "loop", id: "l2", while: { op: "int/gt", args: [{ var: "n" }, { lit: 0 }] }, body: [{ k: "act", id: "a5", op: "core/set", into: "n", args: { value: { op: "int/sub", args: [{ var: "n" }, { lit: 1 }] } } }] },
      ] },
      { k: "ret", id: "r2", value: l(null) },
    ],
  ];
  for (const body of bodies) {
    const p = program(body, [{ name: "n", ty: "Int" }], "Unit");
    const c = checkProgram(p);
    assert.equal(c.ok, true, c.errors.map((e) => e.rule + " " + e.en).join("; "));
    const l = layout(p, "main", "en", 2);
    assert.deepEqual(drawingProblems(l), []);
  }
});

test("net: whitelist entries strip credentials/path/query and wildcard seeds its base", async () => {
  const { normalizeEntry, seedUrlFor } = await import("../src/kernel/net.ts");
  assert.equal(normalizeEntry("http://alice:secret@example.com/path"), "example.com");
  assert.equal(normalizeEntry("example.com?x=1#frag"), "example.com");
  assert.equal(normalizeEntry("HTTPS://Example.COM:8443/a"), "example.com:8443");
  assert.equal(normalizeEntry("http://"), "");
  assert.equal(normalizeEntry("*.wikipedia.org"), "*.wikipedia.org");
  assert.equal(seedUrlFor("*.wikipedia.org"), "https://wikipedia.org/");
  assert.equal(seedUrlFor("127.0.0.1:8500"), "http://127.0.0.1:8500/");
});

test("store: invalid human-edited seed revisions are preserved, not wiped", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-migrate-"));
  const seeds = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-seeds-"));
  try {
    const seedProgram: Program = {
      format: "ordaxis/graph@1",
      id: "demo",
      title: { en: "Demo", zh: "演示" },
      entry: "main",
      units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [], result: "Unit", body: [{ k: "ret", id: "r1", value: l(null) }] }],
    };
    fs.writeFileSync(path.join(seeds, "demo.ord.json"), JSON.stringify(seedProgram));
    const s = new Store(dir, seeds);
    s.init();
    // Simulate a human-edited head that is invalid under the current checker.
    const edited = JSON.parse(JSON.stringify(seedProgram)) as Program;
    edited.units[0] = { ...(edited.units[0] as Unit), result: "Mystery" };
    const pdir = path.join(dir, "programs", "demo");
    fs.writeFileSync(path.join(pdir, "head.json"), JSON.stringify(edited));
    fs.writeFileSync(path.join(pdir, "rev", "0002.json"), JSON.stringify(edited));
    fs.appendFileSync(path.join(pdir, "log.jsonl"), JSON.stringify({ rev: 2, hash: programHash(edited), time: "2026-01-01T00:00:00.000Z", author: "human", note: "custom", summary: "~r1" }) + "\n");
    const s2 = new Store(dir, seeds);
    s2.init();
    const after = s2.mustGet("demo");
    assert.equal(after.program.units[0]?.result, "Mystery", "human-edited invalid program must not be replaced");
    assert.equal(after.log.length, 2, "revision history must be preserved");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(seeds, { recursive: true, force: true });
  }
});

test("components: embed a program as a reusable component and call its units", async () => {
  const { applyOps } = await import("../src/kernel/patch.ts");
  const source: Program = {
    format: "ordaxis/graph@1",
    id: "mathlib",
    title: { en: "Math library", zh: "数学库" },
    entry: "double",
    units: [
      { id: "double", title: { en: "double", zh: "加倍" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [{ k: "ret", id: "d1", value: { op: "int/add", args: [{ var: "n" }, { var: "n" }] } }] },
    ],
  };
  let target = program([{ k: "ret", id: "r1", value: l(null) }]);
  const embedded = applyOps(target, [
    { op: "add-component", componentId: "math", title: { en: "Math", zh: "数学" }, program: source, sourceId: "mathlib" },
    { op: "insert", unit: "main", after: null, block: { k: "call", id: "c1", unit: "math--double", args: { n: { lit: 21 } }, into: "r" } },
    { op: "insert", unit: "main", after: "c1", block: { k: "act", id: "p1", op: "core/print", args: { value: { var: "r" } } } },
  ]);
  target = embedded.program;
  const c = checkProgram(target);
  assert.equal(c.ok, true, c.errors.map((e) => e.rule + " " + e.en).join("; "));
  assert.equal(target.components?.length, 1);
  assert.deepEqual(target.components?.[0]?.units, ["math--double"]);
  const run = runOf(target, "main");
  assert.equal(run.status, "done");
  assert.ok(run.state().output.map((o) => o.text).join("").includes("42"));
});

test("project package: export/import preserves revisions, runs, and rejects malformed packages", () => {
  const seedsDir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-pkg-seeds-"));
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-pkg-a-"));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-pkg-b-"));
  try {
    const mk = (id: string, msg: string): Program => ({
      format: "ordaxis/graph@1",
      id,
      title: { en: id, zh: id },
      entry: "main",
      units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [], result: "Unit", body: [
        { k: "act", id: "a1", op: "core/print", args: { value: { lit: msg } } },
        { k: "ret", id: "r1", value: { lit: null } },
      ] }],
    });
    fs.writeFileSync(path.join(seedsDir, "alpha.ord.json"), JSON.stringify(mk("alpha", "one")));
    fs.writeFileSync(path.join(seedsDir, "beta.ord.json"), JSON.stringify(mk("beta", "beta")));
    const a = new Store(dirA, seedsDir);
    a.init();
    a.patch("alpha", [{ op: "set-arg", block: "a1", arg: "value", expr: { lit: "two" } }], "human", "human edit");
    const pkg = a.exportProject({ title: { en: "Demo project", zh: "演示项目" } });
    assert.equal(pkg.format, "ordaxis/project@1");
    assert.equal(pkg.programs.length, 2);
    assert.equal(pkg.programs.find((p) => p.id === "alpha")?.revisions.length, 2);

    const b = new Store(dirB, seedsDir);
    const res = b.importProject(pkg, "skip");
    assert.deepEqual(res.imported.sort(), ["alpha", "beta"]);
    const alpha = b.mustGet("alpha");
    assert.equal(alpha.revision, 2);
    assert.equal(alpha.log[1]?.author, "human");
    assert.equal(alpha.log[1]?.note, "human edit");
    assert.ok(runOf(alpha.program, "main").state().output.map((o) => o.text).join("").includes("two"));
    assert.equal(b.projectInfo().title.en, "Demo project");

    // conflict modes
    const skip = b.importProject(pkg, "skip");
    assert.deepEqual(skip.skipped.sort(), ["alpha", "beta"]);
    const ren = b.importProject(pkg, "rename");
    assert.deepEqual(ren.renamed.sort(), ["alpha-2", "beta-2"]);
    assert.equal(b.mustGet("alpha-2").program.id, "alpha-2");

    // malformed package is rejected before writing
    const bad = JSON.parse(JSON.stringify(pkg)) as Record<string, unknown>;
    (bad.programs as { revisions: { program: { units: { result: string }[] } }[] }[])[0]!.revisions[0]!.program.units[0]!.result = "Mystery";
    assert.throws(() => b.importProject(bad, "replace"));
    assert.equal(b.mustGet("alpha").revision, 2);
    assert.throws(() => b.importProject({ format: "zip", programs: [] }, "skip"));
  } finally {
    fs.rmSync(seedsDir, { recursive: true, force: true });
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

test("operators: program-hash works and every registered operator executes", async () => {
  const { allOps, applyPure } = await import("../src/kernel/ops.ts");
  const { programHash } = await import("../src/kernel/ir.ts");
  // F02: sys/program-hash executes against the live program.
  const hp = program([
    { k: "act", id: "h1", op: "core/set", into: "h", args: { value: { op: "sys/program-hash", args: [] } } },
    { k: "ret", id: "h2", value: v("h") },
  ], [], "Text");
  const hr = runOf(hp, "main");
  assert.equal(hr.status, "done");
  assert.equal(hr.state().result, programHash(hp));

  // Smoke every registered operator with a valid value of each declared type.
  const sample = (ty: string): Value => {
    if (ty === "Int") return 1n;
    if (ty === "Bool") return true;
    if (ty === "Text") return "a";
    if (ty === "List Text") return ["a"] as Value[];
    if (ty.startsWith("List")) return [1n] as Value[];
    if (ty === "Record") return { k: 1n };
    if (ty === "Unit") return null;
    if (ty === "Any" || /^[a-z]$/.test(ty)) return 1n;
    return null;
  };
  for (const op of allOps()) {
    if (op.name === "sys/program-hash") continue;
    if (op.name === "core/assert") continue;
    if (op.kind === "pure") {
      const args = op.params.map((p) => {
        if (p.name === "index" || p.name === "start") return 0n;
        if (op.name === "core/get" && p.name === "record") return {} as Value;
        if (op.name === "core/set-key" && p.name === "record") return {} as Value;
        if (op.name === "core/merge" && p.name === "left") return {} as Value;
        if (op.name === "core/merge" && p.name === "right") return {} as Value;
        if (op.name === "core/keys" && p.name === "record") return {} as Value;
        if (op.name === "core/has" && p.name === "record") return {} as Value;
        if (op.name === "int/of-text") return "7" as Value;
        if (op.name === "json/parse") return "1" as Value;
        if (op.name === "net/allowed") return "http://example.com/" as Value;
        if (op.name === "net/allowed" && p.name === "allowed") return ["example.com"] as Value[];
        if (op.name.startsWith("net/") || op.name.startsWith("html/")) return "example.com" as Value;
        return sample(p.ty);
      });
      const ctx = {
        program: program([{ k: "ret", id: "p1", value: l(null) }]),
        unit: "main",
        revision: 1,
        live: { units: [], ops: [], rules: [], machine: [], methods: [], values: [], kinds: [], spec: [] },
      };
      const out = applyPure(op, args, ctx);
      assert.ok(out !== undefined || op.result === "Unit", `${op.name} executed`);
      continue;
    }
    // Effect operators: execute inside the real machine.
    const callArgs: Record<string, Expr> = {};
    for (const p of op.params) {
      if (op.name === "host/save" && p.name === "name") callArgs[p.name] = l("probe");
      else if (op.name === "host/load" && p.name === "name") callArgs[p.name] = l("probe");
      else if (op.name === "net/get" && p.name === "url") callArgs[p.name] = l("http://127.0.0.1:1/");
      else if (op.name === "net/get" && p.name === "allowed") callArgs[p.name] = l([]);
      else if (op.name === "core/assert" && p.name === "ok") callArgs[p.name] = l(true);
      else if (op.name === "core/assert" && p.name === "message") callArgs[p.name] = l("ok");
      else if (op.name === "sys/patch") callArgs[p.name] = l([]);
      else callArgs[p.name] = l(sample(p.ty));
    }
    const body: Block[] = [{ k: "act", id: "e1", op: op.name, args: callArgs, ...(op.name === "core/set" ? { into: "x" } : {}) }, { k: "ret", id: "e2", value: l(null) }];
    const ep = program(body);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-op-"));
    try {
      const r = new Run("op", ep, 1, {
        applyPatch: () => ({ program: ep, revision: 2, hash: programHash(ep), summary: "noop" }),
        methodNames: () => METHOD_NAMES,
        dataDir: dir,
      }, "main", [], 10000);
      r.finish();
      assert.equal(r.status, "done", `${op.name}: ${r.state().error?.en ?? ""}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("layout: sibling loops and fuzzed nested programs draw cleanly", () => {
  const sibling = program([
    {
      k: "if", id: "q", cond: { op: "int/gt", args: [v("n"), l(0)] },
      then: [{ k: "loop", id: "l1", while: { op: "int/gt", args: [v("n"), l(0)] }, body: [
        { k: "act", id: "a1", op: "core/set", into: "n", args: { value: { op: "int/sub", args: [v("n"), l(1)] } } },
      ] }],
      else: [{ k: "loop", id: "l2", while: { op: "int/lt", args: [v("n"), l(0)] }, body: [
        { k: "act", id: "a2", op: "core/set", into: "n", args: { value: { op: "int/add", args: [v("n"), l(1)] } } },
      ] }],
    },
    { k: "ret", id: "r", value: l(null) },
  ], [{ name: "n", ty: "Int" }], "Unit");
  assert.equal(checkProgram(sibling).ok, true);
  const sl = layout(sibling, "main", "en", 2);
  assert.deepEqual(drawingProblems(sl), []);
  assert.ok(!sl.nodes.find((n) => n.kind === "ret")?.ports.some((p) => p.name === "next"), "ret has no outgoing port");

  let seed = 987654321;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let count = 0;
  const id = (p: string): string => `${p}${++count}`;
  const gen = (depth: number, len: number): Block[] => {
    const out: Block[] = [];
    for (let i = 0; i < len; i++) {
      const r = rnd();
      if (depth <= 0 || r < 0.35) {
        out.push({ k: "act", id: id("a"), op: "core/set", into: "n", args: { value: { op: "int/add", args: [v("n"), l(1)] } } });
      } else if (r < 0.55) {
        out.push({ k: "if", id: id("q"), cond: { op: "int/lt", args: [v("n"), l(5)] }, then: gen(depth - 1, 1 + Math.floor(rnd() * 2)), else: gen(depth - 1, Math.floor(rnd() * 2)) });
      } else if (r < 0.75) {
        out.push({ k: "loop", id: id("lp"), while: { op: "int/gt", args: [v("n"), l(0)] }, body: gen(depth - 1, 1 + Math.floor(rnd() * 2)) });
      } else {
        const arms = [{ when: 0, body: gen(depth - 1, Math.floor(rnd() * 2)) }];
        out.push({ k: "case", id: id("s"), on: v("n"), arms, else: gen(depth - 1, Math.floor(rnd() * 2)) });
      }
    }
    return out;
  };
  for (let t = 0; t < 120; t++) {
    count = 0;
    const body = [...gen(2, 1 + Math.floor(rnd() * 2)), { k: "ret", id: "rr", value: l(null) } as Block];
    const p = program(body, [{ name: "n", ty: "Int" }], "Unit");
    assert.equal(checkProgram(p).ok, true);
    assert.deepEqual(drawingProblems(layout(p, "main", "en", 2)), [], `fuzz program ${t}`);
  }
});

test("machine: prototype-named variables and icon ids are ordinary names", () => {
  const p = program([
    { k: "act", id: "constructor", op: "core/set", into: "__proto__", args: { value: l("hello") } },
    { k: "ret", id: "toString", value: v("__proto__") },
  ], [], "Text");
  assert.equal(checkProgram(p).ok, true);
  const r = new Run("proto", p, 1, { applyPatch: () => { throw new Error("no patch"); }, methodNames: () => METHOD_NAMES }, "main", [], 1000);
  r.step(2);
  const vars = r.state().frames[0]?.vars as Record<string, unknown> | undefined;
  assert.equal(vars?.__proto__, "hello");
  r.finish();
  assert.equal(r.status, "done");
  assert.equal(r.state().result, "hello");
  const st = r.state();
  assert.equal(typeof st.counts.constructor, "number");
  assert.ok(Number.isFinite(st.counts.constructor));
});

test("checker: malformed case arms, unknown fields and dead code are rejected; hash agrees", async () => {
  const malformedArm: unknown = {
    format: "ordaxis/graph@1", id: "t", title: { en: "T", zh: "T" }, entry: "main",
    units: [{ id: "main", title: { en: "m", zh: "m" }, params: [{ name: "n", ty: "Int" }], result: "Unit", body: [
      { k: "case", id: "s1", on: { var: "n" }, arms: [{ when: 1, body: "not-an-array" }], else: [] },
      { k: "ret", id: "r1", value: { lit: null } },
    ] }],
  };
  assert.equal(checkProgram(malformedArm).ok, false);
  const missingWhen: unknown = {
    format: "ordaxis/graph@1", id: "t", title: { en: "T", zh: "T" }, entry: "main",
    units: [{ id: "main", title: { en: "m", zh: "m" }, params: [{ name: "n", ty: "Int" }], result: "Unit", body: [
      { k: "case", id: "s1", on: { var: "n" }, arms: [{ body: [] }], else: [] },
      { k: "ret", id: "r1", value: { lit: null } },
    ] }],
  };
  assert.equal(checkProgram(missingWhen).ok, false);

  const extra = { ...program([{ k: "ret", id: "r1", value: l(null) }]) } as Program & { junk?: number };
  extra.junk = 1;
  assert.equal(checkProgram(extra).ok, false);
  const valid = program([{ k: "act", id: "a1", op: "core/set", into: "i", args: { value: { op: "int/add", args: [l(1), l(2)] } } }, { k: "ret", id: "r1", value: v("i") }], [], "Int");
  const vc = checkProgram(valid);
  assert.equal(vc.ok, true);
  assert.equal(vc.hash, programHash(valid));

  const dead = program([
    { k: "if", id: "q", cond: l(true), then: [{ k: "ret", id: "r1", value: l(1) }], else: [{ k: "ret", id: "r2", value: l(2) }] },
    { k: "act", id: "p1", op: "core/print", args: { value: l("unreachable") } },
    { k: "ret", id: "r3", value: l(3) },
  ], [], "Int");
  const dc = checkProgram(dead);
  assert.equal(dc.ok, false);
  assert.ok(dc.errors.some((e) => e.rule === "W4"));

  // F13: canonical JSON stringify is independent of key insertion order.
  const order = program([
    { k: "act", id: "a1", op: "core/set", into: "r1", args: { value: l({ b: 1, a: 2 }) } },
    { k: "act", id: "a2", op: "core/set", into: "r2", args: { value: l({ a: 2, b: 1 }) } },
    { k: "ret", id: "r", value: { op: "core/eq", args: [{ op: "json/stringify", args: [v("r1")] }, { op: "json/stringify", args: [v("r2")] }] } },
  ], [], "Bool");
  assert.equal(runOf(order, "main").state().result, true);
});

test("patch decoding and validation: null prepend, scoping, rename collision, remove-component, E-PATCH", async () => {
  const { applyOps, decodePatchValue } = await import("../src/kernel/patch.ts");
  const base = seed("start");
  const decoded = decodePatchValue([
    ["insert-after", null, "np1", "main", "core/print", null, [["value", ["lit", "prepended"]]]],
  ]);
  assert.equal(decoded[0]?.op, "insert");
  if (decoded[0]?.op === "insert") assert.equal(decoded[0].after, null);
  const recDecoded = decodePatchValue([
    { op: "insert-after", block: null, id: "np2", unit: "main", opName: "core/print", into: null, args: { value: { lit: "r" } } },
  ]);
  assert.equal(recDecoded[0]?.op, "insert");

  const sumId = base.units.find((u) => u.id === "sum")?.body[0]?.id as string;
  assert.throws(() => applyOps(base, [
    { op: "insert", unit: "main", after: sumId, block: { k: "act", id: "wrong1", op: "core/print", args: { value: l("x") } } },
  ]), /belongs to unit/);

  assert.throws(() => applyOps(base, [
    { op: "rename-var", unit: "main", from: "n", to: "total" },
  ]), /already exists|no such name/);

  assert.throws(() => applyOps(base, [
    { op: "set-lit-at", block: "s3", arg: "value", path: [9], value: 1 },
  ]), /out of range|invalid|no argument|path/);

  // A malformed in-graph patch is a controlled E-PATCH fault, not E-INTERNAL.
  const patchProgram = program([
    { k: "act", id: "p1", op: "sys/patch", args: { ops: l("not-a-list") } },
    { k: "ret", id: "p2", value: l(null) },
  ]);
  const pr = new Run("p", patchProgram, 1, {
    applyPatch: () => { throw new Error("should not be called"); },
    methodNames: () => METHOD_NAMES,
  }, "main", [], 1000);
  pr.finish();
  assert.equal(pr.status, "error");
  assert.equal(pr.state().error?.code, "E-PATCH");

  // Components can be removed cleanly.
  const source: Program = {
    format: "ordaxis/graph@1", id: "mathlib", title: { en: "Math", zh: "数学" }, entry: "double",
    units: [{ id: "double", title: { en: "double", zh: "加倍" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [{ k: "ret", id: "d1", value: { var: "n" } }] }],
  };
  const withComp = applyOps(program([{ k: "ret", id: "r1", value: l(null) }]), [
    { op: "add-component", componentId: "math", program: source },
    { op: "insert", unit: "main", after: null, block: { k: "call", id: "c1", unit: "math--double", args: { n: l(1) }, into: "r" } },
  ]).program;
  assert.equal(withComp.components?.length, 1);
  const cleaned = applyOps(withComp, [
    { op: "delete", block: "c1" },
    { op: "remove-component", componentId: "math" },
  ]).program;
  assert.equal(cleaned.components, undefined);
  assert.equal(unitById(cleaned, "math--double"), undefined);
});

test("api: entry arguments, invalid ids, drafts/history, session sanitization, optimizer", async () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    // F11/F18: arguments and units are validated before a run exists.
    api.call("graph.create", { id: "arg-unit", title: { en: "Args", zh: "参数" } });
    store.commit("arg-unit", {
      format: "ordaxis/graph@1", id: "arg-unit", title: { en: "Args", zh: "参数" }, entry: "main",
      units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [{ k: "ret", id: "r1", value: { var: "n" } }] }],
    }, "human", "args unit");
    assert.throws(() => api.call("run.start", { id: "arg-unit", args: ["not-int"] }), /E-ARGS|Int|argument/i);
    assert.throws(() => api.call("run.start", { id: "arg-unit", args: [1, 2] }), /expects 1|E-ARGS/i);
    assert.throws(() => api.call("run.start", { id: "arg-unit", unit: "missing", args: [1] }), /no such unit/i);
    assert.throws(() => api.call("run.start", { id: "arg-unit", args: [1], maxSteps: -4 }), /maxSteps|between/i);
    assert.throws(() => api.call("run.start", { id: "arg-unit", args: [1], seek: Number.NaN }), /seek|integer|finite/i);
    assert.throws(() => api.call("graph.view", { id: "bad id!" }), /invalid program id/i);
    assert.throws(() => api.call("graph.view", { id: "not-there" }), /no such program/i);

    // F18: drafts are not duplicated in errors; full history is returned.
    const read = api.call("graph.read", { id: "lesson-sum", lang: "en" }) as { check: { errors: { severity: string }[]; drafts: { severity: string }[] } };
    assert.equal(read.check.errors.length, 0);
    assert.ok(read.check.drafts.length > 0);
    for (let i = 0; i < 22; i++) {
      store.patch("arg-unit", [{ op: "set-title", unit: "main", title: { en: "Args " + i, zh: "参数" } }], "human", "h" + i);
    }
    const hist = api.call("graph.read", { id: "arg-unit" }) as { history: { rev: number }[] };
    assert.ok(hist.history.length >= 23);

    // F08: reserved id is rejected on create and import.
    assert.throws(() => api.call("graph.create", { id: "system", title: { en: "X", zh: "X" } }), /reserved/i);
    const pkg = store.exportProject({ ids: ["start"] });
    const badPkg = JSON.parse(JSON.stringify(pkg)) as { programs: { id: string; revisions: { program: { id: string } }[] }[] };
    badPkg.programs[0]!.id = "system";
    for (const rv of badPkg.programs[0]!.revisions) rv.program.id = "system";
    assert.throws(() => api.call("project.import", { package: badPkg, conflict: "replace" }), /reserved|import/i);
    const listed = api.call("graph.list") as { id: string; derived?: boolean }[];
    assert.equal(listed.filter((p) => p.id === "system").length, 1);
    assert.equal(listed.find((p) => p.id === "system")?.derived, true);

    // F18: session validation and gentle flag round-trip.
    const s = api.call("session.put", { gentle: true, depth: 2, lang: "zh", note: "calm" }) as { gentle: boolean; depth: number };
    assert.equal(s.gentle, true);
    assert.equal((api.call("session.get") as { gentle: boolean }).gentle, true);
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ program: "bad id!", depth: 99, lang: "fr", note: 5, lastRun: { step: -1 } }));
    const clean = api.call("session.get") as { program: string | null; depth: number; lang: string; note: string; lastRun: unknown };
    assert.equal(clean.program, null);
    assert.equal(clean.depth, 1);
    assert.equal(clean.lang, "en");
    assert.equal(clean.note, "");
    assert.equal(clean.lastRun, null);

    // F12: traceable optimization folds constants and leaves faults in place.
    api.call("graph.create", { id: "opt-unit", title: { en: "Opt", zh: "优化" } });
    store.commit("opt-unit", {
      format: "ordaxis/graph@1", id: "opt-unit", title: { en: "Opt", zh: "优化" }, entry: "main",
      units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [], result: "Int", body: [{ k: "ret", id: "r1", value: { op: "int/mul", args: [{ op: "int/add", args: [l(2), l(3)] }, l(4)] } }] }],
    }, "human", "opt unit");
    const o = api.call("graph.optimize", { id: "opt-unit" }) as { changed: boolean; steps: { op: string; law: string }[]; program: Program };
    assert.equal(o.changed, true);
    assert.equal(o.steps.length, 2);
    assert.equal(runOf(o.program, "main").state().result, 20);
    store.commit("opt-unit", {
      format: "ordaxis/graph@1", id: "opt-unit", title: { en: "Opt", zh: "优化" }, entry: "main",
      units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [], result: "Int", body: [{ k: "ret", id: "r1", value: { op: "int/div", args: [l(1), l(0)] } }] }],
    }, "human", "fault expr");
    const of = api.call("graph.optimize", { id: "opt-unit" }) as { changed: boolean; steps: unknown[] };
    assert.equal(of.changed, false);
    assert.equal(of.steps.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("machine: resource budgets stop huge values and count output in bytes", () => {
  const pow = program([
    { k: "act", id: "a1", op: "core/set", into: "x", args: { value: { op: "int/pow", args: [l(1000000000000), l(100000)] } } },
    { k: "ret", id: "r1", value: v("x") },
  ], [], "Int");
  const pr = runOf(pow, "main");
  assert.equal(pr.status, "error");
  assert.equal(pr.state().error?.code, "E-BUDGET");

  const many = "界".repeat(70000); // 70k UTF-16 units, 210k UTF-8 bytes
  const out = program([
    { k: "act", id: "a1", op: "core/print", args: { value: l(many) } },
    { k: "ret", id: "r1", value: l(null) },
  ]);
  const or = runOf(out, "main");
  assert.equal(or.status, "error");
  assert.equal(or.state().error?.code, "E-OUTPUT");

  const big = program([
    { k: "act", id: "a1", op: "core/set", into: "xs", args: { value: l([1]) } },
    { k: "loop", id: "lp", while: { op: "int/lt", args: [v("i"), l(40000)] }, body: [
      { k: "act", id: "a2", op: "core/set", into: "xs", args: { value: { op: "list/concat", args: [v("xs"), v("xs")] } } },
      { k: "act", id: "a3", op: "core/set", into: "i", args: { value: { op: "int/add", args: [v("i"), l(1)] } } },
    ] },
    { k: "ret", id: "r1", value: l(null) },
  ]);
  // start i = 0 before the loop
  (big.units[0] as Unit).body.unshift({ k: "act", id: "a0", op: "core/set", into: "i", args: { value: l(0) } });
  const br = runOf(big, "main", [], 200000);
  assert.equal(br.status, "error");
  assert.equal(br.state().error?.code, "E-BUDGET");
});

test("store: imported seed-authored work is protected from seed upgrade and replace is atomic", () => {
  const seeds = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-seed2-"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-store2-"));
  try {
    const seedP: Program = {
      format: "ordaxis/graph@1", id: "demo", title: { en: "Demo", zh: "演示" }, entry: "main",
      units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [], result: "Unit", body: [{ k: "ret", id: "r1", value: l(null) }] }],
    };
    fs.writeFileSync(path.join(seeds, "demo.ord.json"), JSON.stringify(seedP));
    const s = new Store(dir, seeds);
    s.init();
    const importedP = cloneProgram(seedP);
    importedP.title = { en: "Imported copy", zh: "导入副本" };
    const pkg = {
      format: "ordaxis/project@1", id: "p", title: { en: "P", zh: "P" }, version: "5.4.2", exportedAt: "",
      assets: [],
      programs: [{ id: "demo", title: importedP.title, revisions: [{ rev: 1, hash: programHash(importedP), time: "2026-01-01T00:00:00.000Z", author: "seed", note: "imported", summary: "imported", program: importedP }] }],
    };
    s.importProject(pkg, "replace");
    assert.equal(s.mustGet("demo").program.title.en, "Imported copy");
    // Restarting with the bundled seed must not clobber the imported copy.
    const s2 = new Store(dir, seeds);
    s2.init();
    assert.equal(s2.mustGet("demo").program.title.en, "Imported copy");
    assert.equal(s2.mustGet("demo").log[0]?.note, "imported");
  } finally {
    fs.rmSync(seeds, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("overview: missing call targets are visible and the L0 map is well formed", async () => {
  const { overview } = await import("../src/kernel/layout.ts");
  const p = program([
    { k: "call", id: "c1", unit: "ghost", args: {} },
    { k: "ret", id: "r1", value: l(null) },
  ]);
  const o = overview(p, "en");
  assert.ok(o.units.some((u) => u.id === "ghost" && u.missing === true));
  assert.ok(o.edges.some((e) => e.to === "ghost" && e.missing === true));
});

test("machine: idle time between step calls is not charged to the active-time budget", () => {
  const loopProgram = program([
    { k: "act", id: "z1", op: "core/set", into: "i", args: { value: { lit: 0 } } },
    { k: "loop", id: "lp", while: { op: "int/lt", args: [v("i"), { lit: 5000 }] }, body: [
      { k: "act", id: "z2", op: "core/set", into: "i", args: { value: { op: "int/add", args: [v("i"), { lit: 1 }] } } },
    ] },
    { k: "ret", id: "zr", value: v("i") },
  ], [], "Int");
  const originalNow = Date.now;
  let clock = 1_000_000;
  Date.now = () => clock;
  try {
    const r = new Run("idle", loopProgram, 1, { applyPatch: () => { throw new Error("no patch"); }, methodNames: () => METHOD_NAMES }, "main", [], 200_000);
    r.step(100);
    assert.notEqual(r.status, "error");
    clock += 61_000; // the user leaves for 61 seconds
    r.step(1200);
    assert.notEqual(r.status, "error", `idle time must not trigger E-BUDGET: ${r.state().error?.en ?? ""}`);
    assert.notEqual(r.state().error?.code, "E-BUDGET");
    r.finish();
    assert.equal(r.status, "done");
    assert.equal(r.state().result, 5000);
  } finally {
    Date.now = originalNow;
  }
});

test("refactoring: project-wide rename, search, diff, duplicate/move and component resync", async () => {
  const { applyOps } = await import("../src/kernel/patch.ts");
  const base = program([
    { k: "act", id: "a1", op: "core/set", into: "x", args: { value: { lit: 2 } } },
    { k: "act", id: "a2", op: "core/print", args: { value: v("x") } },
    { k: "call", id: "c1", unit: "helper", args: { n: v("x") }, into: "x" },
    { k: "ret", id: "r1", value: v("x") },
  ], [{ name: "n", ty: "Int" }], "Int");
  base.units.push({ id: "helper", title: { en: "helper", zh: "助手" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [{ k: "ret", id: "h1", value: { op: "int/add", args: [v("n"), { lit: 1 }] } }] });

  const renamedUnit = applyOps(base, [{ op: "rename-unit", from: "helper", to: "compute" }]);
  assert.equal(checkProgram(renamedUnit.program).ok, true);
  assert.equal(unitById(renamedUnit.program, "compute")?.id, "compute");
  const call = renamedUnit.program.units[0]?.body.find((b) => b.k === "call") as Block | undefined;
  assert.equal(call?.k === "call" ? call.unit : "", "compute");

  const varRenamed = applyOps(base, [{ op: "rename-var-all", from: "n", to: "value" }]);
  assert.equal(checkProgram(varRenamed.program).ok, true);
  const helper = unitById(varRenamed.program, "helper");
  assert.equal(helper?.params[0]?.name, "value");
  const varcall = varRenamed.program.units[0]?.body.find((b) => b.k === "call");
  assert.ok(varcall && varcall.k === "call" && "value" in varcall.args && !("n" in varcall.args));

  const duplicated = applyOps(base, [{ op: "duplicate", block: "a1", newId: "a1-copy" }]);
  assert.equal(checkProgram(duplicated.program).ok, true);
  assert.ok(duplicated.program.units[0]?.body.some((b) => b.id === "a1-copy"));
  const moved = applyOps(duplicated.program, [{ op: "move-block", block: "a1-copy", unit: "helper", after: null }]);
  assert.equal(checkProgram(moved.program).ok, true);
  assert.equal(unitById(moved.program, "helper")?.body[0]?.id, "a1-copy");

  // Component resync updates embedded units from an edited source.
  const source: Program = {
    format: "ordaxis/graph@1", id: "mathlib", title: { en: "Math", zh: "数学" }, entry: "double",
    units: [{ id: "double", title: { en: "double", zh: "加倍" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [{ k: "ret", id: "d1", value: { op: "int/add", args: [v("n"), v("n")] } }] }],
  };
  let host = applyOps(program([{ k: "ret", id: "mr", value: l(null) }]), [
    { op: "add-component", componentId: "math", program: source },
    { op: "insert", unit: "main", after: null, block: { k: "call", id: "mc1", unit: "math--double", args: { n: l(4) }, into: "r" } },
    { op: "insert", unit: "main", after: "mc1", block: { k: "act", id: "mp1", op: "core/print", args: { value: v("r") } } },
  ]).program;
  assert.equal(runOf(host, "main").state().output.map((o) => o.text).join("").includes("8"), true);
  const source2 = cloneProgram(source);
  (source2.units[0] as Unit).body[0] = { k: "ret", id: "d1", value: { op: "int/mul", args: [v("n"), { lit: 3 }] } };
  host = applyOps(host, [{ op: "update-component", componentId: "math", program: source2, sourceId: "mathlib", sourceRevision: 2 }]).program;
  assert.equal(checkProgram(host).ok, true);
  assert.equal(runOf(host, "main").state().output.map((o) => o.text).join("").includes("12"), true);

  // API: project search, refactor preview/apply, diff and rename.
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    api.call("graph.create", { id: "ref-alpha", title: { en: "Alpha refactor", zh: "重构甲" } });
    store.commit("ref-alpha", { ...cloneProgram(renamedUnit.program), id: "ref-alpha", title: { en: "Alpha refactor", zh: "重构甲" } }, "human", "seed refactor program", { added: ["helper"], removed: [], changed: [], summary: "init" });
    const hits = api.call("project.search", { query: "compute" }) as { hits: { program: string; unit: string; block: string | null }[] };
    assert.ok(hits.hits.some((h) => h.program === "ref-alpha"));
    const preview = api.call("project.refactor", { kind: "rename-unit", from: "compute", to: "step", apply: false, programs: ["ref-alpha"] }) as { applied: boolean; changes: { id: string; diff: { changed: string[] } }[] };
    assert.equal(preview.applied, false);
    assert.equal(preview.changes.length, 1);
    assert.equal(unitById(store.mustGet("ref-alpha").program, "compute")?.id, "compute");
    const applied = api.call("project.refactor", { kind: "rename-unit", from: "compute", to: "step", apply: true, programs: ["ref-alpha"] }) as { applied: boolean; changes: { id: string; revision?: number }[] };
    assert.equal(applied.applied, true);
    assert.ok(applied.changes[0]?.revision);
    assert.equal(unitById(store.mustGet("ref-alpha").program, "step")?.id, "step");
    const diff = api.call("graph.diff", { id: "ref-alpha", from: 1, to: 2 }) as { summary: string; units: { added: string[] } };
    assert.ok(diff.units.added.includes("compute"));
    const renamed = api.call("graph.rename", { id: "ref-alpha", newId: "ref-beta", title: { en: "Beta", zh: "重构乙" } }) as { id: string; revision: number };
    assert.equal(renamed.id, "ref-beta");
    assert.equal(store.get("ref-alpha"), undefined);
    const beta = store.mustGet("ref-beta");
    assert.equal(beta.program.id, "ref-beta");
    assert.equal(beta.program.title.en, "Beta");
    assert.ok(beta.log.length >= 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("scale: 1000-icon layout and 1000-unit overview stay fast and compact", async () => {
  const { overview } = await import("../src/kernel/layout.ts");
  const body: Block[] = [];
  for (let i = 0; i < 1000; i++) body.push({ k: "act", id: "s" + i, op: "core/print", args: { value: l(i) } });
  body.push({ k: "ret", id: "sr", value: l(null) });
  const big = program(body);
  const t0 = Date.now();
  const lay = layout(big, "main", "en", 2);
  const layoutMs = Date.now() - t0;
  assert.equal(lay.nodes.length, 1002);
  assert.equal(lay.warnings.length, 0);
  assert.ok(layoutMs < 1500, `1000-icon layout took ${layoutMs}ms`);

  const units: Unit[] = [];
  for (let i = 0; i < 1000; i++) {
    units.push({ id: "u" + i, title: { en: "U" + i, zh: "U" + i }, params: [], result: "Unit", body: [{ k: "ret", id: "r" + i, value: l(null) }] });
  }
  const many: Program = { format: "ordaxis/graph@1", id: "many", title: { en: "Many", zh: "多" }, entry: "u0", units };
  const ot0 = Date.now();
  const ov = overview(many, "en");
  const overviewMs = Date.now() - ot0;
  assert.equal(ov.units.length, 1000);
  assert.ok(ov.width <= 4000, `overview width ${ov.width}`);
  assert.ok(overviewMs < 1500, `1000-unit overview took ${overviewMs}ms`);
});

test("store: inter-process lock, cache revalidation and stale-write protection", async () => {
  const { spawnSync } = await import("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-xproc-"));
  const a = new Store(dir, GRAPHS);
  a.init();
  try {
    const b = new Store(dir, GRAPHS);
    b.init();
    const primed = a.get("start");
    if (!primed) throw new Error("primed record missing");
    assert.equal(primed.revision, 1);
    // A separate process commits a revision while A's cache is warm.
    const childCode = `
      import { Store } from ${JSON.stringify("file://" + path.join(ROOT, "src/kernel/store.ts"))};
      const s = new Store(${JSON.stringify(dir)}, ${JSON.stringify(GRAPHS)});
      s.init();
      s.patch("start", [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "child1", op: "core/print", args: { value: { lit: "from child" } } } }], "agent", "child edit");
    `;
    const child = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", childCode], { encoding: "utf8" });
    assert.equal(child.status, 0, child.stderr);
    const afterChild = a.get("start");
    if (!afterChild) throw new Error("afterChild record missing");
    assert.equal(afterChild.revision, 2);
    assert.ok(afterChild.log.some((l) => l.note === "child edit"));
    // A fresh process commits while A's cache still holds rev 1: A's stale commit is rejected.
    const child2 = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", childCode.replace("child1", "child2").replace("from child", "second child").replace("child edit", "second child edit")], { encoding: "utf8" });
    assert.equal(child2.status, 0, child2.stderr);
    const staleProgram = cloneProgram(primed.program);
    staleProgram.title = { en: "Stale overwrite", zh: "过期覆盖" };
    assert.throws(() => a.commit("start", staleProgram, "human", "stale A"), /stale revision/);
    // A patch re-reads disk inside the lock and preserves both external revisions.
    a.patch("start", [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "local1", op: "core/print", args: { value: l("from A") } } }], "human", "A edit");
    const fresh = new Store(dir, GRAPHS).get("start");
    if (!fresh) throw new Error("fresh record missing");
    assert.ok(fresh.revision >= 4);
    const notes = fresh.log.map((l) => l.note);
    assert.ok(notes.includes("child edit"));
    assert.ok(notes.includes("second child edit"));
    assert.ok(notes.includes("A edit"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("immutability: returned graph cannot corrupt store or cached layout", async () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    const read1 = api.call("graph.read", { id: "start" }) as { program: Program; hash: string };
    const oldTitle = read1.program.title.en;
    read1.program.title = { en: "HACKED", zh: "HACKED" };
    const firstUnit = read1.program.units[0] as Unit;
    firstUnit.title = { en: "HACKED UNIT", zh: "HACKED UNIT" };
    const read2 = api.call("graph.read", { id: "start" }) as { program: Program; hash: string };
    assert.equal(read2.program.title.en, oldTitle);
    assert.notEqual(read2.hash, "HACKED");
    const v1 = api.call("graph.view", { id: "start", depth: 2, lang: "en" }) as {
      laidOut: { nodes: { title: string }[]; edges: { label: string }[] };
      units: { title: { en: string } }[];
      icons: Record<string, { detail: string }>;
      diagnostics: { message: string }[];
    };
    assert.ok(v1.laidOut.nodes.every((n) => !n.title.includes("HACKED")));
    const nodeTitle = v1.laidOut.nodes[0]?.title ?? "";
    const unitTitle = v1.units[0]?.title.en ?? "";
    const edgeLabel = v1.laidOut.edges[0]?.label ?? "";
    v1.laidOut.nodes[0]!.title = "POISONED";
    v1.laidOut.edges[0]!.label = "POISONED EDGE";
    v1.units[0]!.title.en = "POISONED UNIT";
    for (const icon of Object.values(v1.icons)) icon.detail = "POISONED";
    if (v1.diagnostics[0]) v1.diagnostics[0].message = "POISONED DIAG";
    const v2 = api.call("graph.view", { id: "start", depth: 2, lang: "en" }) as typeof v1;
    assert.equal(v2.laidOut.nodes[0]?.title, nodeTitle);
    assert.equal(v2.laidOut.edges[0]?.label, edgeLabel);
    assert.equal(v2.units[0]?.title.en, unitTitle);
    assert.ok(Object.values(v2.icons).every((i) => i.detail !== "POISONED"));
    assert.ok(v2.diagnostics.every((d) => d.message !== "POISONED DIAG"));
    const readCheck = api.call("graph.read", { id: "start", lang: "en" }) as { check: { units: { title?: { en?: string }; id: string }[] } };
    if (readCheck.check.units[0]) (readCheck.check.units[0] as { id: string }).id = "POISONED";
    const readCheck2 = api.call("graph.read", { id: "start", lang: "en" }) as typeof readCheck;
    assert.notEqual(readCheck2.check.units[0]?.id, "POISONED");
    const lay1 = api.call("graph.layout", { id: "start", unit: "main", depth: 2, lang: "en" }) as { layout: { nodes: { title: string }[] } };
    const layTitle = lay1.layout.nodes[0]?.title ?? "";
    lay1.layout.nodes[0]!.title = "POISONED LAYOUT";
    const lay2 = api.call("graph.layout", { id: "start", unit: "main", depth: 2, lang: "en" }) as typeof lay1;
    assert.equal(lay2.layout.nodes[0]?.title, layTitle);
    // Direct layout mutation must not hit a stale cache entry.
    const p = seed("start");
    const l1 = layout(p, "main", "en", 1);
    const l1Title = l1.nodes[0]?.title ?? "";
    l1.nodes[0]!.title = "POISONED DIRECT LAYOUT";
    assert.equal(layout(p, "main", "en", 1).nodes[0]?.title, l1Title);
    (p.units[0] as Unit).title = { en: "CHANGED TITLE", zh: "改标题" };
    const l2 = layout(p, "main", "en", 1);
    assert.ok(l1 !== l2);
    assert.equal(l2.title.en, "CHANGED TITLE");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("session: theme persists, validates and sanitizes to the Minimal default", () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    const initial = api.call("session.get") as { theme: string };
    assert.equal(initial.theme, "minimal");
    const saved = api.call("session.put", { theme: "dark" }) as { theme: string };
    assert.equal(saved.theme, "dark");
    assert.equal((api.call("session.get") as { theme: string }).theme, "dark");
    api.call("session.put", { theme: "contrast" });
    assert.equal((api.call("session.get") as { theme: string }).theme, "contrast");
    assert.throws(() => api.call("session.put", { theme: "neon" }), /theme/i);
    const sessionFile = path.join(dir, "session.json");
    const raw = JSON.parse(fs.readFileSync(sessionFile, "utf8")) as Record<string, unknown>;
    raw.theme = "bogus";
    fs.writeFileSync(sessionFile, JSON.stringify(raw));
    assert.equal((api.call("session.get") as { theme: string }).theme, "minimal");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("delete: confirmed deletion clears revisions/session; reserved refused; trash keeps a copy", async () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    api.call("graph.create", { id: "delme", title: { en: "Delete me", zh: "删除我" } });
    api.call("graph.patch", { id: "delme", ops: [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "d1", op: "core/print", args: { value: l("x") } } }] });
    const hash = store.mustGet("delme").hash;
    assert.throws(() => api.call("graph.delete", { id: "delme" }), /confirm/i);
    assert.throws(() => api.call("graph.delete", { id: "system", confirm: true }), /reserved/i);
    assert.ok(store.get("delme"));
    api.call("session.put", { program: "delme", unit: "main", depth: 2, note: "private note", lastRun: { program: "delme", unit: "main", args: [], step: 1, status: "paused", hash, replayable: true } });
    const res = api.call("graph.delete", { id: "delme", confirm: true }) as { deleted: string; trashed: string | null; sessionCleared: boolean };
    assert.equal(res.deleted, "delme");
    assert.equal(res.trashed, null);
    assert.equal(res.sessionCleared, true);
    assert.equal(store.get("delme"), undefined);
    assert.equal(fs.existsSync(store.programDir("delme")), false);
    const sess = api.call("session.get") as { program: string | null; unit: string | null; lastRun: unknown; note: string };
    assert.equal(sess.program, null);
    assert.equal(sess.unit, null);
    assert.equal(sess.lastRun, null);
    assert.equal(sess.note, "");
    api.call("graph.create", { id: "keepme", title: { en: "Keep me", zh: "保留我" } });
    const tr = api.call("graph.delete", { id: "keepme", confirm: true, trash: true }) as { trashed: string | null; recoverable: boolean };
    assert.equal(tr.recoverable, true);
    assert.ok(tr.trashed && fs.existsSync(tr.trashed));
    assert.equal(store.get("keepme"), undefined);
    const tools = mcpHandle(api, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) as { result: { tools: { name: string }[] } };
    assert.ok(tools.result.tools.some((t) => t.name === "graph_delete"));
    assert.throws(() => api.call("graph.delete", { id: "missing", confirm: true }), /no such program/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("store: owner-liveness lock reclaim, journal rollback and locked head repair", async () => {
  const { store, dir } = tempStore();
  try {
    // A fresh lock left by a dead PID is reclaimed immediately (no age-only theft).
    fs.mkdirSync(path.join(dir, ".lock"));
    fs.writeFileSync(path.join(dir, ".lock", "owner.json"), JSON.stringify({ pid: 2147483647, token: "dead", started: Date.now() }));
    store.patch("start", [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "lk1", op: "core/print", args: { value: l("after lock") } } }], "human", "after dead lock");
    assert.equal(store.get("start")?.log.at(-1)?.note, "after dead lock");
    assert.equal(fs.existsSync(path.join(dir, ".lock")), false);

    // Simulate a crash after a multi-program swap: journal rollback restores dirs and files.
    const oldHash = store.get("start")?.hash;
    const staging = path.join(dir, "staging");
    fs.mkdirSync(staging, { recursive: true });
    const backup = path.join(staging, "start-old-x");
    fs.renameSync(store.programDir("start"), backup);
    fs.mkdirSync(store.programDir("start"), { recursive: true });
    fs.mkdirSync(path.join(staging, "start-stage-x"), { recursive: true });
    fs.mkdirSync(path.join(dir, "host"), { recursive: true });
    fs.writeFileSync(path.join(dir, "host", "board.json"), "{\"bad\":true}\n");
    fs.writeFileSync(path.join(staging, "asset-old-x"), "{\"old\":true}\n");
    fs.writeFileSync(path.join(staging, "asset-tmp-x"), "{\"new\":true}\n");
    fs.writeFileSync(path.join(staging, "journal.json"), JSON.stringify([
      { kind: "dir", oldDir: "programs/start", stageDir: "staging/start-stage-x", backupDir: "staging/start-old-x", hadOld: true },
      { kind: "file", dest: "host/board.json", tmp: "staging/asset-tmp-x", backup: "staging/asset-old-x", hadOld: true },
    ]));
    const recovered = new Store(dir, GRAPHS);
    recovered.init();
    assert.equal(recovered.get("start")?.hash, oldHash);
    assert.equal(fs.readFileSync(path.join(dir, "host", "board.json"), "utf8"), "{\"old\":true}\n");
    assert.equal(fs.existsSync(path.join(staging, "journal.json")), false);

    // Async lock wait keeps timers running while another process holds the lock.
    const { spawn } = await import("node:child_process");
    const childCode = `
      import fs from "node:fs"; import path from "node:path";
      const dir = ${JSON.stringify(dir)};
      const lock = path.join(dir, ".lock");
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, "owner.json"), JSON.stringify({ pid: process.pid, token: "child", started: Date.now() }));
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 260);
      fs.rmSync(lock, { recursive: true, force: true });
    `;
    const holder = spawn(process.execPath, ["--no-warnings", "--input-type=module", "-e", childCode], { stdio: "ignore" });
    while (!fs.existsSync(path.join(dir, ".lock"))) await new Promise((r) => setTimeout(r, 5));
    let ticks = 0;
    const ticker = setInterval(() => { ticks += 1; }, 10);
    const waitT0 = Date.now();
    await store.waitForLock(3000);
    const waitElapsed = Date.now() - waitT0;
    clearInterval(ticker);
    await new Promise<void>((resolve) => holder.on("close", () => resolve()));
    assert.ok(waitElapsed >= 180, `waitForLock returned too early (${waitElapsed}ms)`);
    assert.ok(ticks >= 4, `event loop was blocked during lock wait (ticks=${ticks})`);

    // Crash between log and head: init repairs head under the lock.
    const headFile = path.join(dir, "programs", "start", "head.json");
    const head = JSON.parse(fs.readFileSync(headFile, "utf8")) as { title: { en: string; zh: string } };
    const goodTitle = head.title.en;
    head.title = { en: "BROKEN", zh: "坏" };
    fs.writeFileSync(headFile, JSON.stringify(head));
    const repaired = new Store(dir, GRAPHS);
    repaired.init();
    assert.equal(repaired.get("start")?.program.title.en, goodTitle);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("store: journal phases roll forward committed and roll back preparing; rename/delete/move recovery", () => {
  const { dir } = tempStore();
  try {
    const staging = path.join(dir, "staging");
    const host = path.join(dir, "host");
    fs.mkdirSync(staging, { recursive: true });
    fs.mkdirSync(host, { recursive: true });
    const dest = path.join(host, "state.json");
    const tmp = path.join(staging, "state-tmp");
    const backup = path.join(staging, "state-old");
    const journal = path.join(staging, "journal.json");
    const ops = [{ kind: "file", dest: "host/state.json", tmp: "staging/state-tmp", backup: "staging/state-old", hadOld: true }];

    // Phase preparing + applied: recovery rolls back to old.
    fs.writeFileSync(dest, "{\"v\":1}\n");
    fs.writeFileSync(tmp, "{\"v\":2}\n");
    fs.renameSync(dest, backup);
    fs.renameSync(tmp, dest);
    fs.writeFileSync(journal, JSON.stringify({ format: "ordaxis/journal@1", phase: "preparing", ops }));
    let s = new Store(dir, GRAPHS);
    s.init();
    assert.equal(fs.readFileSync(dest, "utf8"), "{\"v\":1}\n");
    assert.equal(fs.existsSync(backup), false);
    assert.equal(fs.existsSync(journal), false);

    // Phase committed + applied: recovery rolls forward cleanup and keeps new.
    fs.writeFileSync(dest, "{\"v\":1}\n");
    fs.writeFileSync(tmp, "{\"v\":3}\n");
    fs.renameSync(dest, backup);
    fs.renameSync(tmp, dest);
    fs.writeFileSync(journal, JSON.stringify({ format: "ordaxis/journal@1", phase: "committed", ops }));
    s = new Store(dir, GRAPHS);
    s.init();
    assert.equal(fs.readFileSync(dest, "utf8"), "{\"v\":3}\n");
    assert.equal(fs.existsSync(backup), false);
    assert.equal(fs.existsSync(journal), false);

    // Committed cleanup crash after backup removal: never restores old.
    fs.writeFileSync(dest, "{\"v\":4}\n");
    fs.writeFileSync(journal, JSON.stringify({ format: "ordaxis/journal@1", phase: "committed", ops }));
    s = new Store(dir, GRAPHS);
    s.init();
    assert.equal(fs.readFileSync(dest, "utf8"), "{\"v\":4}\n");
    assert.equal(fs.existsSync(journal), false);

    // Rename crash before new install: retire rollback restores old dir, removes staged new.
    const oldDir = path.join(dir, "programs", "ren-src");
    const newDir = path.join(dir, "programs", "ren-dst");
    const newStage = path.join(staging, "ren-new");
    const oldBackup = path.join(staging, "ren-old");
    fs.mkdirSync(oldDir, { recursive: true });
    fs.writeFileSync(path.join(oldDir, "marker"), "old");
    fs.mkdirSync(newStage, { recursive: true });
    fs.writeFileSync(path.join(newStage, "marker"), "new");
    fs.renameSync(oldDir, oldBackup);
    fs.writeFileSync(journal, JSON.stringify({ format: "ordaxis/journal@1", phase: "preparing", ops: [
      { kind: "retire", from: "programs/ren-src", to: "staging/ren-old" },
      { kind: "dir", oldDir: "programs/ren-dst", stageDir: "staging/ren-new", backupDir: "staging/ren-old2", hadOld: false },
    ] }));
    s = new Store(dir, GRAPHS);
    s.init();
    assert.equal(fs.readFileSync(path.join(oldDir, "marker"), "utf8"), "old");
    assert.equal(fs.existsSync(newDir), false);
    assert.equal(fs.existsSync(newStage), false);

    // Committed trash move: recovery keeps the trash destination and never restores old.
    fs.mkdirSync(path.join(dir, "trash"), { recursive: true });
    fs.renameSync(oldDir, path.join(dir, "trash", "ren-src-x"));
    fs.writeFileSync(journal, JSON.stringify({ format: "ordaxis/journal@1", phase: "committed", ops: [
      { kind: "move", from: "programs/ren-src", to: "trash/ren-src-x" },
    ] }));
    s = new Store(dir, GRAPHS);
    s.init();
    assert.equal(fs.existsSync(oldDir), false);
    assert.equal(fs.existsSync(path.join(dir, "trash", "ren-src-x", "marker")), true);

    // Legacy array journals still roll back.
    fs.writeFileSync(dest, "{\"v\":5}\n");
    fs.writeFileSync(backup, "{\"v\":4}\n");
    fs.writeFileSync(journal, JSON.stringify(ops));
    s = new Store(dir, GRAPHS);
    s.init();
    assert.equal(fs.readFileSync(dest, "utf8"), "{\"v\":4}\n");
    assert.equal(fs.existsSync(journal), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("refactoring: diff impact, rename references/session, noncontiguous diff, atomic commits", async () => {
  const { diffPrograms } = await import("../src/kernel/diff.ts");
  const base = program([
    { k: "call", id: "c1", unit: "helper", args: {}, into: "x" },
    { k: "ret", id: "r1", value: l(null) },
  ]);
  base.units.push({ id: "helper", title: { en: "helper", zh: "助手" }, params: [], result: "Int", body: [{ k: "ret", id: "h1", value: l(1) }] });
  const renamed = (await import("../src/kernel/patch.ts")).applyOps(base, [{ op: "rename-unit", from: "helper", to: "assistant" }]).program;
  const d = diffPrograms(base, renamed);
  assert.ok(d.impact.some((x) => x.block === "c1" && x.before === "helper" && x.after === "assistant" && x.reason === "retargeted"), JSON.stringify(d.impact));
  assert.ok(d.summary.includes("units+assistant"));

  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    // Rename updates component source refs in other programs and the saved session.
    await api.call("graph.create", { id: "lib", title: { en: "Lib", zh: "库" } });
    await api.call("graph.create", { id: "caller", title: { en: "Caller", zh: "调用者" } });
    const source: Program = { format: "ordaxis/graph@1", id: "lib", title: { en: "Lib", zh: "库" }, entry: "main", units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [], result: "Unit", body: [{ k: "ret", id: "l1", value: l(null) }] }] };
    store.commit("lib", source, "human", "lib content");
    const callerProg = (await import("../src/kernel/patch.ts")).applyOps(program([{ k: "ret", id: "cr", value: l(null) }]), [
      { op: "add-component", componentId: "libc", program: source, sourceId: "lib", sourceHash: store.get("lib")?.hash, sourceRevision: store.get("lib")?.revision },
    ]).program;
    store.commit("caller", callerProg, "human", "caller with component");
    api.call("session.put", { program: "lib", unit: "main", lastRun: { program: "lib", unit: "main", args: [], step: 1, status: "paused", hash: store.get("lib")?.hash, replayable: true } });
    const r1 = api.call("graph.rename", { id: "lib", newId: "lib2" }) as { id: string; affected: string[] };
    assert.equal(r1.id, "lib2");
    assert.ok(r1.affected.includes("caller"));
    assert.equal(store.get("caller")?.program.components?.[0]?.source.id, "lib2");
    assert.equal((api.call("session.get") as { program: string; lastRun: { program: string } }).program, "lib2");
    assert.equal((api.call("session.get") as { lastRun: { program: string } }).lastRun.program, "lib2");
    const r2 = api.call("graph.rename", { id: "lib2", newId: "lib3" }) as { id: string };
    assert.equal(r2.id, "lib3");
    assert.equal((api.call("session.get") as { program: string }).program, "lib3");

    // Non-contiguous imported revisions: default diff chooses the previous actual revision.
    const p4 = program([{ k: "ret", id: "g1", value: l(4) }], [], "Int"); p4.id = "gap"; p4.title = { en: "Gap", zh: "跳号" };
    const p5 = program([{ k: "ret", id: "g1", value: l(5) }], [], "Int"); p5.id = "gap"; p5.title = { en: "Gap", zh: "跳号" };
    store.importProject({
      format: "ordaxis/project@1", id: "p", title: { en: "P", zh: "P" }, version: "5.4.2", exportedAt: "", assets: [],
      programs: [{ id: "gap", title: { en: "Gap", zh: "跳号" }, revisions: [
        { rev: 4, hash: programHash(p4), time: "2026-01-01T00:00:00Z", author: "human", note: "r4", summary: "r4", program: p4 },
        { rev: 5, hash: programHash(p5), time: "2026-01-02T00:00:00Z", author: "human", note: "r5", summary: "r5", program: p5 },
      ] }],
    }, "replace");
    const gd = api.call("graph.diff", { id: "gap" }) as { from: { revision: number }; to: { revision: number }; summary: string };
    assert.equal(gd.from.revision, 4);
    assert.equal(gd.to.revision, 5);

    // Multi-program commit validation failure leaves every program untouched.
    const beforeLib = store.get("lib3")?.hash;
    const beforeCaller = store.get("caller")?.hash;
    const bad = cloneProgram(store.mustGet("caller").program);
    (bad.units[0] as Unit).body = [];
    assert.throws(() => store.commitManyAtomic([
      { id: "lib3", program: source, author: "human", note: "should not apply" },
      { id: "caller", program: bad, author: "human", note: "invalid" },
    ]), /rejected/);
    assert.equal(store.get("lib3")?.hash, beforeLib);
    assert.equal(store.get("caller")?.hash, beforeCaller);

    // Transport-assigned authors cannot be spoofed over HTTP/MCP.
    const ops = [{ op: "set-title", unit: "main", title: { en: "spoof", zh: "伪造" } }];
    api.call("graph.patch", { id: "lib3", author: "agent", ops }, "http");
    assert.equal(store.get("lib3")?.log.at(-1)?.author, "human");
    api.call("graph.patch", { id: "lib3", author: "human", ops: [{ op: "set-title", unit: "main", title: { en: "spoof2", zh: "伪造2" } }] }, "mcp");
    assert.equal(store.get("lib3")?.log.at(-1)?.author, "agent");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime: Node/ICU metadata, Unicode golden behaviour, permissions and host assets backup", async () => {
  const { store, dir } = tempStore();
  try {
    const api = new Api(store);
    const info = api.call("system.info", {}) as { runtime: { node: string; icu: string; unicode: string } };
    assert.ok(Number(info.runtime.node.replace(/^v/, "").split(".")[0]) >= 26, info.runtime.node);
    assert.ok(info.runtime.icu.length > 0);
    assert.ok(info.runtime.unicode.length > 0);
    const evalText = (expr: Expr, ty = "Text"): unknown => {
      const p = program([{ k: "ret", id: "u1", value: expr }], [], ty);
      const r = runOf(p, "main");
      assert.equal(r.status, "done");
      return r.state().result;
    };
    assert.equal(evalText({ op: "text/lower", args: [l("İSTANBUL")] }), "i\u0307stanbul");
    assert.equal(evalText({ op: "text/len", args: [l("a😀b")] }, "Int"), 3);
    assert.equal(evalText({ op: "text/index-of", args: [l("a😀b"), l("b")] }, "Int"), 2);
    assert.equal(evalText({ op: "text/slice", args: [l("a😀b"), l(1), l(2)] }), "😀");
    assert.deepEqual(evalText({ op: "text/words", args: [l("Ça va, 世界!")] }, "List Text"), ["ça", "va", "世界"]);
    assert.equal(evalText({ op: "text/lower", args: [l("ΟΣ")] }), "ος");
    // Data directory/files are tightened and host state travels in project packages.
    const dirMode = fs.statSync(dir).mode & 0o777;
    assert.equal(dirMode, 0o700, dirMode.toString(8));
    const headFile = path.join(dir, "programs", "start", "head.json");
    assert.equal(fs.statSync(headFile).mode & 0o777, 0o600);
    fs.mkdirSync(path.join(dir, "host"), { recursive: true });
    fs.writeFileSync(path.join(dir, "host", "board.json"), JSON.stringify({ a: 1n }, (_, v) => (typeof v === "bigint" ? { $int: String(v) } : v)) + "\n");
    const pkg = store.exportProject({ ids: ["start"] });
    assert.ok(pkg.assets.some((a) => a.path === "host/board.json"));
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-host-import-"));
    try {
      const store2 = new Store(dir2, GRAPHS);
      store2.importProject(pkg, "skip");
      assert.ok(fs.existsSync(path.join(dir2, "host", "board.json")));
      assert.equal(fs.statSync(path.join(dir2, "host", "board.json")).mode & 0o777, 0o600);
    } finally { fs.rmSync(dir2, { recursive: true, force: true }); }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("scale: 10k drawing check and overview routing are spatial and clean", async () => {
  const { overviewProblems } = await import("../src/kernel/layout.ts");
  const body: Block[] = [];
  for (let i = 0; i < 10000; i++) body.push({ k: "act", id: "a" + i, op: "core/print", args: { value: l(i) } });
  body.push({ k: "ret", id: "r10k", value: l(null) });
  const p = program(body);
  const t0 = Date.now();
  const lay = layout(p, "main", "en", 2);
  const t1 = Date.now();
  const probs = drawingProblems(lay);
  const t2 = Date.now();
  assert.equal(lay.nodes.length, 10002);
  assert.equal(probs.length, 0);
  assert.ok(t1 - t0 < 2000, `10k layout ${t1 - t0} ms`);
  assert.ok(t2 - t1 < 2000, `10k drawing check ${t2 - t1} ms`);

  const units: Unit[] = [];
  for (let i = 0; i < 1000; i++) {
    const next = i + 1 < 1000 ? [{ k: "call", id: "c" + i, unit: "u" + (i + 1), args: {} } as Block] : [];
    units.push({ id: "u" + i, title: { en: "U" + i, zh: "U" + i }, params: [], result: "Unit", body: [...next, { k: "ret", id: "rr" + i, value: l(null) }] });
  }
  const many: Program = { format: "ordaxis/graph@1", id: "many", title: { en: "Many", zh: "多" }, entry: "u0", units };
  const ov = overview(many, "en");
  assert.ok(ov.width <= 4000, `overview width ${ov.width}`);
  assert.deepEqual(overviewProblems(ov), []);
});
