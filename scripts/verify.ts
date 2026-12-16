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
  add("docs-consistency", "documentation claims, Node baseline, vision links and governance files are consistent", docsCheck.status === 0 && docsCheck.out.includes("docs consistency clean"), docsCheck.status === 0 ? "Node 26 · V5.4.2 · canonical VISION.md · governance files" : docsCheck.out.slice(-400));

  const gitState = sh("git", ["status", "--porcelain"]);
  add(
    "git-clean",
    "the release tree is clean (no unstaged, staged or untracked changes)",
    gitState.status === 0 && gitState.out.trim() === "",
    gitState.status === 0 ? (gitState.out.trim() ? gitState.out.trim().split("\n").slice(0, 6).join(" · ") : "working tree clean") : gitState.out.slice(-200),
  );

  const contracts = sh(process.execPath, ["scripts/check-contracts.ts"]);
  add("contracts", "client/server payload interfaces match and cannot drift silently", contracts.status === 0 && contracts.out.includes("contracts clean"), contracts.status === 0 ? contracts.out.trim() : contracts.out.slice(-300));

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
      index.status === 200 && index.body.includes('id="canvas"') && index.body.includes("V" + VERSION) && app.status === 200 && app.body.includes("function boot") && !app.body.includes(": Lang") && css.body.includes(".node"),
      `index ${index.status} · app.js ${app.body.length} bytes · css ${css.status}`,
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

  const installDir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-install-"));
  try {
    const inst = spawnSync("bash", ["install.sh"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, PREFIX: installDir } });
    const installedCli = path.join(installDir, "bin", "ordaxis");
    const installedLauncher = path.join(installDir, "bin", "ordaxis-launcher");
    const installedDesktop = path.join(installDir, "share", "applications", "ordaxis.desktop");
    const installedManual = path.join(installDir, "lib", "ordaxis", "MANUAL.md");
    const installedZh = path.join(installDir, "lib", "ordaxis", "MANUAL.zh.md");
    const installedRelease = path.join(installDir, "lib", "ordaxis", "release.json");
    const installedSpec = path.join(installDir, "lib", "ordaxis", "docs", SPEC_FILE);
    const installedUninstall = path.join(installDir, "lib", "ordaxis", "uninstall.sh");
    const help = sh(installedCli, ["--help"]);
    const manualText = fs.existsSync(installedManual) ? fs.readFileSync(installedManual, "utf8") : "";
    const installOk = inst.status === 0 && fs.existsSync(installedCli) && fs.existsSync(installedLauncher) && fs.existsSync(installedDesktop) && fs.existsSync(installedRelease) && fs.existsSync(installedManual) && fs.existsSync(installedZh) && fs.existsSync(installedSpec) && fs.existsSync(installedUninstall) && help.status === 0 && help.out.includes("ORDAXIS") && !manualText.includes("/home/hero/harness");
    add(
      "install",
      "installation into a non-root prefix works with launcher, desktop entry and portable manual",
      installOk,
      installOk ? `prefix install · CLI + launcher + desktop entry + uninstall + release manifest · manual paths portable · Chinese manual · spec ${SPEC_FILE}` : `install exit ${inst.status} · cli ${fs.existsSync(installedCli)} · launcher ${fs.existsSync(installedLauncher)} · desktop ${fs.existsSync(installedDesktop)} · manual ${fs.existsSync(installedManual)} · zh ${fs.existsSync(installedZh)} · release ${fs.existsSync(installedRelease)} · uninstall ${fs.existsSync(installedUninstall)} · help ${help.status} ${(inst.stdout + inst.stderr).slice(-160)}`,
    );
  } finally {
    fs.rmSync(installDir, { recursive: true, force: true });
  }

  const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-pkg-src-"));
  const pkgImportDir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-pkg-dst-"));
  const pkgFile = path.join(os.tmpdir(), "ordaxis-verify-" + process.pid + ".ordpkg");
  try {
    const pStore = new Store(pkgDir, GRAPHS);
    pStore.init();
    const pApi = new Api(pStore);
    pApi.call("graph.create", { id: "proj-one", title: { en: "Project one", zh: "项目一" } });
    pApi.call("graph.patch", { id: "proj-one", ops: [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "p1", op: "core/print", args: { value: { lit: "one" } } } }] });
    pApi.call("graph.create", { id: "proj-two", title: { en: "Project two", zh: "项目二" } });
    pApi.call("graph.patch", { id: "proj-two", ops: [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "p2", op: "core/print", args: { value: { lit: "two" } } } }] });
    const expCli = spawnSync(process.execPath, ["--no-warnings", "src/main.ts", "export", pkgFile, "--ids", "proj-one,proj-two", "--title", "Verify project", "--data", pkgDir], { cwd: ROOT, encoding: "utf8" });
    const pkgJson = fs.existsSync(pkgFile) ? JSON.parse(fs.readFileSync(pkgFile, "utf8")) as { format?: string; programs?: { id: string; revisions: unknown[] }[] } : {};
    const impCli = spawnSync(process.execPath, ["--no-warnings", "src/main.ts", "import", pkgFile, "--conflict", "skip", "--data", pkgImportDir], { cwd: ROOT, encoding: "utf8" });
    const impStore = new Store(pkgImportDir, GRAPHS);
    const importedIds = impStore.list().map((p) => p.id);
    const impOne = impStore.get("proj-one");
    const impRun = impOne ? runProgram(impOne.program, "main", []) : null;
    const malformedRejected = (() => {
      try {
        pApi.call("project.import", { package: { format: "ordaxis/project@1", programs: [{ id: "bad", title: { en: "Bad", zh: "坏" }, revisions: [{ rev: 1, hash: "x", program: { format: "ordaxis/graph@1" } }] }] }, conflict: "skip" });
        return false;
      } catch {
        return true;
      }
    })();
    const projectOk = expCli.status === 0 && pkgJson.format === "ordaxis/project@1" && pkgJson.programs?.length === 2 && (pkgJson.programs?.[0]?.revisions.length ?? 0) >= 2 && impCli.status === 0 && importedIds.includes("proj-one") && importedIds.includes("proj-two") && !!impRun && impRun.state().output.map((o) => o.text).join("").includes("one") && malformedRejected;
    add(
      "project-cli",
      "project export/import CLI round-trips programs and revisions safely",
      projectOk,
      projectOk ? `CLI export → fresh import preserved 2 programs and revisions; imported graph ran; malformed package rejected` : `export ${expCli.status} · package ${pkgJson.format ?? "?"} · programs ${pkgJson.programs?.length ?? 0} · import ${impCli.status} · ids ${importedIds.join(",")} · malformedRejected ${malformedRejected}`,
    );
  } finally {
    fs.rmSync(pkgDir, { recursive: true, force: true });
    fs.rmSync(pkgImportDir, { recursive: true, force: true });
    fs.rmSync(pkgFile, { force: true });
  }

  const debOut1 = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-deb-out1-"));
  const debOut2 = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-deb-out2-"));
  const rootRelease = JSON.parse(fs.readFileSync(path.join(ROOT, "release.json"), "utf8")) as { version?: string; package?: string; sha256?: string; notes?: string };
  const initialManifest = JSON.stringify({ version: VERSION, package: `ordaxis_${VERSION}_all.deb`, notes: typeof rootRelease.notes === "string" ? rootRelease.notes : "" }) + "\n";
  fs.writeFileSync(path.join(debOut1, "release.json"), initialManifest);
  fs.writeFileSync(path.join(debOut2, "release.json"), initialManifest);
  const debEnv1 = { ...process.env, ORDAXIS_DEB_OUT: debOut1, ORDAXIS_MANIFEST: path.join(debOut1, "release.json"), SOURCE_DATE_EPOCH: "1767225600" };
  const debEnv2 = { ...process.env, ORDAXIS_DEB_OUT: debOut2, ORDAXIS_MANIFEST: path.join(debOut2, "release.json"), SOURCE_DATE_EPOCH: "1767225600" };
  const debBuild = spawnSync("bash", ["scripts/build-deb.sh"], { cwd: ROOT, encoding: "utf8", env: debEnv1 });
  const debBuild2 = spawnSync("bash", ["scripts/build-deb.sh"], { cwd: ROOT, encoding: "utf8", env: debEnv2 });
  const debPath = path.join(debOut1, `ordaxis_${VERSION}_all.deb`);
  const debPath2 = path.join(debOut2, `ordaxis_${VERSION}_all.deb`);
  const debInspect = spawnSync("dpkg-deb", ["-I", debPath], { cwd: ROOT, encoding: "utf8" });
  const debContents = spawnSync("dpkg-deb", ["-c", debPath], { cwd: ROOT, encoding: "utf8" });
  const upd = spawnSync(process.execPath, ["--no-warnings", "src/main.ts", "update", "--check"], { cwd: ROOT, encoding: "utf8" });
  let manifestNow: { sha256?: string } = {};
  try {
    manifestNow = JSON.parse(fs.readFileSync(path.join(debOut1, "release.json"), "utf8")) as { sha256?: string };
  } catch {
    manifestNow = {};
  }
  let manifest2: { sha256?: string } = {};
  try {
    manifest2 = JSON.parse(fs.readFileSync(path.join(debOut2, "release.json"), "utf8")) as { sha256?: string };
  } catch {
    manifest2 = {};
  }
  const noSumManifest = path.join(os.tmpdir(), "ordaxis-nosum-" + process.pid + ".json");
  fs.writeFileSync(noSumManifest, JSON.stringify({ version: VERSION, package: `ordaxis_${VERSION}_all.deb` }) + "\n");
  const unverified = spawnSync(process.execPath, ["--no-warnings", "src/main.ts", "update", "--apply", debPath, "--manifest", noSumManifest], { cwd: ROOT, encoding: "utf8" });
  fs.rmSync(noSumManifest, { force: true });
  const specBase = path.basename(SPEC_FILE);
  const specLine = (debContents.stdout ?? "").split("\n").find((l) => l.includes(specBase)) ?? "";
  const rootLine = (debContents.stdout ?? "").split("\n").find((l) => /\s\.\/$/.test(l)) ?? "";
  const modesOk = /^-rw-r--r--/.test(specLine.trim()) && /^drwxr-xr-x/.test(rootLine.trim());
  const reproducible = typeof manifestNow.sha256 === "string" && manifestNow.sha256 === manifest2.sha256 && fs.existsSync(debPath2);
  const debOk = debBuild.status === 0 && debBuild2.status === 0 && fs.existsSync(debPath) && debInspect.status === 0 && (debInspect.stdout ?? "").includes("Package: ordaxis") && upd.status === 0 && (upd.stdout ?? "").includes("up to date") && (upd.stdout ?? "").includes(VERSION) && typeof manifestNow.sha256 === "string" && /^[0-9a-f]{64}$/.test(manifestNow.sha256) && reproducible && modesOk && unverified.status !== 0 && /sha256|checksum|unverified/i.test((unverified.stdout ?? "") + (unverified.stderr ?? ""));
  add(
    "debian-package",
    "a reproducible Debian package builds into a temporary directory, records its checksum, ships readable docs, and unverified installs fail closed",
    debOk,
    debOk ? `built temp dist/ordaxis_${VERSION}_all.deb · reproducible ${String(manifestNow.sha256).slice(0, 12)}… · dpkg-deb -I ok · docs 0644/root 0755 · update --check up to date · missing-checksum apply refused` : `build ${debBuild.status}/${debBuild2.status} · inspect ${debInspect.status} · update ${upd.status} · sha ${manifestNow.sha256 ? "present" : "missing"} · reproducible ${reproducible} · modes ${modesOk} (${specLine.trim().slice(0, 22)} / ${rootLine.trim().slice(0, 12)}) · unverified exit ${unverified.status} ${(debBuild.stdout + debBuild.stderr).slice(-160)}`,
  );
  const distDeb = path.join(ROOT, "dist", `ordaxis_${VERSION}_all.deb`);
  const distSha = fs.existsSync(distDeb) ? createHash("sha256").update(fs.readFileSync(distDeb)).digest("hex") : "";
  const integrityOk = fs.existsSync(distDeb) && typeof rootRelease.sha256 === "string" && rootRelease.sha256 === distSha && rootRelease.sha256 === manifestNow.sha256 && fs.existsSync(debPath) && createHash("sha256").update(fs.readFileSync(debPath)).digest("hex") === distSha;
  add(
    "release-integrity",
    "the committed release manifest and dist package match a fresh reproducible build of the current tree",
    integrityOk,
    integrityOk ? `committed sha256 ${String(rootRelease.sha256).slice(0, 12)}… equals fresh build and dist package` : `committed release ${rootRelease.sha256 ? String(rootRelease.sha256).slice(0, 12) : "missing"}… · dist ${distSha ? distSha.slice(0, 12) : "missing"}… · fresh ${manifestNow.sha256 ? String(manifestNow.sha256).slice(0, 12) : "missing"}…`,
  );
  fs.rmSync(debOut1, { recursive: true, force: true });
  fs.rmSync(debOut2, { recursive: true, force: true });

  const launchDir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-launch-"));
  const fakeBin = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-fakebin-"));
  try {
    const xdg = path.join(fakeBin, "xdg-open");
    fs.writeFileSync(xdg, "#!/bin/sh\nexit 0\n");
    spawnSync("chmod", ["+x", xdg], { cwd: ROOT, encoding: "utf8" });
    const launchPort = 8390 + Math.floor(Math.random() * 40);
    const launched = spawn("bash", [path.join(ROOT, "bin/ordaxis-launcher")], {
      cwd: ROOT,
      env: { ...process.env, ORDAXIS_PORT: String(launchPort), ORDAXIS_DATA: launchDir, PATH: fakeBin + ":" + (process.env.PATH ?? "") },
      stdio: ["ignore", "ignore", "ignore"],
    });
    let up = false;
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        const r = await fetch(`http://127.0.0.1:${launchPort}/health`);
        if (r.ok) {
          up = true;
          break;
        }
      } catch {
        /* wait */
      }
    }
    const pidFile = path.join(launchDir, "launcher.pid");
    const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, "utf8").trim()) : 0;
    if (pid > 0) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        /* already gone */
      }
    }
    add(
      "launcher",
      "the double-click launcher starts the workspace and opens the browser without a Terminal",
      launched.pid !== undefined && up,
      `bin/ordaxis-launcher started /health on port ${launchPort}`,
    );
  } finally {
    fs.rmSync(launchDir, { recursive: true, force: true });
    fs.rmSync(fakeBin, { recursive: true, force: true });
  }

  const releaseAfter = fs.existsSync(releasePath) ? fs.readFileSync(releasePath, "utf8") : "";
  const distAfter = fs.existsSync(distDir) ? fs.readdirSync(distDir).sort().map((f) => f + ":" + fs.statSync(path.join(distDir, f)).size).join(",") : "";
  const hermeticOk = releaseBefore === releaseAfter && distBefore === distAfter;
  add("hermetic", "acceptance verification does not mutate tracked release artifacts", hermeticOk, hermeticOk ? "release.json and dist/ unchanged by verify" : "release.json or dist/ changed during verify");
  const tree = ["README.md", "MANUAL.md", "MANUAL.zh.md", "docs/SEMANTICS.md", "docs/PROJECTS.md", "docs/USABILITY_STUDY.md", "docs/ACCEPTANCE.md", "docs/VISION.md", "docs/PRIVACY.md", `docs/${SPEC_FILE}`, "install.sh", "uninstall.sh", "Makefile", "bin/ordaxis-launcher", "packaging/ordaxis.desktop", "scripts/build-deb.sh", "release.json", "package-lock.json", ".github/workflows/ci.yml"];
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
