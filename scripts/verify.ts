// One command that re-derives the acceptance evidence.
//
// Every check below exercises the shipped product: the controlled-language
// gate, the test suite, the checker, the layout, the machine, the store, the
// dispatcher, MCP, and the HTTP workspace. Nothing is asserted from a document.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Store } from "../src/kernel/store.ts";
import { Api, ApiError } from "../src/kernel/api.ts";
import { checkProgram } from "../src/kernel/validate.ts";
import { drawingProblems, layout, overview, overviewProblems } from "../src/kernel/layout.ts";
import { Run } from "../src/kernel/machine.ts";
import { METHOD_NAMES } from "../src/kernel/rules.ts";
import { selfModel } from "../src/kernel/model.ts";
import { mcpHandle } from "../src/transports/mcp.ts";
import { asProgram } from "../src/kernel/ir.ts";
import type { Program } from "../src/kernel/ir.ts";
import { VERSION, SPEC_VERSION, SPEC_FILE } from "../src/kernel/version.ts";
import { createHash } from "node:crypto";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GRAPHS = path.join(ROOT, "graphs");

interface Item {
  id: string;
  en: string;
  pass: boolean;
  detail: string;
}

const items: Item[] = [];
function add(id: string, en: string, pass: boolean, detail: string): void {
  items.push({ id, en, pass, detail });
}

function sh(cmd: string, args: string[], cwd = ROOT): { status: number; out: string } {
  const r = spawnSync(cmd, args, { encoding: "utf8", cwd });
  return { status: r.status ?? 1, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

function seed(id: string): Program {
  return asProgram(JSON.parse(fs.readFileSync(path.join(GRAPHS, id + ".ord.json"), "utf8")));
}

function tmpStore(): { store: Store; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-verify-"));
  const store = new Store(dir, GRAPHS);
  store.init();
  return { store, dir };
}

function runProgram(p: Program, unit: string, args: unknown[], max = 1_000_000): Run {
  const r = new Run("v", p, 1, { applyPatch: () => { throw new Error("no patch"); }, methodNames: () => METHOD_NAMES }, unit, args, max);
  r.finish();
  return r;
}

function specFileExists(): boolean {
  return fs.existsSync(path.join(ROOT, "docs", SPEC_FILE));
}

async function main(): Promise<void> {
  const releasePath = path.join(ROOT, "release.json");
  const releaseBefore = fs.existsSync(releasePath) ? fs.readFileSync(releasePath, "utf8") : "";
  const distDir = path.join(ROOT, "dist");
  const distBefore = fs.existsSync(distDir) ? fs.readdirSync(distDir).sort().map((f) => f + ":" + fs.statSync(path.join(distDir, f)).size).join(",") : "";
  // 7 · controlled TypeScript
  const gate = sh(process.execPath, ["scripts/check-controlled.ts"]);
  const gateClean = gate.status === 0 && gate.out.includes("typecheck  clean") && gate.out.includes("subset     clean");
  const fileCount = /files\s+(\d+)/.exec(gate.out)?.[1] ?? "?";
  add("controlled-ts", "the implementation type-checks and stays inside the controlled subset", gateClean, gateClean ? `strict · ${fileCount} files · subset clean` : gate.out.slice(-400));

  const docsCheck = sh(process.execPath, ["scripts/check-docs.ts"]);
  add("docs-consistency", "documentation claims, install policy, theme hooks, privacy mappings, governance files and client/server contracts are consistent", docsCheck.status === 0 && docsCheck.out.includes("docs consistency clean") && docsCheck.out.includes("contracts clean"), docsCheck.status === 0 ? docsCheck.out.trim() : docsCheck.out.slice(-400));

  const isJj = fs.existsSync(path.join(ROOT, ".jj"));
  const vcsState = isJj ? sh("jj", ["diff", "--summary"]) : sh("git", ["-c", "safe.directory=*", "status", "--porcelain"]);
  add(
    "vcs-clean",
    "the release tree is clean in jj (or git in a CI checkout)",
    vcsState.status === 0 && vcsState.out.trim() === "",
    vcsState.status === 0 ? (vcsState.out.trim() ? vcsState.out.trim().split("\n").slice(0, 6).join(" · ") : `${isJj ? "jj" : "git"} working copy clean`) : vcsState.out.slice(-200),
  );

  const tests = sh(process.execPath, ["--test", "tests/core.test.ts"]);
  const passMatch = /# pass (\d+)/.exec(tests.out) ?? /pass (\d+)/.exec(tests.out);
  add("tests", "the kernel test suite passes", tests.status === 0, tests.status === 0 ? `${passMatch?.[1] ?? "?"} tests` : tests.out.slice(-500));

  const { store, dir } = tmpStore();
  const api = new Api(store);
  try {
    const programs = store.list();
    const allValid = programs.every((s) => checkProgram(store.mustGet(s.id).program).ok);
    add("seeds", "every shipped program passes the checker", allValid, `${programs.length} programs: ${programs.map((p) => p.id).join(", ")}`);

    // 1 · algorithm-assignment interaction: fill a blank with a patch, grade by running
    const lessonBefore = checkProgram(store.mustGet("lesson-sum").program);
    api.call("graph.patch", {
      id: "lesson-sum",
      ops: [
        { op: "set-op", block: "s3", opName: "core/set" },
        { op: "set-args", block: "s3", args: { value: { op: "int/add", args: [{ var: "total" }, { var: "i" }] } } },
      ],
      note: "verify fill",
    });
    const lesson = api.call("lesson.check", { id: "lesson-sum" }) as { pass: boolean; items: { pass: boolean }[] };
    add(
      "assignment",
      "an exercise is completed by filling a blank and graded by executing the graph",
      lessonBefore.runnable === false && lesson.pass && lesson.items.length === 3,
      `3 checks executed: ${lesson.items.map((i) => (i.pass ? "pass" : "fail")).join(", ")}`,
    );

    // 2 · mathematics-native: the checker uses the formal rules, not decoration
    const bad = asProgram({
      ...seed("start"),
      units: [
        {
          id: "main",
          title: { en: "bad", zh: "bad" },
          params: [],
          result: "Unit",
          body: [
            { k: "act", id: "x1", op: "core/set", into: "n", args: { value: { op: "text/concat", args: [{ lit: "a" }, { lit: 1 }] } } },
            { k: "ret", id: "x2", args: {}, value: { lit: null } },
          ],
        },
      ],
    });
    const badCheck = api.call("graph.validate", { id: "start", program: bad, lang: "en" }) as { ok: boolean; diagnostics: { rule: string; message: string }[] };
    const rules = api.call("system.kernel", {}) as { rules: { id: string }[] };
    const hetero = asProgram({
      ...seed("start"),
      units: [{ id: "main", title: { en: "bad list", zh: "坏列表" }, params: [], result: "List Int", body: [{ k: "ret", id: "r1", value: { lit: [1, "a"] } }] }],
    });
    const heteroCheck = api.call("graph.validate", { program: hetero, lang: "en" }) as { ok: boolean; diagnostics: { rule: string; message: string }[] };
    let malformedSafe = false;
    try {
      const mal = api.call("graph.validate", { program: { units: null }, lang: "en" }) as { ok: boolean; diagnostics: { rule: string }[] };
      malformedSafe = !mal.ok && mal.diagnostics.length > 0;
    } catch {
      malformedSafe = false;
    }
    let titleRejected = false;
    try {
      api.call("graph.create", { id: "bad-title", title: { en: "Only English" } });
    } catch {
      titleRejected = true;
    }
    add(
      "mathematics",
      "types and structure are checked by unification and the named rules, and malformed input is a diagnostic",
      !badCheck.ok && badCheck.diagnostics.some((d) => d.rule === "W8") && rules.rules.length >= 14 && !heteroCheck.ok && heteroCheck.diagnostics.some((d) => d.rule === "W8") && malformedSafe && titleRejected,
      `${rules.rules.length} rules · W8 type error · hetero list rejected · malformed object diagnosed · missing title rejected`,
    );

    // 2 · mathematics-native optimization: formal operator laws simplify a graph
    api.call("graph.create", { id: "opt-probe", title: { en: "Optimization probe", zh: "优化探测" } });
    store.commit("opt-probe", {
      format: "ordaxis/graph@1",
      id: "opt-probe",
      title: { en: "Optimization probe", zh: "优化探测" },
      entry: "main",
      units: [{
        id: "main",
        title: { en: "main", zh: "主过程" },
        params: [],
        result: "Int",
        body: [{ k: "ret", id: "or1", value: { op: "int/add", args: [{ lit: 2 }, { lit: 3 }] } }],
      }],
    }, "human", "optimization probe", { added: ["or1"], removed: [], changed: [], summary: "add fold probe" });
    const optBefore = store.mustGet("opt-probe");
    const optRevBefore = optBefore.revision;
    const opt = api.call("graph.optimize", { id: "opt-probe", apply: true }) as {
      changed: boolean; beforeHash: string; afterHash: string; steps: { op: string; law: string; before: string; after: string }[];
      applied?: { revision: number }; program: Program;
    };
    const optAfterRec = store.mustGet("opt-probe");
    const optAfterRun = runProgram(optAfterRec.program, "main", []);
    const optRunBefore = runProgram(optBefore.program, "main", []);
    add(
      "optimization",
      "a formal operator law is used to evaluate an optimization with a traceable proof and identical semantics",
      opt.changed && opt.steps.length === 1 && opt.steps[0]?.op === "int/add" && opt.steps[0]?.law === "n + m" && opt.applied?.revision === optRevBefore + 1 && optRunBefore.state().result === optAfterRun.state().result && optAfterRun.state().result === 5 && optAfterRec.hash === opt.afterHash,
      `${opt.steps[0]?.before ?? "?"} → ${opt.steps[0]?.after ?? "?"} · law ${opt.steps[0]?.law ?? "?"} · result ${String(optAfterRun.state().result)} unchanged · revision ${opt.applied?.revision ?? "?"}`,
    );

    // 3 · progressive observability: same identity, genuinely different payloads
    const viewAt = (depth: number, extra: Record<string, unknown> = {}): Record<string, unknown> =>
      api.call("graph.view", { id: "algorithms", depth, lang: "en", ...extra }) as Record<string, unknown>;
    const runForView = api.call("run.start", { id: "algorithms" }) as { run: string };
    const v0 = viewAt(0);
    const v1 = viewAt(1);
    const v2 = viewAt(2);
    const v3 = viewAt(3, { run: runForView.run });
    api.call("run.finish", { run: runForView.run });
    const vzh = api.call("graph.view", { id: "algorithms", depth: 2, lang: "zh" }) as { hash: string };
    const hs = [v0, v1, v2, v3, vzh].map((v) => String(v.hash));
    const l1 = v1.laidOut as { nodes: { sub: string }[] } | null;
    const l2 = v2.laidOut as { nodes: { sub: string }[] } | null;
    const icons1 = v1.icons as Record<string, unknown>;
    const icons2 = v2.icons as Record<string, unknown>;
    const v3run = v3.run as { unit?: string } | null;
    const differential =
      v0.mode === "overview" &&
      v1.mode === "unit" &&
      !!v1.overview === false &&
      !!l1 && l1.nodes.length > 0 && l1.nodes.every((n) => n.sub === "") &&
      !!l2 && l2.nodes.some((n) => n.sub !== "") &&
      Object.keys(icons1).length === 0 &&
      Object.keys(icons2).length > 0 &&
      !!v3run && typeof v3run.unit === "string";
    add(
      "observability",
      "L0→L3 and en↔zh change what is shown, never the program",
      new Set(hs).size === 1 && differential,
      `hash ${String(hs[0]).slice(0, 12)} at every depth · L0 overview ≠ L1 silhouette ≠ L2 detail ≠ L3 live run`,
    );

    // 4 · Turing completeness
    const urm = runProgram(store.mustGet("urm").program, "main", []);
    const uout = urm.state().output.map((o) => o.text).join("");
    const wanted = ["add(7,5) -> 12", "monus(7,3) -> 4", "double(6) -> 12", "multiply(3,4) -> 12"];
    add("turing", "one fixed graph interprets four different unbounded programs", urm.status === "done" && wanted.every((w) => uout.includes(w)), `${urm.steps} graph steps · ${wanted.join(" · ")}`);

    // 5 · self-representation
    const model = selfModel();
    const mc = checkProgram(model);
    const mr = runProgram(model, "main", []);
    const mtext = mr.state().output.map((o) => o.text).join("");
    const sameGood = runProgram(model, "same", [["x : signature", "y : law"], ["x : signature", "y : law"]]);
    const sameBad = runProgram(model, "same", [["x : signature", "y : law"], ["x : signature", "y : changed"]]);
    add(
      "self-model",
      "the system describes its own structure in its own graph and compares complete lines",
      mc.runnable && mr.status === "done" && mtext.includes("conformance: 9 checks passed") && sameGood.state().result === true && sameBad.state().result === false,
      `${model.units.length} units · ${mc.units.reduce((a, u) => a + u.icons, 0)} icons · 9 assertions held · changed law rejected`,
    );

    // 5 · live self-modification
    const before = store.mustGet("selfmod");
    const run = new Run("sm", before.program, before.revision, {
      applyPatch: (ops, note) => {
        const out = store.patch("selfmod", ops, "graph", note);
        return { program: out.record.program, revision: out.record.revision, hash: out.record.hash, summary: out.diff.summary };
      },
      methodNames: () => METHOD_NAMES,
    }, "main", [], 200_000);
    run.finish();
    const smText = run.state().output.map((o) => o.text).join("");
    const after = store.mustGet("selfmod");
    add(
      "self-modification",
      "a running graph rewrites its own definition, the behaviour changes and is verified",
      run.status === "done" && smText.includes("self-modification verified") && after.revision > before.revision && after.hash !== before.hash,
      `revision ${before.revision} → ${after.revision} · before 3, after 6 · output verified`,
    );

    // 8 · one interpretation
    const stored = store.mustGet("algorithms");
    const viaApi = api.call("graph.read", { id: "algorithms" }) as { hash: string };
    const viaMcp = mcpHandle(api, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "graph_read", arguments: { id: "algorithms" } } }) as {
      result: { structuredContent: { hash: string } };
    };
    const lhash = layout(stored.program, stored.program.entry, "en", 2).hash;
    add(
      "unified",
      "store, workspace API, MCP and the drawing resolve to one object",
      viaApi.hash === stored.hash && viaMcp.result.structuredContent.hash === stored.hash && lhash === stored.hash,
      `sha256 ${stored.hash.slice(0, 12)} on all paths`,
    );

    // 6 · agents edit the authoritative graph
    const created = api.call("graph.create", { id: "verify-agent", title: { en: "Agent check", zh: "Agent 检查" } }) as { revision: number };
    const patched = api.call("graph.patch", {
      id: "verify-agent",
      author: "agent",
      ops: [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "a1", op: "core/print", args: { value: { lit: "from an agent" } } } }],
      note: "agent edit",
    }) as { revision: number; diff: { summary: string } };
    const agentRun = api.call("run.start", { id: "verify-agent" }) as { run: string };
    const agentDone = api.call("run.finish", { run: agentRun.run }) as { state: { status: string; output: { text: string }[] } };
    add(
      "agent",
      "an agent creates, edits and runs the same graph a human sees",
      created.revision === 1 && patched.revision === 2 && agentDone.state.output.map((o) => o.text).join("").includes("from an agent"),
      `revision ${patched.revision} · ${patched.diff.summary} · output observed`,
    );

    // 10 · interruption recovery, deterministic replay, bilingual surface
    api.call("session.put", {
      program: "algorithms",
      unit: "sort",
      depth: 2,
      lang: "zh",
      note: "next: inspect the inner loop",
      selected: "o12",
    });
    const s = api.call("session.get", {}) as { program: string; unit: string; lang: string; note: string; selected: string };
    const resumed = api.call("run.start", { id: "start", seek: 20 }) as { state: { steps: number; status: string } };
    const langRejected = (() => {
      try {
        api.call("system.registry", { lang: "fr" });
        return false;
      } catch {
        return true;
      }
    })();
    let selfmodRefused = false;
    try {
      api.call("run.start", { id: "selfmod", seek: 10 });
    } catch (e) {
      selfmodRefused = e instanceof ApiError && e.code === "E-RESUME";
    }
    api.call("graph.create", { id: "effect-probe", title: { en: "Effect probe", zh: "副作用测试" } });
    api.call("graph.patch", {
      id: "effect-probe",
      ops: [
        { op: "insert", unit: "main", after: null, block: { k: "act", id: "e1", op: "net/get", args: { url: { lit: "http://127.0.0.1:1/" }, allowed: { lit: [] } } } },
      ],
    });
    let effectRefused = false;
    try {
      api.call("run.start", { id: "effect-probe", seek: 1 });
    } catch (e) {
      effectRefused = e instanceof ApiError && e.code === "E-RESUME";
    }
    let badSessionRejected = false;
    try {
      api.call("session.put", { lastRun: { program: "start", unit: "main", args: [], step: -3, status: "nope", hash: "bad" } });
    } catch {
      badSessionRejected = true;
    }
    add(
      "resume",
      "the working position is restored, pure runs replay, unsafe replay is refused, and only en/zh exist",
      s.program === "algorithms" && s.unit === "sort" && s.lang === "zh" && s.note.length > 0 && resumed.state.steps === 20 && langRejected && selfmodRefused && effectRefused && badSessionRejected,
      `restored ${s.program}/${s.unit} · L${2} · ${s.lang} · pure replay ${resumed.state.steps} steps · selfmod/effect replay refused · fr rejected`,
    );

    // 10 · a larger Finish budget is honored after a paused run
    api.call("graph.create", { id: "budget-probe", title: { en: "Budget probe", zh: "预算测试" } });
    store.commit("budget-probe", {
      format: "ordaxis/graph@1",
      id: "budget-probe",
      title: { en: "Budget probe", zh: "预算测试" },
      entry: "main",
      units: [{
        id: "main",
        title: { en: "main", zh: "主过程" },
        params: [],
        result: "Int",
        body: [
          { k: "act", id: "b0", op: "core/set", into: "i", args: { value: { lit: 0 } } },
          { k: "loop", id: "bl", while: { op: "int/lt", args: [{ var: "i" }, { lit: 52000 }] }, body: [
            { k: "act", id: "b1", op: "core/set", into: "i", args: { value: { op: "int/add", args: [{ var: "i" }, { lit: 1 }] } } },
          ] },
          { k: "ret", id: "br", value: { var: "i" } },
        ],
      }],
    }, "agent", "install budget loop", { added: ["bl"], removed: [], changed: [], summary: "loop" });
    const budgetStart = api.call("run.start", { id: "budget-probe", maxSteps: 100 }) as { run: string };
    const budgetPause = api.call("run.step", { run: budgetStart.run, n: 101 }) as { state: { status: string } };
    const budgetDone = api.call("run.finish", { run: budgetStart.run, maxSteps: 1_000_000 }) as { state: { status: string; steps: number } };
    add(
      "budget-finish",
      "a paused run honors a larger Finish budget instead of stopping at an arbitrary 50k window",
      budgetPause.state.status === "paused" && budgetDone.state.status === "done" && budgetDone.state.steps > 52000,
      `paused at 100 · finished at ${budgetDone.state.steps} steps`,
    );

    // V5.4.2 · project-wide refactoring, search, diff and rename
    api.call("graph.create", { id: "refactor-probe", title: { en: "Refactor probe", zh: "重构探测" } });
    const refProg: Program = {
      format: "ordaxis/graph@1",
      id: "refactor-probe",
      title: { en: "Refactor probe", zh: "重构探测" },
      entry: "main",
      units: [
        { id: "main", title: { en: "main", zh: "主过程" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [
          { k: "call", id: "rp1", unit: "compute", args: { n: { var: "n" } }, into: "r" },
          { k: "ret", id: "rp2", value: { var: "r" } },
        ] },
        { id: "compute", title: { en: "compute", zh: "计算" }, params: [{ name: "n", ty: "Int" }], result: "Int", body: [
          { k: "ret", id: "rh1", value: { op: "int/add", args: [{ var: "n" }, { lit: 1 }] } },
        ] },
      ],
    };
    store.commit("refactor-probe", refProg, "human", "refactor probe seed");
    const searchBefore = api.call("project.search", { query: "compute", programs: ["refactor-probe"] }) as { hits: { program: string; unit: string }[] };
    const refPreview = api.call("project.refactor", { kind: "rename-unit", from: "compute", to: "step", programs: ["refactor-probe"], apply: false }) as { applied: boolean; changes: { id: string; diff: { summary: string } }[] };
    const refApply = api.call("project.refactor", { kind: "rename-unit", from: "compute", to: "step", programs: ["refactor-probe"], apply: true }) as { applied: boolean; changes: { id: string; revision?: number }[] };
    const refAfter = store.mustGet("refactor-probe");
    const refCheck = checkProgram(refAfter.program);
    const refDiff = api.call("graph.diff", { id: "refactor-probe", from: 1, to: 2 }) as { units: { added: string[] }; summary: string };
    const refRenamed = api.call("graph.rename", { id: "refactor-probe", newId: "refactor-renamed", title: { en: "Renamed probe", zh: "已重命名" } }) as { id: string; revision: number };
    const refNew = store.get("refactor-renamed");
    const refOk = searchBefore.hits.length > 0 && refPreview.applied === false && refPreview.changes.length === 1 && refApply.applied === true && typeof refApply.changes[0]?.revision === "number" && refCheck.ok && refAfter.program.units.some((u) => u.id === "step") && !refAfter.program.units.some((u) => u.id === "compute") && refDiff.units.added.includes("compute") && refRenamed.id === "refactor-renamed" && store.get("refactor-probe") === undefined && !!refNew && refNew.program.id === "refactor-renamed" && refNew.program.title.en === "Renamed probe" && refNew.log.length >= 2;
    add(
      "refactor",
      "project-wide search, rename-unit, structural diff and program rename work through one validated dispatcher",
      refOk,
      refOk ? `search ${searchBefore.hits.length} hit(s) · preview/apply rename compute→step · diff units+${refDiff.units.added.join(",")} · program renamed with ${refNew?.log.length ?? 0} revisions` : `search ${searchBefore.hits.length} · preview ${refPreview.changes.length} · apply ${refApply.applied} · check ${refCheck.ok} · diff ${refDiff.summary} · rename ${refRenamed.id} · oldGone ${store.get("refactor-probe") === undefined}`,
    );

    // V5.4.2 · scale budgets for layout, drawing check and overview routing
    const bigBody: Program["units"][number]["body"] = [];
    for (let i = 0; i < 10000; i++) bigBody.push({ k: "act", id: "s" + i, op: "core/print", args: { value: { lit: i } } });
    bigBody.push({ k: "ret", id: "sr", value: { lit: null } });
    const bigProg: Program = {
      format: "ordaxis/graph@1", id: "scale-probe", title: { en: "Scale probe", zh: "规模探测" }, entry: "main",
      units: [{ id: "main", title: { en: "main", zh: "主过程" }, params: [], result: "Unit", body: bigBody }],
    };
    const bigT0 = Date.now();
    const bigLayout = layout(bigProg, "main", "en", 2);
    const bigLayoutMs = Date.now() - bigT0;
    const drawT0 = Date.now();
    const bigProblems = drawingProblems(bigLayout);
    const bigDrawMs = Date.now() - drawT0;
    const manyUnits: Program["units"] = [];
    for (let i = 0; i < 1000; i++) {
      const nextCall: Program["units"][number]["body"] = i + 1 < 1000 ? [{ k: "call", id: "c" + i, unit: "u" + (i + 1), args: {} }] : [];
      manyUnits.push({ id: "u" + i, title: { en: "U" + i, zh: "U" + i }, params: [], result: "Unit", body: [...nextCall, { k: "ret", id: "r" + i, value: { lit: null } }] });
    }
    const manyProg: Program = { format: "ordaxis/graph@1", id: "scale-many", title: { en: "Many", zh: "多" }, entry: "u0", units: manyUnits };
    const ovT0 = Date.now();
    const bigOverview = overview(manyProg, "en");
    const ovMs = Date.now() - ovT0;
    const ovProblems = overviewProblems(bigOverview);
    const scaleOk = bigLayout.nodes.length === 10002 && bigLayout.warnings.length === 0 && bigLayoutMs < 3000 && bigProblems.length === 0 && bigDrawMs < 3000 && bigOverview.units.length === 1000 && bigOverview.width <= 4000 && ovMs < 1500 && ovProblems.length === 0;
    add(
      "scale",
      "10k-icon layout + drawing check and 1000-unit wrapped overview routing stay within latency budgets",
      scaleOk,
      scaleOk ? `10k layout ${bigLayoutMs} ms · drawing check ${bigDrawMs} ms · 1000-unit overview ${ovMs} ms · width ${bigOverview.width} px · overview problems 0` : `10k nodes ${bigLayout.nodes.length} layout ${bigLayoutMs} ms warnings ${bigLayout.warnings.length} problems ${bigProblems.length} draw ${bigDrawMs} ms · overview units ${bigOverview.units.length} ${ovMs} ms width ${bigOverview.width} overviewProblems ${ovProblems.length}`,
    );

    // 3 · deletion/privacy: confirmed API + CLI deletion, reserved refusal, session cleanup
    api.call("graph.create", { id: "verify-del", title: { en: "Delete probe", zh: "删除探测" } });
    api.call("graph.patch", { id: "verify-del", ops: [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "vd1", op: "core/print", args: { value: { lit: "bye" } } } }] });
    const delHash = store.mustGet("verify-del").hash;
    api.call("session.put", { program: "verify-del", unit: "main", note: "private", lastRun: { program: "verify-del", unit: "main", args: [], step: 1, status: "paused", hash: delHash, replayable: true } });
    let delNoConfirm = false;
    try { api.call("graph.delete", { id: "verify-del" }); } catch { delNoConfirm = true; }
    let delReserved = false;
    try { api.call("graph.delete", { id: "system", confirm: true }); } catch { delReserved = true; }
    const delCli = sh(process.execPath, ["--no-warnings", "src/main.ts", "delete", "verify-del", "--yes", "--data", dir]);
    const delSess = api.call("session.get") as { program: string | null; lastRun: unknown; note: string };
    const delOk = delNoConfirm && delReserved && delCli.status === 0 && !store.get("verify-del") && delSess.program === null && delSess.lastRun === null && delSess.note === "";
    add("deletion", "program deletion requires confirmation, refuses reserved ids, clears session refs and works via API/CLI", delOk, delOk ? "confirm required · reserved refused · CLI delete removed revisions · session refs cleared" : `noConfirm ${delNoConfirm} reserved ${delReserved} cli ${delCli.status} gone ${!store.get("verify-del")} session ${JSON.stringify(delSess)}`);

    // 3 · introspection matches the live tables
    const info = api.call("system.info", {}) as { version: string; languages: string[] };
    const specPath = path.join(ROOT, "docs", SPEC_FILE);
    const specText = fs.existsSync(specPath) ? fs.readFileSync(specPath, "utf8") : "";
    const acceptanceText = fs.existsSync(path.join(ROOT, "docs/ACCEPTANCE.md")) ? fs.readFileSync(path.join(ROOT, "docs/ACCEPTANCE.md"), "utf8") : "";
    const specOk = SPEC_VERSION === "V5.4.2" && specFileExists() && specText.includes(`Version: ${SPEC_VERSION}`) && acceptanceText.includes(SPEC_VERSION) && !acceptanceText.includes("V5.4." + "1");
    add("version", "the shipped product and self-description match the bundled V5.4.2 baseline", info.version === VERSION && info.languages.join(",") === "en,zh" && specOk, `ORDAXIS ${info.version} · spec ${SPEC_VERSION} · ${SPEC_FILE} · en,zh`);

    // 2/5 · self-check (the same suite the workspace exposes)
    const self = api.call("system.selfcheck", {}) as { ok: boolean; items: Item[] };
    add("selfcheck", "the product's own conformance suite passes", self.ok, `${self.items.filter((x) => x.pass).length}/${self.items.length} checks`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // 9 · Debian, install surface, workspace assets, HTTP and MCP endpoints
  const osrel = (() => {
    try {
      return fs.readFileSync("/etc/os-release", "utf8");
    } catch {
      return "";
    }
  })();
  add("debian", "runs on Debian GNU/Linux", /debian/i.test(osrel), (/PRETTY_NAME="?([^"\n]+)/.exec(osrel)?.[1] ?? process.platform));

  const server = await startServer();
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const index = await get(base + "/");
    const app = await get(base + "/app.js");
    const css = await get(base + "/style.css");
    const en = await get(base + "/i18n/en.json");
    const zhres = await get(base + "/i18n/zh.json");
    const fr = await fetch(base + "/i18n/fr.json");
    const mcpInit = await post(base + "/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const view = await post(base + "/api/call", { method: "graph.view", params: { id: "start", depth: 1, lang: "en" } });
    const badType = await fetch(base + "/api/call", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ method: "graph.list", params: {} }) });
    const crossOrigin = await fetch(base + "/api/call", { method: "POST", headers: { "content-type": "application/json", origin: "http://evil.example" }, body: JSON.stringify({ method: "graph.list", params: {} }) });
    const enKeys = Object.keys(JSON.parse(en.body) as Record<string, string>).sort();
    const zhKeys = Object.keys(JSON.parse(zhres.body) as Record<string, string>).sort();
    add(
      "workspace",
      "the workspace is served and the client is generated from its TypeScript source",
      index.status === 200 && index.body.includes('id="canvas"') && index.body.includes('id="theme"') && index.body.includes("V" + VERSION) && app.status === 200 && app.body.includes("function boot") && app.body.includes("applyTheme") && !app.body.includes(": Lang") && css.body.includes(".node") && css.body.includes("light-dark(") && css.body.includes("color-scheme"),
      `index ${index.status} · app.js ${app.body.length} bytes · css ${css.status} · theme selector + color-scheme/light-dark`,
    );
    add("bilingual", "the interface ships exactly the two supported languages", enKeys.join(",") === zhKeys.join(",") && enKeys.length > 100 && fr.status === 404, `${enKeys.length} keys in en and zh · fr ${fr.status}`);
    add("http-mcp", "MCP over HTTP answers on the same server as the workspace", mcpInit.status === 200 && mcpInit.body.includes('"name":"ordaxis"'), `initialize · protocol ${JSON.parse(mcpInit.body).result.protocolVersion}`);
    add("http-api", "the workspace API reads the authoritative graph and rejects cross-origin/simple-form writes", view.status === 200 && JSON.parse(view.body).ok === true && JSON.parse(view.body).result.hash.length === 64 && badType.status === 415 && crossOrigin.status === 403, `graph.view ${view.status} · text/plain ${badType.status} · cross-origin ${crossOrigin.status}`);
  } finally {
    server.child.kill("SIGTERM");
    fs.rmSync(server.dir, { recursive: true, force: true });
  }

  const mcpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-mcp-"));
  const rpcLines = [
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "graph_read", arguments: { id: "start" } } }),
  ].join("\n") + "\n";
  const stdio = spawnSync(process.execPath, ["--no-warnings", "src/main.ts", "mcp", "--data", mcpDir], { cwd: ROOT, encoding: "utf8", input: rpcLines });
  const rpc = stdio.stdout.split("\n").filter((x) => x.trim()).map((x) => JSON.parse(x) as { id?: number; result?: Record<string, unknown> });
  const initRes = rpc.find((x) => x.id === 1)?.result as { serverInfo?: { name?: string } } | undefined;
  const listRes = rpc.find((x) => x.id === 2)?.result as { tools?: unknown[] } | undefined;
  const callRes = rpc.find((x) => x.id === 3)?.result as { structuredContent?: { hash?: string }; isError?: boolean } | undefined;
  add(
    "mcp-stdio",
    "an MCP process round-trips initialize, tools/list and a tool call over stdio",
    stdio.status === 0 && initRes?.serverInfo?.name === "ordaxis" && (listRes?.tools?.length ?? 0) === METHOD_NAMES.length && callRes?.isError === false && typeof callRes?.structuredContent?.hash === "string",
    `initialize · ${listRes?.tools?.length ?? 0} tools · graph_read hash ${String(callRes?.structuredContent?.hash ?? "").slice(0, 12)}`,
  );
  fs.rmSync(mcpDir, { recursive: true, force: true });

  // Occupied port: launch falls back to a nearby free port; serve fails cleanly.
  {
    const blockerPort = 8700 + Math.floor(Math.random() * 100);
    const blockerCode = `import http from "node:http"; const s=http.createServer((q,r)=>{r.writeHead(200);r.end("busy")}); s.listen(${blockerPort},"127.0.0.1");`;
    const blocker = spawn(process.execPath, ["--input-type=module", "-e", blockerCode], { cwd: ROOT, stdio: "ignore" });
    const portDir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-port-"));
    let fallbackUrl = "";
    let serveStatus: number | null = 1;
    let serveOut = "";
    let launchStatus = 1;
    try {
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 50));
        try { const res = await fetch(`http://127.0.0.1:${blockerPort}/`); if (res.ok) break; } catch { /* wait */ }
      }
      const launch = spawn(process.execPath, ["--no-warnings", "src/main.ts", "launch", "--port", String(blockerPort), "--data", portDir], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let launchDone = false;
      launch.on("close", () => { launchDone = true; });
      launch.stdout.on("data", (d: Uint8Array) => { out += new TextDecoder().decode(d); });
      for (let i = 0; i < 80; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const m = /workspace\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(out);
        if (m) { fallbackUrl = m[1] ?? ""; break; }
        if (launchDone) break;
      }
      launchStatus = launchDone ? 1 : 0;
      try { launch.kill("SIGTERM"); } catch { /* gone */ }
      const serve = spawnSync(process.execPath, ["--no-warnings", "src/main.ts", "serve", "--port", String(blockerPort), "--data", portDir], { cwd: ROOT, encoding: "utf8", timeout: 5000 });
      serveStatus = serve.status;
      serveOut = (serve.stdout ?? "") + (serve.stderr ?? "");
      const actualPort = /:(\d+)$/.exec(fallbackUrl)?.[1] ?? "";
      const fallbackPort = Number(actualPort);
      const fallbackOk = launchStatus === 0 && fallbackUrl !== "" && fallbackPort > blockerPort && fallbackPort <= blockerPort + 30;
      const serveOk = serveStatus !== 0 && serveOut.includes("already in use") && !serveOut.includes("EADDRINUSE\n");
      add("port-fallback", "launch retries a nearby free port when the default port is occupied; serve reports a clean error", fallbackOk && serveOk, fallbackOk && serveOk ? `busy ${blockerPort} -> launch chose ${fallbackUrl} · serve exited ${serveStatus} cleanly` : `launch ${launchStatus} url=${fallbackUrl} · serve ${serveStatus} ${serveOut.slice(-120)}`);
    } finally {
      try { blocker.kill("SIGKILL"); } catch { /* gone */ }
      fs.rmSync(portDir, { recursive: true, force: true });
    }
  }

  // Precompiled binary: build hermetically into temp, run CLI/doctor/serve.
  const relOut = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-release-"));
  const relOut2 = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-release2-"));
  const binHome = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-bin-home-"));
  const binaryPath = path.join(relOut, "ordaxis-linux-x64");
  let binaryOk = false;
  let binaryDetail = "";
  let reproducibleOk = false;
  let reproducibleDetail = "";
  let cacheOk = false;
  let cacheDetail = "";
  let releaseMeta: { sha256?: string; build?: string } = {};
  try { releaseMeta = JSON.parse(fs.readFileSync(path.join(ROOT, "release.json"), "utf8")) as { sha256?: string; build?: string }; } catch { /* missing */ }
  try {
    const buildEnv = { ...process.env, ORDAXIS_RELEASE_OUT: relOut };
    const rb = spawnSync("bash", ["scripts/build-release.sh"], { cwd: ROOT, encoding: "utf8", env: buildEnv });
    const rb2 = spawnSync("bash", ["scripts/build-release.sh"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, ORDAXIS_RELEASE_OUT: relOut2 } });
    const binExists = fs.existsSync(binaryPath);
    const bin2Exists = fs.existsSync(path.join(relOut2, "ordaxis-linux-x64"));
    const sumFile = path.join(relOut, "SHA256SUMS");
    const sums = fs.existsSync(sumFile) ? fs.readFileSync(sumFile, "utf8").trim() : "";
    const expected = /^([0-9a-f]{64})\s+ordaxis-linux-x64$/m.exec(sums)?.[1] ?? "";
    const actual = binExists ? createHash("sha256").update(fs.readFileSync(binaryPath)).digest("hex") : "";
    const actual2 = bin2Exists ? createHash("sha256").update(fs.readFileSync(path.join(relOut2, "ordaxis-linux-x64"))).digest("hex") : "";
    const buildId = /build ([0-9a-f]{16})/.exec(rb.stdout ?? "")?.[1] ?? "";
    const fileOut = binExists ? (spawnSync("file", [binaryPath], { encoding: "utf8" }).stdout ?? "") : "";
    const binEnv = { ...process.env, HOME: binHome, XDG_CACHE_HOME: path.join(binHome, "cache") };
    const help = binExists ? spawnSync(binaryPath, ["--help"], { cwd: ROOT, encoding: "utf8", env: binEnv }) : null;
    const doc = binExists ? spawnSync(binaryPath, ["doctor"], { cwd: ROOT, encoding: "utf8", env: binEnv }) : null;
    // Cache integrity: a tampered cached file must be detected and re-extracted.
    let tamperOk = false;
    let cacheRoot = "";
    try {
      const cacheBase = path.join(binHome, "cache", "ordaxis");
      const dirs = fs.existsSync(cacheBase) ? fs.readdirSync(cacheBase).filter((x) => !x.startsWith(".")) : [];
      cacheRoot = dirs.length === 1 ? path.join(cacheBase, dirs[0] as string) : "";
      const cachedPkg = path.join(cacheRoot, "package.json");
      if (cacheRoot && fs.existsSync(cachedPkg)) {
        const modeDir = fs.statSync(cacheRoot).mode & 0o777;
        const modeFile = fs.statSync(cachedPkg).mode & 0o777;
        const orig = fs.readFileSync(cachedPkg, "utf8");
        const tampered = orig.replace(`"version": "${VERSION}"`, '"version": "9.9.9"');
        fs.writeFileSync(cachedPkg, tampered);
        const after = spawnSync(binaryPath, ["--help"], { cwd: ROOT, encoding: "utf8", env: binEnv });
        const restored = fs.readFileSync(cachedPkg, "utf8");
        tamperOk = (after.stdout ?? "").includes(`ORDAXIS ${VERSION}`) && !(after.stdout ?? "").includes("9.9.9") && restored === orig && modeDir === 0o700 && modeFile === 0o600;
        cacheDetail = tamperOk ? "tampered package.json detected and re-extracted · cache 0700/0600" : `tamper output ${(after.stdout ?? "").split("\n")[0]} mode ${modeDir.toString(8)}/${modeFile.toString(8)}`;
      } else cacheDetail = "cache root/package missing";
    } catch (e) { cacheDetail = (e as Error).message; }
    cacheOk = tamperOk;
    const binPort = 8450 + Math.floor(Math.random() * 30);
    const binData = path.join(binHome, "serve");
    const srv = binExists ? spawn(binaryPath, ["serve", "--port", String(binPort), "--data", binData], { cwd: ROOT, env: binEnv, stdio: ["ignore", "ignore", "ignore"] }) : null;
    let up = false;
    let indexOk = false;
    let cssOk = false;
    for (let i = 0; i < 100 && srv; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        const h = await fetch(`http://127.0.0.1:${binPort}/health`);
        if (h.ok) { up = true; break; }
      } catch { /* wait */ }
    }
    if (up) {
      try {
        const ix = await fetch(`http://127.0.0.1:${binPort}/`);
        const idx = await ix.text();
        indexOk = ix.ok && idx.includes('id="theme"') && idx.includes("color-scheme");
        const cr = await fetch(`http://127.0.0.1:${binPort}/style.css`);
        const ctext = await cr.text();
        cssOk = cr.ok && ctext.includes("light-dark(") && ctext.includes('data-theme="dark"');
      } catch { /* details below */ }
    }
    if (srv) { try { srv.kill("SIGTERM"); } catch { /* gone */ } }
    binaryOk = rb.status === 0 && binExists && fs.statSync(binaryPath).size > 1_000_000 && expected.length === 64 && expected === actual && help?.status === 0 && (help.stdout ?? "").includes("ORDAXIS") && (help.stdout ?? "").includes("launch") && doc?.status === 0 && (doc.stdout ?? "").includes("ORDAXIS is ready") && up && indexOk && cssOk && fileOut.includes("stripped");
    binaryDetail = binaryOk
      ? `SEA binary ${(fs.statSync(binaryPath).size / 1048576).toFixed(0)} MB · stripped · build ${buildId} · sha256 ${actual.slice(0, 12)}… · CLI help/doctor/serve + theme assets OK`
      : `build ${rb.status} · exists ${binExists} · sha ${expected.slice(0, 8) || "?"}/${actual.slice(0, 8) || "?"} · stripped ${fileOut.includes("stripped")} · help ${help?.status} · doctor ${doc?.status} · serve ${up} · index ${indexOk} · css ${cssOk} ${(rb.stdout + rb.stderr).slice(-160)}`;
    reproducibleOk = rb.status === 0 && rb2.status === 0 && actual.length === 64 && actual === actual2 && releaseMeta.sha256 === actual && releaseMeta.build === buildId && buildId.length === 16;
    reproducibleDetail = reproducibleOk
      ? `two clean builds match · pinned release.json sha256 ${actual.slice(0, 12)}… build ${buildId}`
      : `build1 ${actual.slice(0, 8)} build2 ${actual2.slice(0, 8)} pin ${String(releaseMeta.sha256).slice(0, 8)}/${String(releaseMeta.build)} (computed ${buildId})`;
  } finally {
    fs.rmSync(binHome, { recursive: true, force: true });
    fs.rmSync(relOut2, { recursive: true, force: true });
  }
  add("release-binary", "the precompiled Node 26 SEA binary builds stripped from the tree, runs CLI/doctor/serve and ships theme assets", binaryOk, binaryDetail);
  add("reproducible", "two clean SEA builds are byte-identical and match the pinned release.json checksum and build id", reproducibleOk, reproducibleDetail);
  add("cache-integrity", "the binary verifies its extracted cache hashes/permissions and re-extracts tampered files", cacheOk, cacheDetail);

  // Curl installer: local release mirror with checksum, install/uninstall, fail-closed mismatch.
  const fakeRepo = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-repo-"));
  const instHome = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-home-"));
  const badHome = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-bad-home-"));
  try {
    const dl = path.join(fakeRepo, "releases", "latest", "download");
    fs.mkdirSync(dl, { recursive: true });
    if (fs.existsSync(binaryPath)) {
      fs.copyFileSync(binaryPath, path.join(dl, "ordaxis-linux-x64"));
      fs.chmodSync(path.join(dl, "ordaxis-linux-x64"), 0o755);
      fs.copyFileSync(path.join(relOut, "SHA256SUMS"), path.join(dl, "SHA256SUMS"));
    }
    const env = {
      ...process.env,
      ORDAXIS_RELEASE_BASE: "file://" + dl,
      HOME: instHome,
      XDG_DATA_HOME: "",
      XDG_CACHE_HOME: "",
      ORDAXIS_BIN_DIR: "",
      ORDAXIS_APPS_DIR: "",
    };
    fs.mkdirSync(path.join(instHome, ".local", "share", "ordaxis"), { recursive: true });
    fs.writeFileSync(path.join(instHome, ".local", "share", "ordaxis", "keep.txt"), "user data");
    const inst = spawnSync("bash", ["install.sh"], { cwd: ROOT, encoding: "utf8", env });
    const installedCli = path.join(instHome, ".local", "bin", "ordaxis");
    const installedDesktop = path.join(instHome, ".local", "share", "applications", "ordaxis.desktop");
    const desktopText = fs.existsSync(installedDesktop) ? fs.readFileSync(installedDesktop, "utf8") : "";
    const installedHelp = fs.existsSync(installedCli)
      ? spawnSync(installedCli, ["--help"], { cwd: ROOT, encoding: "utf8", env: { ...env, HOME: instHome, XDG_CACHE_HOME: path.join(instHome, "cache") } })
      : null;
    const installedOk = inst.status === 0 && fs.existsSync(installedCli) && (fs.statSync(installedCli).mode & 0o111) !== 0 && fs.existsSync(installedDesktop) && desktopText.includes("launch") && installedHelp?.status === 0 && (installedHelp.stdout ?? "").includes("ORDAXIS");
    fs.mkdirSync(path.join(instHome, ".cache", "ordaxis", "old-build"), { recursive: true });
    const uninst = spawnSync("bash", ["install.sh", "--uninstall"], { cwd: ROOT, encoding: "utf8", env });
    const uninstOk = uninst.status === 0 && !fs.existsSync(installedCli) && !fs.existsSync(installedDesktop) && !fs.existsSync(path.join(instHome, ".cache", "ordaxis")) && fs.existsSync(path.join(instHome, ".local", "share", "ordaxis", "keep.txt"));
    // Checksum mismatch must fail closed and leave no binary installed.
    const upperSums = fs.readFileSync(path.join(dl, "SHA256SUMS"), "utf8").toUpperCase();
    fs.writeFileSync(path.join(dl, "SHA256SUMS"), upperSums);
    const upperHome = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-upper-home-"));
    const upper = spawnSync("bash", ["install.sh"], { cwd: ROOT, encoding: "utf8", env: { ...env, HOME: upperHome } });
    const upperOk = upper.status === 0 && fs.existsSync(path.join(upperHome, ".local", "bin", "ordaxis"));
    fs.rmSync(upperHome, { recursive: true, force: true });
    fs.writeFileSync(path.join(dl, "SHA256SUMS"), "0".repeat(64) + "  ordaxis-linux-x64\n");
    const badEnv = { ...env, HOME: badHome };
    const bad = spawnSync("bash", ["install.sh"], { cwd: ROOT, encoding: "utf8", env: badEnv });
    const badOk = bad.status !== 0 && !fs.existsSync(path.join(badHome, ".local", "bin", "ordaxis"));
    const installOk = installedOk && uninstOk && upperOk && badOk;
    add(
      "install",
      "the curl installer verifies SHA-256 case-insensitively, installs binary + desktop entry, uninstalls runtime + cache while keeping data, and fails closed on mismatch",
      installOk,
      installOk
        ? "local release mirror · lowercase/uppercase checksum accepted · binary + menu entry installed · --uninstall removed runtime + cache, kept data · bad checksum refused"
        : `install ${inst.status} (${(inst.stdout + inst.stderr).slice(-120)}) · installed ${installedOk} · uninstall ${uninst.status} ${uninstOk} · upper ${upper.status} ${upperOk} · bad ${bad.status} ${badOk}`,
    );
  } finally {
    fs.rmSync(fakeRepo, { recursive: true, force: true });
    fs.rmSync(instHome, { recursive: true, force: true });
    fs.rmSync(badHome, { recursive: true, force: true });
    fs.rmSync(relOut, { recursive: true, force: true });
  }

  const releaseAfter = fs.existsSync(releasePath) ? fs.readFileSync(releasePath, "utf8") : "";
  const distAfter = fs.existsSync(distDir) ? fs.readdirSync(distDir).sort().map((f) => f + ":" + fs.statSync(path.join(distDir, f)).size).join(",") : "";
  const hermeticOk = releaseBefore === releaseAfter && distBefore === distAfter;
  add("hermetic", "acceptance verification does not mutate tracked release artifacts", hermeticOk, hermeticOk ? "release.json and dist/ unchanged by verify" : "release.json or dist/ changed during verify");
  const tree = ["README.md", "MANUAL.md", "MANUAL.zh.md", "CONTRIBUTING.md", "SECURITY.md", "LICENSE", "THIRD_PARTY_NOTICES.md", "docs/ONBOARDING.md", "docs/SEMANTICS.md", "docs/ACCEPTANCE.md", "docs/VISION.md", "docs/PRIVACY.md", "docs/ARCHITECTURE.md", "docs/MCP.md", `docs/${SPEC_FILE}`, "install.sh", "scripts/build-release.sh", "release.json", "package-lock.json", ".github/workflows/ci.yml"];
  const missing = tree.filter((f) => !fs.existsSync(path.join(ROOT, f)));
  add("deliverables", "every required release deliverable exists", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : `${tree.length} deliverable files present`);
  const passed = items.filter((i) => i.pass).length;
  for (const it of items) {
    process.stdout.write(`${it.pass ? "PASS" : "FAIL"}  ${it.id.padEnd(20)} ${it.en}\n       ${it.detail}\n`);
  }
  process.stdout.write(`\n${passed}/${items.length} acceptance checks passed\n`);
  if (missing.length) process.stdout.write(`missing deliverable files: ${missing.join(", ")}\n`);
  if (passed !== items.length || missing.length) process.exit(1);
}

interface Resp {
  status: number;
  body: string;
}

async function get(url: string): Promise<Resp> {
  const r = await fetch(url);
  return { status: r.status, body: await r.text() };
}

async function post(url: string, body: unknown): Promise<Resp> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.text() };
}

async function startServer(): Promise<{ child: ReturnType<typeof spawn>; port: number; dir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-http-"));
  for (let port = 8161; port < 8199; port++) {
    const child = spawn(process.execPath, ["--no-warnings", "src/main.ts", "serve", "--port", String(port), "--data", dir], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "ignore"],
      detached: true,
    });
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 120));
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) return { child, port, dir };
      } catch {
        /* keep waiting */
      }
    }
    child.kill("SIGKILL");
  }
  throw new Error("could not start the workspace server");
}

main().catch((e) => {
  process.stderr.write("verify failed: " + (e as Error).stack + "\n");
  process.exit(1);
});
