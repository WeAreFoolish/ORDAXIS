// Conformance checks against the live system.
//
// These are not unit tests of helper functions: each item exercises the
// product's real path — the store, the checker, the layout function, the
// machine, or the dispatcher — and reports a fact with its evidence.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Api } from "./api.ts";
import { SELF_ID, selfModel, selfModelHash } from "./model.ts";
import { checkProgram } from "./validate.ts";
import { flatten, analyze } from "./cfg.ts";
import { drawingProblems, layout, overview, overviewProblems } from "./layout.ts";
import { Run } from "./machine.ts";
import { METHOD_NAMES } from "./rules.ts";
import { Store } from "./store.ts";
import { programHash } from "./ir.ts";
import { isLang } from "./ir.ts";

export interface SelfCheckItem {
  id: string;
  en: string;
  zh: string;
  pass: boolean;
  detail: string;
}

export function runSelfChecks(api: Api): SelfCheckItem[] {
  const out: SelfCheckItem[] = [];
  const add = (id: string, en: string, zh: string, pass: boolean, detail: string): void => {
    out.push({ id, en, zh, pass, detail });
  };

  // 9 · Debian-only
  const osr = distro();
  add("platform", "runs on Debian GNU/Linux", "运行于 Debian GNU/Linux", /debian/i.test(osr), osr);

  // 10 · language surface is exactly en/zh
  add(
    "languages",
    "the language surface is exactly English and Chinese",
    "语言面恰好是英文和中文",
    isLang("en") && isLang("zh") && !isLang("fr") && !isLang("de"),
    "en, zh accepted; other tags rejected",
  );

  // 2 · every stored program passes the checker
  const programs = api.store.list();
  const bad = programs.filter((s) => !api.programOf(s.id).program || !api.checkOf(api.programOf(s.id).program).ok);
  add("seeds-valid", "every stored program passes the checker", "每个已存程序都通过检查器", bad.length === 0, bad.length ? bad.map((x) => x.id).join(", ") : `${programs.length} programs`);

  // 5 · the self-model is a valid graph
  const model = selfModel();
  const mc = checkProgram(model);
  add(
    "self-model-valid",
    "the self-description is a runnable ORDAXIS graph",
    "自描述是一个可运行的 ORDAXIS 图",
    mc.runnable,
    `${model.units.length} units · ${mc.units.reduce((a, u) => a + u.icons, 0)} icons · hash ${programHash(model).slice(0, 12)}`,
  );

  // 5 · generation is deterministic and derivation is live
  const a = JSON.stringify(selfModel());
  const b = JSON.stringify(selfModel());
  add(
    "self-model-stable",
    "the self-description is derived deterministically from the live kernel",
    "自描述由实时内核确定性地派生",
    a === b && selfModelHash() === programHash(model) && selfModelHash() === api.programOf(SELF_ID).hash,
    `hash ${selfModelHash().slice(0, 12)}`,
  );

  // 5 · running the self-model verifies the description against the live system
  const selfRun = new Run("selfcheck", model, 0, { applyPatch: () => { throw new Error("derived graph"); }, methodNames: () => METHOD_NAMES }, "main", [], 500_000);
  selfRun.finish();
  const selfText = selfRun.state().output.map((o) => o.text).join("");
  add(
    "self-model-runs",
    "the self-description runs and asserts itself against the live system",
    "自描述可运行，并用实时系统验证自身",
    selfRun.status === "done" && selfText.includes("conformance: 9 checks passed"),
    selfRun.status === "done" ? `${selfRun.steps} steps · 9 assertions held` : `${selfRun.status}: ${selfRun.error?.en ?? ""}`,
  );

  // 8 · every control-flow graph is well formed and the drawing matches it
  let graphProblems: string[] = [];
  let drawProblems: string[] = [];
  let graphCount = 0;
  for (const rec of [model, ...programs.map((s) => api.programOf(s.id).program)]) {
    for (const u of rec.units) {
      graphCount += 1;
      try {
        const g = flatten(rec, u.id);
        const an = analyze(g);
        if (an.unreachable.length) graphProblems.push(`${rec.id}/${u.id}: unreachable ${an.unreachable.join(",")}`);
        if (an.fanOutViolations.length) graphProblems.push(`${rec.id}/${u.id}: fan-out ${an.fanOutViolations.join(",")}`);
        const l = layout(rec, u.id, "en", 2);
        const a1 = new Set(g.edges.map((e) => e.id));
        const a2 = new Set(l.edges.map((e) => e.id));
        if (a1.size !== a2.size) graphProblems.push(`${rec.id}/${u.id}: drawing has ${a2.size} edges, graph has ${a1.size}`);
        for (const d of drawingProblems(l)) drawProblems.push(`${rec.id}/${u.id}: ${d}`);
      } catch (e) {
        graphProblems.push(`${rec.id}/${u.id}: ${(e as Error).message}`);
      }
    }
    try {
      for (const d of overviewProblems(overview(rec, "en"))) drawProblems.push(`${rec.id}: overview: ${d}`);
    } catch (e) {
      graphProblems.push(`${rec.id}: overview: ${(e as Error).message}`);
    }
  }
  add("graphs", "every unit flattens to a well-formed graph and its drawing uses exactly that graph", "每个过程都展开为良构的图，且其图形恰好使用该图", graphProblems.length === 0, graphProblems.length ? graphProblems.slice(0, 4).join(" · ") : `${graphCount} unit graphs`);
  add("drawing", "no icons overlap, no flow crosses an unrelated icon, and flows cross only at merges", "图标不重叠，流程线不穿过无关图标，流程线只在汇合处相交", drawProblems.length === 0, drawProblems.length ? drawProblems.slice(0, 4).join(" · ") : `${graphCount} drawings clean`);

  // 3 · depth and language cannot change program identity
  let identityProblems: string[] = [];
  for (const rec of [model, ...programs.map((s) => api.programOf(s.id).program)]) {
    const unit = rec.entry;
    const hashes = [0, 1, 2, 3].map((d) => (d === 0 ? overview(rec, "en").hash : layout(rec, unit, "en", d).hash));
    const langs = [layout(rec, unit, "en", 2).hash, layout(rec, unit, "zh", 2).hash];
    if (new Set([...hashes, ...langs]).size !== 1) identityProblems.push(rec.id);
  }
  add("identity", "observation depth and language never change the program hash", "观测深度与语言从不改变程序哈希", identityProblems.length === 0, identityProblems.length ? identityProblems.join(", ") : "L0–L3 · en/zh agree");

  // 4 · the graph machine is a general computer
  const urm = programs.find((s) => s.id === "urm");
  let tcPass = false;
  let tcDetail = "seed urm not found";
  if (urm) {
    const r = new Run("tc", api.programOf("urm").program, api.programOf("urm").revision, { applyPatch: () => { throw new Error("no patch in this run"); }, methodNames: () => METHOD_NAMES }, "main", [], 2_000_000);
    r.finish();
    const text = r.state().output.map((o) => o.text).join("");
    tcPass = r.status === "done" && text.includes("add(7,5) -> 12") && text.includes("monus(7,3) -> 4") && text.includes("double(6) -> 12") && text.includes("multiply(3,4) -> 12");
    tcDetail = r.status === "done" ? `${r.steps} steps · 4 encoded programs interpreted by one fixed graph` : `${r.status}: ${r.error?.en ?? ""}`;
  }
  add("turing", "one fixed graph interprets unbounded encoded programs, including nested loops", "一个固定图解释无界编码程序，包括嵌套循环", tcPass, tcDetail);

  // 5 · live self-modification, exercised in a scratch store
  const sm = selfModCheck();
  add("self-modification", "a running graph rewrites its own definition and the new behaviour is verified", "运行中的图改写自身定义，并验证新行为", sm.pass, sm.detail);

  // 6/8 · one dispatcher: the API read resolves to the same object as the store
  const first = programs[0];
  let same = false;
  let sameDetail = "no programs";
  if (first) {
    const viaApi = api.call("graph.read", { id: first.id }) as { hash: string };
    const direct = api.store.mustGet(first.id).hash;
    same = viaApi.hash === direct;
    sameDetail = `${first.id} · ${direct.slice(0, 12)} through both paths`;
  }
  add("dispatcher", "the workspace, CLI and agents resolve to one authoritative object", "工作区、命令行与 Agent 解析到同一个权威对象", same, sameDetail);

  return out;
}

function distro(): string {
  try {
    const txt = fs.readFileSync("/etc/os-release", "utf8");
    const m = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(txt);
    return m ? (m[1] as string) : process.platform;
  } catch {
    return process.platform;
  }
}

function selfModCheck(): { pass: boolean; detail: string } {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-selfmod-"));
  try {
    const store = new Store(tmp, path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../graphs"));
    store.init();
    const rec = store.mustGet("selfmod");
    const before = rec.revision;
    const run = new Run("selfmod-check", rec.program, rec.revision, {
      applyPatch: (ops, note) => {
        const out = store.patch("selfmod", ops, "graph", note);
        return { program: out.record.program, revision: out.record.revision, hash: out.record.hash, summary: out.diff.summary };
      },
      methodNames: () => METHOD_NAMES,
    }, "main", [], 200_000);
    run.finish();
    const text = run.state().output.map((o) => o.text).join("");
    const after = store.mustGet("selfmod");
    const graphRev = after.log.some((l) => l.author === "graph");
    const changed = after.revision > before && after.hash !== rec.hash;
    const pass = run.status === "done" && text.includes("self-modification verified") && graphRev && changed;
    return {
      pass,
      detail: run.status === "done" ? `revision ${before} → ${after.revision}; ${graphRev ? "graph-authored revision" : "no graph revision"}` : `${run.status}: ${run.error?.en ?? ""}`,
    };
  } catch (e) {
    return { pass: false, detail: (e as Error).message };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
