// ORDAXIS workspace.
//
// A view over the authoritative graph store. The diagram is drawn from
// /graph.view (derived layout), the inspector from /graph.explain, and every
// edit is an atomic /graph.patch. The workspace keeps no semantics of its own:
// no edge table, no local type checker, no second program representation.

type Lang = "en" | "zh";
type Theme = "minimal" | "dark" | "system" | "contrast";

interface I18n {
  en: string;
  zh: string;
}

interface ProgramSummary {
  id: string;
  title: I18n;
  revision: number;
  hash: string;
  units: number;
  icons: number;
  runnable: boolean;
  draft: boolean;
  task: I18n | null;
  author: string;
  note: string;
  derived?: boolean;
}

interface Port {
  name: string;
  x: number;
  y: number;
  side: "top" | "bottom" | "left" | "right";
}

interface LayoutNode {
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

interface LayoutEdge {
  id: string;
  from: string;
  port: string;
  to: string;
  points: [number, number][];
  label: string;
  kind: string;
}

interface LaidOut {
  unit: string;
  title: I18n;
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

interface UnitSummary {
  id: string;
  title: I18n;
  params: { name: string; ty: string }[];
  result: string;
  icons: number;
  calls: string[];
}

interface OverviewUnit {
  id: string;
  title: I18n;
  x: number;
  y: number;
  w: number;
  h: number;
  icons: number;
  entry: boolean;
  component?: string;
  componentTitle?: I18n;
  missing?: boolean;
}

interface Overview {
  id: string;
  hash: string;
  title: I18n;
  lang: Lang;
  units: OverviewUnit[];
  edges: { from: string; to: string; points: [number, number][]; missing?: boolean }[];
  width: number;
  height: number;
}

interface IconCheck {
  rule: string;
  type: string;
  signature: string;
  vars: Record<string, string>;
  detail: string;
}

interface Diagnostic {
  severity: string;
  rule: string;
  message: string;
  block?: string;
}

interface FrameView {
  unit: string;
  node: string;
  vars: Record<string, unknown>;
  into?: string;
}

interface RunState {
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

interface ViewBase {
  id: string;
  lang: Lang;
  depth: number;
  revision: number;
  hash: string;
  derived: boolean;
  title: I18n;
  entry: string;
  units: UnitSummary[];
  task: I18n | null;
  checks: { args: unknown[]; expect?: unknown }[];
  components?: { id: string; title: I18n; source: { id: string; hash: string; revision?: number }; units: string[] }[];
  diagnostics: Diagnostic[];
  runnable: boolean;
  replayable: boolean;
}

interface UnitView extends ViewBase {
  mode: "unit";
  unit: string;
  laidOut: LaidOut;
  icons: Record<string, IconCheck>;
  run: RunState | null;
}

interface OverviewView extends ViewBase {
  mode: "overview";
  overview: Overview;
  laidOut: null;
}

type ViewPayload = UnitView | OverviewView;

interface RegistryOp {
  name: string;
  cat: string;
  kind: "pure" | "effect";
  signature: string;
  params: { name: string; ty: string }[];
  result: string;
  law: string;
  doc: string;
}

interface Registry {
  lang: Lang;
  ops: RegistryOp[];
  categories: { id: string; ops: string[] }[];
}

interface Explain {
  id?: string;
  kind?: string;
  unit?: string;
  path?: string;
  rule?: string;
  ruleText?: string;
  type?: string;
  signature?: string;
  vars?: Record<string, string>;
  op?: string;
  callee?: string;
  args?: Record<string, Expr>;
  into?: string;
  cond?: Expr;
  whileExpr?: Expr;
  on?: Expr;
  valueExpr?: Expr;
  note?: I18n;
  blank?: { options?: string[] };
  arms?: { when: unknown; count: number }[];
  thenCount?: number;
  elseCount?: number;
  bodyCount?: number;
  diagnostics?: { severity: string; rule: string; message: string }[];
  error?: string;
}

type Expr = { lit: unknown } | { var: string } | { op: string; args: Expr[] };

interface Session {
  program: string | null;
  unit: string | null;
  depth: number;
  lang: Lang;
  note: string;
  selected: string | null;
  gentle: boolean;
  theme: Theme;
  updated: string;
  lastRun: { program: string; unit: string; args: unknown[]; step: number; status: string; hash: string; replayable?: boolean } | null;
}

interface SelfCheckItem {
  id: string;
  en: string;
  zh: string;
  pass: boolean;
  detail: string;
}

interface PatchResult {
  revision: number;
  hash: string;
  diff: { summary: string };
}

interface HistoryEntry {
  rev: number;
  hash: string;
  time: string;
  author: string;
  note: string;
  summary: string;
}

interface ApiFailure {
  code: string;
  message: string;
  messageZh: string;
  details: unknown;
}

const S = {
  lang: "en" as Lang,
  depth: 1,
  programId: "start",
  view: null as ViewPayload | null,
  list: [] as ProgramSummary[],
  lessons: [] as ProgramSummary[],
  unit: null as string | null,
  selected: null as string | null,
  explain: null as Explain | null,
  registry: null as Registry | null,
  runId: null as string | null,
  run: null as RunState | null,
  runArgs: [] as unknown[],
  checks: null as { ok: boolean; items: SelfCheckItem[] } | null,
  lessonResult: null as { pass: boolean; items: { args: unknown[]; expect: unknown; got: unknown; output: string; status: string; pass: boolean }[]; reason?: Diagnostic[] } | null,
  params: {} as Record<string, unknown>,
  favorites: [] as string[],
  recents: [] as string[],
  largeText: false,
  calm: false,
  theme: "minimal" as Theme,
  session: null as Session | null,
  pan: { x: 0, y: 0 },
  zoom: 1,
  needFit: true,
  focus: false,
  dict: {} as Record<string, string>,
  info: null as Record<string, unknown> | null,
  busy: false,
  cancelRequested: false,
  resume: null as { step: number; status: string; degraded?: boolean } | null,
  explainCache: new Map<string, Explain>(),
};

const NS = "http://www.w3.org/2000/svg";

function qs<T extends Element>(sel: string): T {
  const n = document.querySelector(sel);
  if (!n) throw new Error("missing element " + sel);
  return n as T;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt !== undefined) n.textContent = txt;
  return n;
}

function svg(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const n = document.createElementNS(NS, tag) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

class ApiErr extends Error {
  code: string;
  zh: string;
  constructor(e: ApiFailure) {
    super(e.message);
    this.code = e.code;
    this.zh = e.messageZh;
  }
}

async function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/api/call", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, params }),
  });
  const body = (await res.json()) as { ok: boolean; result?: T; error?: ApiFailure };
  if (!body.ok) throw new ApiErr(body.error ?? { code: "E-API", message: "request failed", messageZh: "请求失败", details: null });
  if (body.result === undefined) throw new Error("empty response");
  return body.result;
}

function t(key: string, vars: Record<string, string | number> = {}): string {
  let s = S.dict[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace("{" + k + "}", String(v));
  return s;
}

function friendlyDiagnostic(rule: string, message: string): string {
  if (rule === "W11") return S.lang === "zh" ? "这个图标还是空的，请为它选择一个算子。" : "This icon is still blank. Choose an operator for it.";
  if (rule === "W8" || /expects .* found/i.test(message) || /type/i.test(message)) {
    if (S.lang === "zh") return "这里的两个值类型不一致，不能直接放在一起。请检查参数或结果类型。";
    return "Two values here have different types, so they cannot be combined. Check the arguments or the result type.";
  }
  if (rule === "W9") return S.lang === "zh" ? "这个名字在使用前还没有被赋值。请先加一步给它一个值。" : "A name is used before it has a value on this path. Add a step that gives it a value first.";
  if (rule === "W5") return S.lang === "zh" ? "这条路径没有以“结束”图标收尾，机器不知道该返回什么。" : "This path does not end with a Return icon, so the machine cannot know what to deliver.";
  if (rule === "W6") return S.lang === "zh" ? "这个图标需要一个有效的算子，且参数要匹配。" : "This icon needs a valid operator with matching arguments.";
  if (rule === "W7") return S.lang === "zh" ? "这个调用和所调用过程的参数不一致。" : "This call does not match the called unit's parameters.";
  if (rule === "W4") return S.lang === "zh" ? "“结束”图标必须是所在分支的最后一个图标。" : "A Return icon must be the last icon in its branch.";
  if (rule === "W3") return S.lang === "zh" ? "这个过程或分支还是空的，请先添加一个图标。" : "This unit or branch is empty. Add an icon first.";
  if (rule === "W2") return S.lang === "zh" ? "有两个图标使用了同一个编号。" : "Two icons share the same id.";
  if (rule === "W1") return S.lang === "zh" ? "程序或过程的基本信息不完整，请检查名称、标题和入口。" : "The program or unit description is incomplete. Check names, titles and entry.";
  if (rule === "W10") return S.lang === "zh" ? "分情况的字面量有重复或类型不一致。" : "The case arms have duplicate or mismatched literals.";
  return S.lang === "zh" ? `这里需要检查：${message}` : `Please check this icon: ${message}`;
}

function pick(i: I18n | null | undefined): string {
  if (!i) return "";
  return S.lang === "zh" ? i.zh : i.en;
}

function short(hash: string): string {
  return hash.slice(0, 10);
}

function trunc(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function showVal(v: unknown): string {
  if (v === null || v === undefined) return "·";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return "[" + v.map(showVal).join(" ") + "]";
  const o = v as { $int?: string };
  if (typeof o.$int === "string" && Object.keys(o).length === 1) return o.$int;
  if (typeof v === "object") {
    const parts = Object.keys(v).sort().map((k) => k + ": " + showVal((v as Record<string, unknown>)[k]));
    return "{" + parts.join(", ") + "}";
  }
  return String(v);
}

function toast(msg: string, bad = false): void {
  const el = qs<HTMLDivElement>("#toast");
  el.textContent = msg;
  el.className = "toast" + (bad ? " bad" : "");
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.hidden = true;
  }, 5200);
}
let toastTimer = 0;

function loadPrefs(): void {
  try {
    S.favorites = JSON.parse(localStorage.getItem("ordaxis.favorites") ?? "[]") as string[];
    S.recents = JSON.parse(localStorage.getItem("ordaxis.recents") ?? "[]") as string[];
    S.largeText = localStorage.getItem("ordaxis.largeText") === "1";
    S.calm = localStorage.getItem("ordaxis.calm") === "1";
  } catch {
    S.favorites = [];
    S.recents = [];
    S.largeText = false;
    S.calm = false;
  }
}

function savePrefs(): void {
  try {
    localStorage.setItem("ordaxis.favorites", JSON.stringify(S.favorites));
    localStorage.setItem("ordaxis.recents", JSON.stringify(S.recents));
    localStorage.setItem("ordaxis.largeText", S.largeText ? "1" : "0");
    localStorage.setItem("ordaxis.calm", S.calm ? "1" : "0");
  } catch {
    /* preferences are optional */
  }
}

async function boot(): Promise<void> {
  try {
    loadPrefs();
    document.body.classList.toggle("big-text", S.largeText);
    const [session, info] = await Promise.all([call<Session>("session.get"), call<Record<string, unknown>>("system.info")]);
    S.session = session;
    S.info = info;
    applyTheme(session.theme ?? "minimal");
    if (session.updated) S.calm = session.gentle === true;
    document.body.classList.toggle("gentle", S.calm);
    const browserLang: Lang = (navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en";
    const lang: Lang = session.updated ? (session.lang === "zh" ? "zh" : "en") : browserLang;
    const qp = new URLSearchParams(location.search);
    const qDepth = qp.get("depth");
    S.depth = qDepth !== null ? Math.max(0, Math.min(3, Number(qDepth))) : S.calm ? 1 : typeof session.depth === "number" ? Math.max(0, Math.min(3, session.depth)) : 1;
    const qLang = qp.get("lang");
    await loadLang(qLang === "zh" ? "zh" : qLang === "en" ? "en" : lang);
    await Promise.all([loadRegistry(), loadPrograms()]);
    const qProgram = qp.get("program");
    const fallback = S.list.find((p) => p.id === "start")?.id ?? S.list.find((p) => !p.derived)?.id ?? S.list[0]?.id ?? "start";
    const pid = qProgram && S.list.some((p) => p.id === qProgram) ? qProgram : session.program && S.list.some((p) => p.id === session.program) ? session.program : fallback;
    const sameProgram = session.program === pid;
    await openProgram(pid, {
      unit: qp.get("unit") ?? (sameProgram ? session.unit ?? undefined : undefined),
      select: sameProgram ? session.selected ?? undefined : undefined,
      quiet: true,
    });
    const lr = session.lastRun;
    if (lr && lr.program === pid && S.view) {
      const u = S.view.units.find((x) => x.id === S.unit);
      if (u) {
        u.params.forEach((p, i) => {
          const a = lr.args[i];
          if (a === undefined) return;
          S.params[p.name] = a;
        });
        renderRun();
      }
    }
    const noteEl = qs<HTMLTextAreaElement>("#pauseNote");
    noteEl.value = session.note;
    if (
      session.lastRun &&
      session.lastRun.program === pid &&
      session.lastRun.step > 0 &&
      session.lastRun.status !== "done" &&
      S.view &&
      S.view.replayable
    ) {
      const sameGraph = session.lastRun.hash === S.view.hash;
      S.resume = { step: session.lastRun.step, status: session.lastRun.status, degraded: !sameGraph };
      renderResume();
    }
    wire();
    watchEvents();
  } catch (e) {
    const el = qs<HTMLDivElement>("#canvas");
    el.textContent = "ORDAXIS could not start: " + (e as Error).message;
  }
}

function applyTheme(theme: Theme): void {
  const valid: Theme[] = ["minimal", "dark", "system", "contrast"];
  S.theme = valid.includes(theme) ? theme : "minimal";
  document.documentElement.dataset.theme = S.theme;
  const sel = document.querySelector<HTMLSelectElement>("#theme");
  if (sel) sel.value = S.theme;
}

async function setTheme(theme: Theme): Promise<void> {
  applyTheme(theme);
  if (S.session) S.session.theme = S.theme;
  try {
    const s = await call<Session>("session.put", { theme: S.theme });
    S.session = s;
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  }
}

async function loadLang(lang: Lang): Promise<void> {
  const res = await fetch("/i18n/" + lang + ".json");
  S.dict = (await res.json()) as Record<string, string>;
  S.lang = lang;
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.body.dataset.lang = lang;
  qs<HTMLSelectElement>("#lang").value = lang;
  const themeLabel = document.querySelector<HTMLElement>("#themeLabel");
  if (themeLabel) themeLabel.textContent = t("theme");
  const themeSel = document.querySelector<HTMLSelectElement>("#theme");
  if (themeSel) {
    const labels: Record<Theme, string> = {
      minimal: t("themeMinimal"),
      dark: t("themeDark"),
      system: t("themeSystem"),
      contrast: t("themeContrast"),
    };
    for (const opt of Array.from(themeSel.options)) opt.textContent = labels[opt.value as Theme] ?? opt.textContent;
    themeSel.value = S.theme;
  }
}

async function loadRegistry(): Promise<void> {
  S.registry = await call<Registry>("system.registry", { lang: S.lang });
}

async function loadPrograms(): Promise<void> {
  const all = await call<ProgramSummary[]>("graph.list");
  S.list = all;
  S.lessons = all.filter((p) => p.task !== null);
}

function sortedPrograms(): ProgramSummary[] {
  const order = (p: ProgramSummary): number => (p.id === "start" ? 0 : 1);
  return S.list
    .filter((p) => p.task === null && !p.derived)
    .slice()
    .sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id));
}

function systemEntry(): ProgramSummary | null {
  const sys = S.list.find((p) => p.derived);
  return sys ?? null;
}

async function openProgram(id: string, opts: { unit?: string; select?: string; quiet?: boolean } = {}): Promise<void> {
  S.programId = id;
  S.selected = null;
  S.explain = null;
  S.lessonResult = null;
  S.run = null;
  S.runId = null;
  S.runArgs = [];
  S.resume = null;
  S.needFit = true;
  S.params = {};
  const p = S.list.find((x) => x.id === id);
  const unit = opts.unit && p ? opts.unit : undefined;
  try {
    let v: ViewPayload;
    try {
      v = await call<ViewPayload>("graph.view", { id, unit, depth: S.depth, lang: S.lang });
    } catch (e) {
      // A restored unit may no longer exist in this revision; fall back to the
      // program's entry unit rather than refusing to open the program.
      if (!unit) throw e;
      v = await call<ViewPayload>("graph.view", { id, depth: S.depth, lang: S.lang });
    }
    S.view = v;
    S.unit = v.mode === "unit" ? v.unit : v.entry;
    initParams();
    if (opts.select && v.mode === "unit" && v.laidOut.nodes.some((n) => n.block === opts.select)) {
      await selectIcon(opts.select, true);
    }
    renderAll();
    if (!opts.quiet) saveSession();
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  }
}

async function refreshView(): Promise<void> {
  if (!S.view) return;
  const v = await call<ViewPayload>("graph.view", { id: S.programId, unit: S.unit, depth: S.depth, lang: S.lang });
  S.view = v;
  if (v.mode === "unit") S.unit = v.unit;
  if (S.selected && v.mode === "unit" && !v.laidOut.nodes.some((n) => n.block === S.selected)) {
    S.selected = null;
    S.explain = null;
  }
  renderAll();
}

function initParams(): void {
  if (!S.view) return;
  const u = S.view.units.find((x) => x.id === S.unit);
  if (!u) return;
  const defaults = S.view.checks[0]?.args ?? [];
  for (let i = 0; i < u.params.length; i++) {
    const prm = u.params[i] as { name: string; ty: string };
    if (prm.name in S.params) continue;
    const d = defaults[i];
    S.params[prm.name] = d !== undefined ? d : defaultFor(prm.ty);
  }
}

function paramValues(): unknown[] {
  if (!S.view) return [];
  const u = S.view.units.find((x) => x.id === S.unit);
  if (!u) return [];
  return u.params.map((p) => {
    const v = S.params[p.name];
    return v === undefined ? defaultFor(p.ty) : v;
  });
}

/* ------------------------------------------------------------------ view */

function renderAll(): void {
  renderChrome();
  renderRail();
  renderUnits();
  renderStage();
  renderCanvas();
  renderInspector();
  renderRun();
  renderResume();
}

function renderChrome(): void {
  qs<HTMLButtonElement>("#next").textContent = t("nextStep");
  qs<HTMLButtonElement>("#step25").textContent = t("step25");
  qs<HTMLButtonElement>("#finish").textContent = t("finish");
  qs<HTMLButtonElement>("#reset").textContent = t("reset");
  qs<HTMLButtonElement>("#focus").textContent = S.focus ? t("focusExit") : t("focus");
  qs<HTMLButtonElement>("#selfcheck").textContent = t("runConformance");
  qs<HTMLButtonElement>("#saveNote").textContent = t("saveNote");
  qs<HTMLElement>("#programsTitle").textContent = t("programs");
  qs<HTMLElement>("#lessonsTitle").textContent = t("exercises");
  qs<HTMLElement>("#systemTitle").textContent = t("system");
  qs<HTMLElement>("#inspectorTitle").textContent = t("inspector");
  qs<HTMLElement>("#noteLabel").textContent = t("note");
  qs<HTMLTextAreaElement>("#pauseNote").placeholder = t("noteHint");
  qs<HTMLElement>("#outLabel").textContent = t("output");
  qs<HTMLElement>("#varsLabel").textContent = t("variables");
  qs<HTMLElement>("#ghostHint").textContent = S.depth === 0 ? t("depthHint") : "";
  for (const b of document.querySelectorAll<HTMLButtonElement>("#depth button")) {
    b.classList.toggle("on", Number(b.dataset.depth) === S.depth);
  }
  qs<HTMLSelectElement>("#lang").value = S.lang;
  const themeSel = document.querySelector<HTMLSelectElement>("#theme");
  if (themeSel) themeSel.value = S.theme;
  const fbtn = document.querySelector<HTMLButtonElement>("#fontToggle");
  if (fbtn) fbtn.classList.toggle("on", S.largeText);
  const cbtn = document.querySelector<HTMLButtonElement>("#calmToggle");
  if (cbtn) {
    cbtn.textContent = S.calm ? t("calmExit") : t("calm");
    cbtn.classList.toggle("on", S.calm);
    cbtn.title = t("helpCalm");
  }
  renderNoteQuick();
}

function renderRail(): void {
  const box = qs<HTMLDivElement>("#programs");
  box.replaceChildren();
  for (const p of sortedPrograms()) {
    const b = h("button", "item" + (p.id === S.programId ? " on" : ""));
    const tt = h("div", "t", pick(p.title));
    tt.title = pick(p.title);
    b.append(tt);
    b.append(h("div", "m", `${p.icons} ${t("icons")} · ${p.units} ${t("units")} · ${t("revision")} ${p.revision}`));
    b.addEventListener("click", () => void openProgram(p.id));
    box.append(b);
  }
  const sys = systemEntry();
  if (sys) {
    const b = h("button", "item" + (sys.id === S.programId ? " on" : ""));
    b.append(h("div", "t", pick(sys.title)));
    b.append(h("div", "m", `${t("derived")} · ${sys.icons} ${t("icons")}`));
    b.addEventListener("click", () => void openProgram(sys.id));
    box.append(b);
  }

  const ex = qs<HTMLDivElement>("#lessons");
  ex.replaceChildren();
  for (const p of S.lessons) {
    const b = h("button", "item" + (p.id === S.programId ? " on" : ""));
    b.append(h("div", "t", pick(p.title)));
    const meta = h("div", "m", `${p.draft ? t("blankOne") : t("runnable")} · ${t("revision")} ${p.revision}`);
    b.append(meta);
    b.addEventListener("click", () => void openProgram(p.id));
    ex.append(b);
  }
  qs<HTMLElement>("#lessonsSec").hidden = S.lessons.length === 0;

  const checks = qs<HTMLDivElement>("#checks");
  checks.replaceChildren();
  if (!S.checks) {
    checks.append(h("div", "meta", S.lang === "zh" ? "检查图、自描述、图灵完备、自修改与身份。" : "Checks the graphs, the self-model, Turing completeness, self-modification and identity."));
  } else {
    for (const it of S.checks.items) {
      const row = h("div", "check-row " + (it.pass ? "ok" : "bad"));
      row.append(h("span", "dot"));
      const wrap = h("span");
      wrap.append(h("span", "", S.lang === "zh" ? it.zh : it.en));
      wrap.append(h("span", "why", it.detail));
      row.append(wrap);
      checks.append(row);
    }
  }
}

function renderUnits(): void {
  const nav = qs<HTMLElement>("#units");
  nav.replaceChildren();
  if (!S.view) return;
  if (S.view.mode === "overview") {
    const b = h("button", "on", t("overview"));
    b.addEventListener("click", () => setDepth(1));
    nav.append(b);
    return;
  }
  for (const u of S.view.units) {
    const b = h("button", u.id === S.unit ? "on" : "", u.id);
    b.title = `${u.id}(${u.params.map((p) => p.name + ": " + p.ty).join(", ")}) → ${u.result}`;
    b.addEventListener("click", () => void setUnit(u.id));
    nav.append(b);
  }
}

function renderStage(): void {
  if (!S.view) return;
  qs<HTMLElement>("#progTitle").textContent = pick(S.view.title);
  const count = S.view.units.reduce((a, u) => a + u.icons, 0);
  const meta = [
    `${S.view.id}`,
    `${t("revision")} ${S.view.revision}`,
    `${S.view.units.length} ${t("units")}`,
    `${count} ${t("icons")}`,
    S.view.derived ? t("derived") : S.view.runnable ? t("ready") : t("notRunnable"),
  ];
  if (S.view.mode === "unit") {
    const st = S.view.laidOut.stats;
    meta.push(`${st.nodes} nodes · ${st.edges} flows · ${st.backEdges} back`);
  }
  qs<HTMLElement>("#progMeta").textContent = meta.join(" · ");
  const task = qs<HTMLDivElement>("#taskBox");
  if (S.view.task) {
    task.hidden = false;
    task.replaceChildren();
    task.append(h("div", "th", t("task")));
    task.append(h("div", "", pick(S.view.task)));
    if (S.view.checks.length) task.append(h("div", "meta", `${S.view.checks.length} ${t("checks")}`));
  } else task.hidden = true;

  qs<HTMLElement>("#hashMeta").textContent = `sha256 ${short(S.view.hash)} · ${t("graphRevision", { rev: S.view.revision })}`;
  qs<HTMLElement>("#ghostHint").textContent = S.view.mode === "overview" ? t("depthHint") : t("panHint");

  const banner = qs<HTMLDivElement>("#banner");
  const diag = S.view.diagnostics.find((d) => d.severity === "error") ?? S.view.diagnostics.find((d) => d.severity === "draft");
  if (diag) {
    banner.hidden = false;
    banner.className = "banner " + (diag.severity === "error" ? "bad" : "warm");
    banner.replaceChildren();
    const left = h("span", "", friendlyDiagnostic(diag.rule, diag.message));
    banner.append(left);
    banner.append(h("span", "spacer"));
    if (diag.block) {
      const go = h("button", "ghost small", t("selectIcon"));
      go.addEventListener("click", () => void selectIcon(diag.block as string));
      banner.append(go);
    }
  } else {
    banner.hidden = true;
    banner.replaceChildren();
  }
}

/* ------------------------------------------------------------------ canvas */

function renderCanvas(): void {
  const canvas = qs<HTMLDivElement>("#canvas");
  canvas.replaceChildren();
  if (!S.view) return;
  const svgRoot = svg("svg");
  const world = svg("g", { class: "world" });
  svgRoot.append(world);
  const defs = svg("defs");
  for (const [id, cls] of [["arrow", "#9d9789"], ["arrowY", "#71896b"], ["arrowN", "#a67c6d"], ["arrowC", "#7c8194"], ["arrowL", "#a49a83"]] as [string, string][]) {
    const m = svg("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" });
    m.append(svg("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: cls }));
    defs.append(m);
  }
  svgRoot.append(defs);
  canvas.append(svgRoot);

  if (S.view.mode === "overview") {
    drawOverview(world, S.view.overview);
  } else {
    drawUnit(world, S.view.laidOut);
  }

  const apply = (): void => {
    world.setAttribute("transform", `translate(${S.pan.x} ${S.pan.y}) scale(${S.zoom})`);
  };
  apply();
  if (S.needFit) {
    S.needFit = false;
    const w = S.view.mode === "overview" ? S.view.overview.width : S.view.laidOut.width;
    const hh = S.view.mode === "overview" ? S.view.overview.height : S.view.laidOut.height;
    fit(w, hh);
    apply();
  }
  let drag: { x: number; y: number; px: number; py: number } | null = null;
  // Assign handlers as properties so repeated renders replace them instead of
  // stacking duplicate listeners on the same canvas element.
  canvas.onpointerdown = (ev) => {
    if (ev.target instanceof SVGElement && ev.target.closest(".node, .ov-card")) return;
    drag = { x: ev.clientX, y: ev.clientY, px: S.pan.x, py: S.pan.y };
    canvas.setPointerCapture(ev.pointerId);
  };
  canvas.onpointermove = (ev) => {
    if (!drag) return;
    S.pan.x = drag.px + (ev.clientX - drag.x);
    S.pan.y = drag.py + (ev.clientY - drag.y);
    apply();
  };
  canvas.onpointerup = () => {
    drag = null;
  };
  canvas.onpointercancel = () => {
    drag = null;
  };
  canvas.onwheel = (ev) => {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAt(ev.clientX, ev.clientY, factor, apply);
  };
}

function fit(w: number, hh: number): void {
  const canvas = qs<HTMLDivElement>("#canvas");
  const cw = canvas.clientWidth || 900;
  const ch = canvas.clientHeight || 600;
  if (S.depth <= 1) {
    // The overview and the silhouette show the whole shape first.
    const z = Math.min((cw - 44) / Math.max(1, w), (ch - 56) / Math.max(1, hh));
    S.zoom = Math.max(0.2, Math.min(1.2, z));
    S.pan.x = Math.max(16, (cw - w * S.zoom) / 2);
    S.pan.y = Math.max(16, (ch - hh * S.zoom) / 2);
    return;
  }
  // Detail levels keep text legible and start at the top; use fit/pan for the
  // whole picture.
  let z = Math.min(1, (cw - 64) / Math.max(1, w));
  if (hh * z <= ch - 56) z = Math.min(z, (ch - 56) / Math.max(1, hh));
  S.zoom = Math.max(0.55, Math.min(1.25, z));
  S.pan.x = Math.max(20, (cw - w * S.zoom) / 2);
  S.pan.y = hh * S.zoom <= ch - 56 ? (ch - hh * S.zoom) / 2 : 20;
}

function zoomAt(clientX: number, clientY: number, factor: number, apply: () => void): void {
  const canvas = qs<HTMLDivElement>("#canvas");
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  const before = S.zoom;
  S.zoom = Math.max(0.25, Math.min(2.2, S.zoom * factor));
  const k = S.zoom / before;
  S.pan.x = mx - (mx - S.pan.x) * k;
  S.pan.y = my - (my - S.pan.y) * k;
  apply();
}

function shapePath(shape: string, w: number, hh: number): string {
  switch (shape) {
    case "begin":
      return rounded(w, hh, Math.min(hh / 2, 18));
    case "end":
      return `M0,0 H${w} V${hh - 20} L${w / 2},${hh} L0,${hh - 20} Z`;
    case "question":
      return `M0,0 H${w - 24} L${w},24 V${hh} H0 Z`;
    case "select":
      return `M0,0 H${w - 26} L${w},${hh / 2} L${w - 26},${hh} H0 Z`;
    case "loop":
      return `M10,0 H${w - 10} L${w},${hh / 2} L${w - 10},${hh} H10 L0,${hh / 2} Z`;
    default:
      return rounded(w, hh, 8);
  }
}

function rounded(w: number, hh: number, r: number): string {
  return `M${r},0 H${w - r} Q${w},0 ${w},${r} V${hh - r} Q${w},${hh} ${w - r},${hh} H${r} Q0,${hh} 0,${hh - r} V${r} Q0,0 ${r},0 Z`;
}

function drawUnit(world: SVGElement, l: LaidOut): void {
  const run = S.run && S.run.hash === l.hash && (!S.run.current || S.run.current.unit === l.unit) ? S.run : null;
  const edgeLayer = svg("g");
  const nodeLayer = svg("g");
  world.append(edgeLayer, nodeLayer);

  for (const e of l.edges) {
    const pts = e.points.map((p) => p.join(",")).join(" ");
    if (e.points.length === 0) continue;
    const cls = `edge ${e.kind}`;
    const line = svg("polyline", { points: pts, class: cls });
    if (S.depth >= 2) {
      const marker = e.kind === "yes" ? "arrowY" : e.kind === "no" ? "arrowN" : e.kind === "case" ? "arrowC" : e.kind === "loop-back" ? "arrowL" : "arrow";
      line.setAttribute("marker-end", `url(#${marker})`);
    }
    edgeLayer.append(line);
    if (S.depth >= 3 && e.label) {
      const p = e.points[0] as [number, number];
      const lbl = svg("text", { x: p[0] + 7, y: p[1] + (e.kind === "no" ? 15 : -6), class: "edge-label" });
      lbl.textContent = e.label;
      edgeLayer.append(lbl);
    }
  }

  for (const n of l.nodes) {
    const g = svg("g", { class: "node kind-" + n.kind, transform: `translate(${n.x} ${n.y})` });
    const current = !!run && run.current?.node === n.id;
    const sel = !!n.block && n.block === S.selected;
    const blank = !!n.block && S.view?.mode === "unit" && S.view.icons[n.block]?.detail === "blank";
    const flagged = !!n.block && S.view?.diagnostics.some((d) => d.block === n.block && d.severity === "error");
    if (sel) g.classList.add("sel");
    if (current) g.classList.add("current");
    if (blank) g.classList.add("blank");
    if (flagged) g.classList.add("flagged");
    if (current) {
      const halo = svg("rect", { x: -5, y: -5, width: n.w + 10, height: n.h + 10, rx: 12, class: "halo" });
      g.append(halo);
    }
    const shape = n.shape === "action" || n.shape === "call" ? "action" : n.shape;
    g.append(svg("path", { d: shapePath(shape, n.w, n.h), class: "box" }));
    if (n.shape === "call") {
      g.append(svg("line", { x1: 10, y1: 9, x2: 10, y2: n.h - 9, stroke: "#8a857a", "stroke-width": 1.2 }));
      g.append(svg("line", { x1: n.w - 10, y1: 9, x2: n.w - 10, y2: n.h - 9, stroke: "#8a857a", "stroke-width": 1.2 }));
    }
    const title = svg("text", { x: 15, y: n.h >= 56 ? 26 : 22, class: "ttl" });
    title.textContent = trunc(n.title || " ", 40);
    const full = svg("title");
    full.textContent = n.title + (n.sub ? "\n" + n.sub : "") + (n.rule ? "\n" + n.rule : "");
    title.append(full);
    g.append(title);
    if (S.depth >= 2 && n.sub) {
      const sub = svg("text", { x: 15, y: 45, class: "sub" });
      sub.textContent = trunc(n.sub, 46);
      g.append(sub);
    }
    if (S.depth >= 3 && n.rule) {
      const tag = svg("text", { x: n.w - 11, y: n.h - 8, class: "tag", "text-anchor": "end" });
      tag.textContent = n.rule;
      g.append(tag);
    }
    if (run && run.counts[n.id] && S.depth >= 3) {
      const c = svg("text", { x: n.w - 12, y: 15, class: "cnt", "text-anchor": "end" });
      c.textContent = "×" + run.counts[n.id];
      g.append(c);
    }
    if (run && S.depth >= 3 && n.h >= 52) {
      const obs = run.observations[n.id];
      if (obs) {
        const o = svg("text", { x: 14, y: n.h - 9, class: "obs" });
        o.textContent = trunc(obs.label + " = " + showVal(obs.value), 38);
        g.append(o);
      }
    }
    if (S.depth >= 3) {
      for (const p of n.ports) {
        g.append(svg("circle", { cx: p.x - n.x, cy: p.y - n.y, r: 2.6, class: "port" + (current ? " on" : "") }));
      }
    }
    if (n.block) {
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", n.title + (n.rule ? " · " + n.rule : ""));
      g.addEventListener("click", (ev) => {
        ev.stopPropagation();
        void selectIcon(n.block as string);
      });
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          void selectIcon(n.block as string);
        }
      });
    }
    nodeLayer.append(g);
  }
}

function drawOverview(world: SVGElement, o: Overview): void {
  const edgeLayer = svg("g");
  const nodeLayer = svg("g");
  world.append(edgeLayer, nodeLayer);
  for (const e of o.edges) {
    const line = svg("polyline", { points: e.points.map((p) => p.join(",")).join(" "), class: "ov-edge" });
    line.setAttribute("marker-end", "url(#arrow)");
    edgeLayer.append(line);
  }
  for (const u of o.units) {
    const g = svg("g", { class: "ov-card" + (u.entry ? " entry" : ""), transform: `translate(${u.x} ${u.y})` });
    g.append(svg("rect", { x: 0, y: 0, width: u.w, height: u.h, rx: 10, class: "box" }));
    const tt = svg("text", { x: 14, y: 27, class: "ttl" });
    tt.textContent = trunc(pick(u.title), 38);
    g.append(tt);
    const sub = svg("text", { x: 14, y: 48, class: "sub" });
    sub.textContent = u.id + (u.component ? " · " + pick(u.componentTitle) : "") + (u.entry ? " · entry" : "");
    g.append(sub);
    const cnt = svg("text", { x: u.w - 14, y: u.h - 12, class: "cnt", "text-anchor": "end" });
    cnt.textContent = `${u.icons} ${t("icons")}`;
    g.append(cnt);
    const tag = svg("text", { x: 14, y: u.h - 12, class: "cnt" });
    tag.textContent = "→ " + t("open");
    g.append(tag);
    g.addEventListener("click", () => {
      S.unit = u.id;
      void setDepth(1);
    });
    nodeLayer.append(g);
  }
}

/* ------------------------------------------------------------------ selection */

async function selectIcon(block: string, quiet = false): Promise<void> {
  if (!S.view || S.view.mode !== "unit") return;
  S.selected = block;
  const key = S.view.hash + "|" + block + "|" + S.lang;
  let ex = S.explainCache.get(key);
  if (!ex) {
    ex = await call<Explain>("graph.explain", { id: S.programId, block, lang: S.lang });
    S.explainCache.set(key, ex);
  }
  if (ex.error || !ex.kind) {
    S.selected = null;
    S.explain = null;
    renderCanvas();
    renderInspector();
    return;
  }
  S.explain = ex;
  renderCanvas();
  renderInspector();
  if (!quiet) saveSession();
}

function clearSelection(): void {
  S.selected = null;
  S.explain = null;
  renderCanvas();
  renderInspector();
  saveSession();
}

/* ------------------------------------------------------------------ inspector */

function renderInspector(): void {
  const box = qs<HTMLDivElement>("#inspector");
  box.replaceChildren();
  if (!S.view) return;
  if (!S.selected || !S.explain || S.explain.error || S.view.mode !== "unit") {
    renderProgramCard(box);
    return;
  }
  const ex = S.explain;
  const icon = S.view.icons[S.selected] ?? null;
  const head = h("div", "sec");
  head.append(h("div", "meta", `${ex.kind ?? ""} · ${S.selected}`));
  const bound = boundOpExpr(ex);
  let signature = icon?.signature ?? ex.signature ?? "";
  if (bound) {
    const inner = S.registry?.ops.find((o) => o.name === bound.op);
    if (inner) signature = inner.signature;
  }
  const adv = h("details", "adv");
  adv.append(h("summary", "", t("advanced")));
  const kv = h("div", "kv");
  const ruleRow = h("div", "k", t("rule"));
  const ruleVal = h("div", "v");
  ruleVal.append(h("span", "pill rule", ex.rule ?? ""));
  if (ex.ruleText) ruleVal.append(document.createTextNode(" " + ex.ruleText));
  kv.append(ruleRow, ruleVal);
  if (icon?.type) kv.append(h("div", "k", t("type")), h("div", "v mono", icon.type));
  if (signature) kv.append(h("div", "k", t("signature")), h("div", "v mono", signature));
  adv.append(kv);
  head.append(adv);
  box.append(head);

  const diags = ex.diagnostics ?? [];
  if (diags.length) {
    const d = h("div", "sec");
    for (const x of diags) {
      const p = h("div", "hint", friendlyDiagnostic(x.rule, x.message));
      p.title = `${x.rule}: ${x.message}`;
      p.style.color = x.severity === "error" ? "var(--bad)" : "var(--warm)";
      d.append(p);
    }
    box.append(d);
  }

  if (ex.blank) renderBlank(box, ex);
  else if (bound) renderBoundAct(box, ex, bound);
  else if (ex.kind === "act") renderAct(box, ex);
  else if (ex.kind === "call") renderCall(box, ex);
  else if (ex.kind === "if") renderCond(box, ex, "cond");
  else if (ex.kind === "loop") renderCond(box, ex, "whileExpr");
  else if (ex.kind === "case") renderCase(box, ex);
  else if (ex.kind === "ret") renderValue(box, ex);

  renderBranchEditor(box, ex);
  renderStruct(box, ex);
  renderLessonChecks(box);
}

type BoundOp = { op: string; args: Expr[] };

function boundOpExpr(ex: Explain): BoundOp | null {
  if (ex.kind !== "act" || ex.op !== "core/set") return null;
  const value = ex.args?.value;
  if (!value || !("op" in value)) return null;
  return { op: value.op, args: Array.isArray(value.args) ? value.args : [] };
}

function renderBoundAct(box: HTMLDivElement, ex: Explain, bound: BoundOp): void {
  const s = section(t("operator"));
  const sel = opGroups("pure");
  sel.value = bound.op;
  sel.addEventListener("change", () => {
    const def = S.registry?.ops.find((o) => o.name === sel.value);
    if (!def) return;
    rememberOp(def.name);
    const args: Expr[] = def.params.map((prm, i) => bound.args[i] ?? { lit: defaultFor(prm.ty) });
    void patch([{ op: "set-arg", block: S.selected as string, arg: "value", expr: { op: def.name, args } }], t("operator"));
  });
  const opRow = h("div", "operator-row");
  opRow.append(sel, opFavoriteButton(bound.op));
  s.append(opRow);
  const doc = S.registry?.ops.find((o) => o.name === bound.op);
  if (doc) s.append(h("div", "sig", `${opLabel(doc)} · ${doc.signature} — ${doc.law} — ${doc.doc}`));
  box.append(s);
  if (doc) {
    const a = section(t("arguments"));
    doc.params.forEach((prm, i) => {
      const f = h("div", "field");
      f.append(h("label", "", `${prm.name} : ${prm.ty}`));
      const cur = bound.args[i] ?? { lit: defaultFor(prm.ty) };
      f.append(exprEditorNode(cur, prm.ty, ex.vars ?? {}, (next) => {
        const args = bound.args.slice();
        while (args.length < (doc.params.length)) args.push({ lit: defaultFor(doc.params[args.length]?.ty ?? "Any") });
        args[i] = next;
        void patch([{ op: "set-arg", block: S.selected as string, arg: "value", expr: { op: bound.op, args } }], prm.name);
      }, 0));
      a.append(f);
    });
    box.append(a);
  }
  if (ex.note) box.append(h("div", "hint", pick(ex.note)));
  renderIntoEditor(box, ex);
}

interface OptimizeStepView {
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

async function showOptimize(): Promise<void> {
  try {
    const res = await call<{ changed: boolean; steps: OptimizeStepView[] }>("graph.optimize", { id: S.programId });
    if (!res.changed || res.steps.length === 0) {
      toast(t("optimizeNothing"));
      return;
    }
    const body = qs<HTMLDivElement>("#modalBody");
    body.replaceChildren();
    body.append(h("h2", "", t("optimizeTitle")));
    body.append(h("p", "hint", t("optimizePreview")));
    const list = h("div", "op-list");
    for (const st of res.steps) {
      const row = h("div", "op-item");
      row.append(h("div", "on", `${st.before} → ${st.after}`));
      const law = h("div", "olaw opt-law", `${st.op} · ${st.law} · ${st.unit}/${st.block}${st.path.length ? "[" + st.path.join(",") + "]" : ""}`);
      row.append(law);
      list.append(row);
    }
    body.append(list);
    const row = h("div", "btn-row");
    const apply = h("button", "primary", t("optimizeApply"));
    apply.addEventListener("click", () => {
      void (async () => {
        try {
          const out = await call<{ applied?: { revision: number; hash: string }; steps: OptimizeStepView[] }>("graph.optimize", { id: S.programId, apply: true, author: "human", note: "workspace simplify constants" });
          closeModal();
          S.explainCache.clear();
          await loadPrograms();
          await refreshView();
          saveSession();
          toast(t("optimizeApplied", { rev: out.applied?.revision ?? "?", n: out.steps.length }));
        } catch (e) {
          toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
        }
      })();
    });
    const cancel = h("button", "ghost", t("cancel"));
    cancel.addEventListener("click", closeModal);
    row.append(apply, cancel);
    body.append(row);
    qs<HTMLDivElement>("#modal").hidden = false;
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  }
}

function showSearch(): void {
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("searchProject")));
  const field = h("div", "field");
  const inp = h("input");
  inp.placeholder = t("searchPlaceholder");
  field.append(inp);
  const searchBtn = h("button", "primary small", t("searchProject"));
  const results = h("div", "op-list");
  const run = (): void => {
    const query = inp.value.trim();
    if (!query) return;
    void (async () => {
      try {
        const res = await call<{ hits: { program: string; unit: string; block: string | null; kind: string; field: string; text: string }[]; total: number; truncated: boolean }>("project.search", { query });
        results.replaceChildren();
        if (!res.hits.length) {
          results.append(h("div", "hint", t("searchNoResults")));
          return;
        }
        results.append(h("div", "meta", t("searchResults", { n: res.total }) + (res.truncated ? " · …" : "")));
        for (const hit of res.hits) {
          const row = h("button", "op-item search-hit");
          row.append(h("div", "on", `${hit.program}${hit.unit ? " / " + hit.unit : ""}${hit.block ? " / " + hit.block : ""}`));
          row.append(h("div", "os", `${hit.kind} · ${hit.field}`));
          row.append(h("div", "od", hit.text));
          row.addEventListener("click", () => {
            closeModal();
            void (async () => {
              await openProgram(hit.program, { unit: hit.unit || undefined, select: hit.block || undefined });
            })();
          });
          results.append(row);
        }
      } catch (e) {
        toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
      }
    })();
  };
  searchBtn.addEventListener("click", run);
  inp.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") run();
  });
  const row = h("div", "btn-row");
  row.append(searchBtn);
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(cancel);
  body.append(field, row, results);
  qs<HTMLDivElement>("#modal").hidden = false;
  inp.focus();
}

function showRenameProgram(): void {
  if (!S.view) return;
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("renameProgramTitle")));
  const idf = h("div", "field");
  idf.append(h("label", "", t("idLabel")));
  const idIn = h("input");
  idIn.value = S.view.id;
  idf.append(idIn);
  const enf = h("div", "field");
  enf.append(h("label", "", t("titleEn")));
  const enIn = h("input");
  enIn.value = pick(S.view.title);
  const zhf = h("div", "field");
  zhf.append(h("label", "", t("titleZh")));
  const zhIn = h("input");
  zhIn.value = S.view.title?.zh ?? pick(S.view.title);
  body.append(idf, enf, zhf);
  const row = h("div", "btn-row");
  const save = h("button", "primary", t("save"));
  save.addEventListener("click", () => {
    const newId = idIn.value.trim() || S.view?.id;
    const en = enIn.value.trim() || newId;
    const zh = zhIn.value.trim() || en;
    void (async () => {
      try {
        const out = await call<{ id: string }>("graph.rename", { id: S.programId, newId, title: { en, zh } });
        closeModal();
        await loadPrograms();
        await openProgram(out.id);
      } catch (e) {
        toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
      }
    })();
  });
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(save, cancel);
  body.append(row);
  qs<HTMLDivElement>("#modal").hidden = false;
  idIn.focus();
}

function showDeleteProgram(): void {
  if (!S.view || S.view.derived) return;
  const id = S.programId;
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("deleteProgramTitle")));
  body.append(h("div", "hint", t("deleteProgramHint", { id })));
  const label = h("label", "check");
  const keep = h("input");
  keep.type = "checkbox";
  label.append(keep, document.createTextNode(" " + t("deleteTrash")));
  body.append(label);
  const row = h("div", "btn-row");
  const confirm = h("button", "primary danger", t("deleteProgramConfirm"));
  confirm.addEventListener("click", () => {
    void (async () => {
      try {
        await call("graph.delete", { id, confirm: true, trash: keep.checked });
        closeModal();
        toast(t("deleteDone", { id }));
        await loadPrograms();
        const next = S.list.find((p) => !p.derived);
        if (next) await openProgram(next.id);
        else window.location.reload();
      } catch (e) {
        toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
      }
    })();
  });
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(confirm, cancel);
  body.append(row);
  qs<HTMLDivElement>("#modal").hidden = false;
  cancel.focus();
}

function showRenameUnit(unitId: string): void {
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("renameUnitTitle")));
  const field = h("div", "field");
  field.append(h("label", "", t("unitId")));
  const inp = h("input");
  inp.value = unitId;
  field.append(inp);
  body.append(field);
  const row = h("div", "btn-row");
  const save = h("button", "primary", t("save"));
  save.addEventListener("click", () => {
    const to = inp.value.trim();
    if (!to || to === unitId) {
      closeModal();
      return;
    }
    closeModal();
    if (to !== unitId) {
      if (S.unit === unitId) S.unit = to;
      void patch([{ op: "rename-unit", from: unitId, to }], t("renameUnitTitle"));
    }
  });
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(save, cancel);
  body.append(row);
  qs<HTMLDivElement>("#modal").hidden = false;
  inp.focus();
}

async function resyncComponent(comp: { id: string; title: I18n; source: { id: string; hash: string; revision?: number } }): Promise<void> {
  try {
    const rec = await call<{ program: { format: string }; hash: string; revision: number }>("graph.read", { id: comp.source.id });
    await patch([{
      op: "update-component",
      componentId: comp.id,
      program: rec.program,
      title: comp.title,
      sourceId: comp.source.id,
      sourceHash: rec.hash,
      sourceRevision: rec.revision,
    }], t("resyncComponent"));
    await loadPrograms();
    await refreshView();
    toast(t("componentUpdated"));
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  }
}

function renderProgramCard(box: HTMLDivElement): void {
  if (!S.view) return;
  const sec = h("div", "sec");
  sec.append(h("div", "hint", t("inspectorHint")));
  const kv = h("div", "kv");
  kv.append(h("div", "k", t("id")), h("div", "v mono", S.view.id));
  kv.append(h("div", "k", t("revision")), h("div", "v", String(S.view.revision)));
  kv.append(h("div", "k", t("hash")), h("div", "v mono", short(S.view.hash)));
  kv.append(h("div", "k", t("units")), h("div", "v", String(S.view.units.length)));
  kv.append(h("div", "k", t("status")), h("div", "v", S.view.runnable ? t("ready") : t("notRunnable")));
  sec.append(kv);
  if (S.view.task) {
    sec.append(h("div", "sec"));
    sec.append(h("h3", "", t("task")));
    sec.append(h("div", "hint", pick(S.view.task)));
  }
  const row = h("div", "btn-row");
  if (!S.view.derived) {
    const undo = h("button", "ghost small", t("undo"));
    undo.addEventListener("click", () => void undoLast());
    row.append(undo);
    const hist = h("button", "ghost small", t("history"));
    hist.addEventListener("click", () => void showHistory());
    row.append(hist);
    const imp = h("button", "ghost small", t("importProject"));
    imp.addEventListener("click", showImportProject);
    row.append(imp);
    const exp = h("button", "ghost small", t("exportProject"));
    exp.addEventListener("click", () => void exportProject());
    row.append(exp);
    const emb = h("button", "ghost small", t("embedComponent"));
    emb.addEventListener("click", showEmbedComponent);
    row.append(emb);
    const opt = h("button", "ghost small", t("optimize"));
    opt.addEventListener("click", () => void showOptimize());
    row.append(opt);
    const search = h("button", "ghost small", t("searchProject"));
    search.addEventListener("click", showSearch);
    row.append(search);
    const ren = h("button", "ghost small", t("renameProgram"));
    ren.addEventListener("click", showRenameProgram);
    row.append(ren);
    const del = h("button", "ghost small danger", t("deleteProgram"));
    del.addEventListener("click", showDeleteProgram);
    row.append(del);
    const newBtn = h("button", "ghost small", t("newProgram"));
    newBtn.addEventListener("click", showNewProgram);
    row.append(newBtn);
  }
  sec.append(row);
  box.append(sec);

  const unitsSec = section(t("units"));
  for (const u of S.view.units) {
    const urow = h("div", "unit-row");
    const name = h("div", "t mono", `${u.id}(${u.params.map((x) => x.name + ": " + x.ty).join(", ")}) → ${u.result}`);
    urow.append(name);
    if (!S.view.derived) {
      const edit = h("button", "ghost small", t("editUnit"));
      edit.addEventListener("click", () => showUnitEditor(u));
      urow.append(edit);
      const ren = h("button", "ghost small", t("renameUnit"));
      ren.addEventListener("click", () => showRenameUnit(u.id));
      urow.append(ren);
      if (u.id !== S.view.entry) {
        const rm = h("button", "ghost small danger", t("remove"));
        rm.addEventListener("click", () => {
          const wasCurrent = S.unit === u.id;
          if (wasCurrent) S.unit = S.view?.entry ?? S.unit;
          void patch([{ op: "remove-unit", unit: u.id }], t("removeUnit"));
        });
        urow.append(rm);
      }
    }
    unitsSec.append(urow);
  }
  if (!S.view.derived) {
    const nu = h("button", "ghost small", t("newUnit"));
    nu.addEventListener("click", () => showUnitEditor(null));
    unitsSec.append(nu);
  }
  box.append(unitsSec);
  if (!S.view.derived && S.view.components && S.view.components.length) {
    const cs = section(t("embedComponent"));
    for (const comp of S.view.components) {
      if (comp.id.includes(".")) continue;
      const crow = h("div", "unit-row");
      crow.append(h("div", "t mono", `${comp.id} ← ${comp.source.id || "?"}`));
      const btn = h("button", "ghost small", t("resyncComponent"));
      btn.addEventListener("click", () => void resyncComponent(comp));
      crow.append(btn);
      cs.append(crow);
    }
    box.append(cs);
  }
  renderLessonChecks(box);
}

function section(title: string): HTMLDivElement {
  const s = h("div", "sec");
  s.append(h("h3", "", title));
  return s;
}

function renderBlank(box: HTMLDivElement, ex: Explain): void {
  const s = section(t("fillBlank"));
  s.append(h("div", "hint", t("blankOne")));
  const allowed = ex.blank?.options ?? [];
  const ops = sortedOps((o) => allowed.length === 0 || allowed.includes(o.name));
  const sel = h("select");
  sel.append(new Option("—", ""));
  for (const o of ops) sel.append(new Option(opOptionLabel(o), o.name));
  sel.addEventListener("change", () => {
    const name = sel.value;
    if (!name) return;
    rememberOp(name);
    void fillBlank(S.selected as string, name);
  });
  s.append(sel);
  box.append(s);
  renderArgsEditor(box, ex);
}

function sortedOps(filter: (o: RegistryOp) => boolean): RegistryOp[] {
  if (!S.registry) return [];
  return S.registry.ops.filter(filter).slice().sort((a, b) => a.name.localeCompare(b.name));
}

const OP_LABELS: Record<string, [string, string]> = {
  "core/eq": ["is equal", "相等吗"],
  "core/not": ["not", "取反"],
  "core/and": ["both true", "并且"],
  "core/or": ["either true", "或者"],
  "core/set": ["remember as", "保存为"],
  "core/print": ["print line", "输出一行"],
  "core/write": ["write text", "写出文本"],
  "core/assert": ["stop unless true", "断言为真"],
  "core/show": ["show value", "显示值"],
  "core/get": ["get field", "取字段"],
  "core/set-key": ["set field", "设字段"],
  "core/keys": ["list fields", "列出字段"],
  "core/has": ["has field?", "有字段吗"],
  "core/merge": ["merge records", "合并记录"],
  "json/parse": ["parse JSON", "解析 JSON"],
  "json/stringify": ["make JSON", "生成 JSON"],
  "int/add": ["add", "加法"],
  "int/sub": ["subtract", "减法"],
  "int/mul": ["multiply", "乘法"],
  "int/div": ["divide", "除法"],
  "int/mod": ["remainder", "取余"],
  "int/pow": ["power", "乘方"],
  "int/neg": ["negate", "取负"],
  "int/abs": ["absolute value", "绝对值"],
  "int/min": ["smaller", "较小值"],
  "int/max": ["larger", "较大值"],
  "int/lt": ["less than", "小于"],
  "int/le": ["less or equal", "小于等于"],
  "int/gt": ["greater than", "大于"],
  "int/ge": ["greater or equal", "大于等于"],
  "int/of-text": ["text to integer", "文本转整数"],
  "text/of-int": ["integer to text", "整数转文本"],
  "text/concat": ["join text", "拼接文本"],
  "text/len": ["text length", "文本长度"],
  "text/slice": ["slice text", "截取文本"],
  "text/contains": ["contains?", "包含吗"],
  "text/split": ["split text", "切分文本"],
  "text/join": ["join with separator", "用分隔符连接"],
  "text/lower": ["lower case", "转小写"],
  "text/trim": ["trim spaces", "去两端空白"],
  "text/replace": ["replace text", "替换文本"],
  "text/index-of": ["find text", "查找位置"],
  "text/starts-with": ["starts with?", "以此开头吗"],
  "text/ends-with": ["ends with?", "以此结尾吗"],
  "text/words": ["split words", "分词"],
  "text/lines": ["split lines", "按行切分"],
  "list/len": ["list length", "列表长度"],
  "list/get": ["get item", "取元素"],
  "list/set": ["replace item", "替换元素"],
  "list/push": ["add to list", "添加元素"],
  "list/slice": ["slice list", "截取列表"],
  "list/concat": ["join lists", "拼接列表"],
  "list/contains": ["list contains?", "列表包含吗"],
  "net/allowed": ["allowed URL?", "网址允许吗"],
  "net/normalize-host": ["normalise host", "规范化主机"],
  "net/seed-url": ["starting URL", "起始网址"],
  "net/get": ["fetch URL", "抓取网址"],
  "html/title": ["page title", "页面标题"],
  "html/text": ["page text", "页面文本"],
  "html/links": ["page links", "页面链接"],
  "host/save": ["save data", "保存数据"],
  "host/load": ["load data", "读取数据"],
  "sys/patch": ["edit this graph", "修改本图"],
  "sys/note": ["add note", "添加注释"],
  "sys/units": ["list units", "列出过程"],
  "sys/ops": ["list operators", "列出算子"],
  "sys/rules": ["list rules", "列出规则"],
  "sys/machine": ["list machine steps", "列出机器步骤"],
  "sys/methods": ["list methods", "列出方法"],
  "sys/values": ["list value shapes", "列出值形态"],
  "sys/kinds": ["list icon kinds", "列出图标种类"],
  "sys/program-hash": ["graph hash", "图哈希"],
  "sys/revision": ["revision number", "版本号"],
};

const COMMON_OPS = ["core/set", "core/print", "core/eq", "int/add", "int/sub", "int/mul", "int/lt", "int/gt", "text/concat", "list/get", "list/push", "core/assert"];

function opLabel(o: RegistryOp): string {
  const pair = OP_LABELS[o.name];
  if (pair) return S.lang === "zh" ? pair[1] : pair[0];
  return trunc(o.doc, 26);
}

function opOptionLabel(o: RegistryOp): string {
  const lab = opLabel(o);
  return lab === o.name ? lab : `${trunc(lab, 24)} · ${o.name}`;
}

function rememberOp(name: string): void {
  S.recents = [name, ...S.recents.filter((x) => x !== name)].slice(0, 6);
  savePrefs();
}

function toggleFavorite(name: string): void {
  S.favorites = S.favorites.includes(name) ? S.favorites.filter((x) => x !== name) : [...S.favorites, name];
  savePrefs();
}

function opFavoriteButton(name: string): HTMLButtonElement {
  const fav = h("button", "ghost small", S.favorites.includes(name) ? "★" : "☆");
  fav.title = t("favorite");
  fav.addEventListener("click", () => {
    toggleFavorite(name);
    renderInspector();
  });
  return fav;
}

function intentOf(o: RegistryOp): string {
  if (o.cat === "int") return "numbers";
  if (o.cat === "text") return "text";
  if (o.cat === "list") return "lists";
  if (o.cat === "net") return "web";
  if (o.cat === "host") return "storage";
  if (o.cat === "sys") return "system";
  if (o.name === "core/eq" || o.name === "core/not" || o.name === "core/and" || o.name === "core/or") return "logic";
  if (o.name === "core/print" || o.name === "core/write" || o.name === "core/show" || o.name === "core/assert") return "output";
  if (o.name === "core/set") return "change";
  return "records";
}

const INTENT_ORDER = ["numbers", "text", "lists", "logic", "records", "change", "output", "web", "storage", "system", "other"];

function intentTitle(id: string): string {
  const map: Record<string, string> = {
    numbers: t("intentNumbers"),
    text: t("intentText"),
    lists: t("intentLists"),
    logic: t("intentLogic"),
    records: t("intentRecords"),
    change: t("intentChange"),
    output: t("intentOutput"),
    web: t("intentWeb"),
    storage: t("intentStorage"),
    system: t("intentSystem"),
    other: t("intentOther"),
  };
  return map[id] ?? id;
}

function opGroups(kind: "pure" | "effect" | "all", filter: (o: RegistryOp) => boolean = () => true): HTMLSelectElement {
  const sel = h("select");
  const all = sortedOps((o) => (kind === "all" || o.kind === kind) && filter(o));
  const addGroup = (label: string, ops: RegistryOp[]): void => {
    if (!ops.length) return;
    const g = h("optgroup");
    g.label = label;
    for (const o of ops) g.append(new Option(opOptionLabel(o), o.name));
    sel.append(g);
  };
  addGroup(t("intentFavorites"), S.favorites.map((n) => all.find((o) => o.name === n)).filter((o): o is RegistryOp => !!o));
  addGroup(t("intentRecent"), S.recents.map((n) => all.find((o) => o.name === n)).filter((o): o is RegistryOp => !!o));
  for (const intent of INTENT_ORDER) addGroup(intentTitle(intent), all.filter((o) => intentOf(o) === intent));
  return sel;
}

function renderAct(box: HTMLDivElement, ex: Explain): void {
  const s = section(t("operator"));
  const sel = opGroups("effect");
  sel.value = ex.op ?? "";
  sel.addEventListener("change", () => {
    rememberOp(sel.value);
    void changeOp(S.selected as string, sel.value);
  });
  const opRow = h("div", "operator-row");
  opRow.append(sel, opFavoriteButton(ex.op ?? ""));
  s.append(opRow);
  const doc = S.registry?.ops.find((o) => o.name === ex.op);
  if (doc) s.append(h("div", "sig", `${opLabel(doc)} · ${doc.name} · ${doc.law} — ${doc.doc}`));
  if (ex.note) s.append(h("div", "hint", pick(ex.note)));
  box.append(s);
  renderArgsEditor(box, ex);
  renderIntoEditor(box, ex);
}

function renderArgsEditor(box: HTMLDivElement, ex: Explain): void {
  if (!S.selected) return;
  const op = S.registry?.ops.find((o) => o.name === ex.op);
  if (!op) return;
  const s = section(t("arguments"));
  const args = ex.args ?? {};
  for (const prm of op.params) {
    const name = prm.name;
    const f = h("div", "field");
    f.append(h("label", "", `${name} : ${prm.ty}`));
    const cur = args[name] ?? { lit: defaultFor(prm.ty) };
    f.append(exprEditor(S.selected, name, cur, prm.ty, ex.vars ?? {}, 0));
    s.append(f);
  }
  box.append(s);
}

function renderIntoEditor(box: HTMLDivElement, ex: Explain): void {
  if (!S.selected) return;
  const result = ex.kind === "act"
    ? S.registry?.ops.find((o) => o.name === ex.op)?.result
    : ex.kind === "call"
      ? S.view?.units.find((u) => u.id === ex.callee)?.result
      : "";
  if (result === "Unit") return;
  const s = section(t("into"));
  const input = h("input");
  input.value = ex.into ?? "";
  input.placeholder = "name";
  input.addEventListener("change", () => {
    const name = input.value.trim();
    void patch([{ op: "set-into", block: S.selected as string, name: name === "" ? null : name }], t("into"));
  });
  s.append(input);
  box.append(s);
}

function renderCond(box: HTMLDivElement, ex: Explain, key: "cond" | "whileExpr"): void {
  if (!S.selected) return;
  const s = section(t("expression"));
  const cur: Expr = (key === "cond" ? ex.cond : ex.whileExpr) ?? { lit: false };
  const setter = (e: Expr): void => {
    void patch([{ op: "set-cond", block: S.selected as string, expr: e }], t("expression"));
  };
  s.append(exprEditorNode(cur, "Bool", ex.vars ?? {}, setter, 0));
  box.append(s);
}

function renderValue(box: HTMLDivElement, ex: Explain): void {
  if (!S.selected || !S.view) return;
  const unit = S.view.units.find((x) => x.id === S.unit);
  const s = section(t("expression"));
  const cur = ex.valueExpr ?? { lit: null };
  s.append(exprEditorNode(cur, unit?.result ?? "", ex.vars ?? {}, (e) => {
    void patch([{ op: "set-ret", block: S.selected as string, expr: e }], t("expression"));
  }, 0));
  box.append(s);
}

function renderCase(box: HTMLDivElement, ex: Explain): void {
  if (!S.selected) return;
  const s = section(t("expression"));
  s.append(exprEditorNode(ex.on ?? { lit: 0 }, "", ex.vars ?? {}, (e) => {
    void patch([{ op: "set-cond", block: S.selected as string, expr: e }], t("expression"));
  }, 0));
  box.append(s);

  const arms = section(t("caseArms"));
  for (const a of ex.arms ?? []) {
    const row = h("div", "btn-row");
    row.append(h("span", "pill", literalText(a.when, "")));
    row.append(h("span", "meta", `${a.count} ${t("icons")}`));
    const rm = h("button", "ghost small danger", t("removeArm"));
    rm.addEventListener("click", () => {
      void patch([{ op: "remove-arm", block: S.selected as string, when: a.when }], t("removeArm"));
    });
    row.append(rm);
    arms.append(row);
  }
  const addRow = h("div", "field");
  addRow.append(h("label", "", t("armLiteral")));
  const inp = h("input");
  inp.placeholder = "0 / \"text\" / true";
  addRow.append(inp);
  const add = h("button", "ghost small", t("addArm"));
  add.addEventListener("click", () => {
    const v = parseLiteralInput(inp.value);
    if (v === undefined) {
      toast(t("patchRejected", { message: "literal" }), true);
      return;
    }
    void patch([{ op: "add-arm", block: S.selected as string, when: v }], t("addArm"));
  });
  addRow.append(add);
  arms.append(addRow);
  box.append(arms);
}

function exprEditor(block: string, arg: string, e: Expr, expected: string, vars: Record<string, string>, depth: number): HTMLElement {
  return exprEditorNode(e, expected, vars, (next) => {
    void patch([{ op: "set-arg", block, arg, expr: next }], arg);
  }, depth);
}

function exprEditorNode(e: Expr, expected: string, vars: Record<string, string>, onChange: (e: Expr) => void, depth: number): HTMLElement {
  const wrap = h("div", "expr");
  const row = h("div", "row");
  const kindSel = h("select");
  const kind = "lit" in e ? "lit" : "var" in e ? "var" : "op";
  kindSel.append(new Option(t("literal"), "lit"), new Option(t("variable"), "var"), new Option(t("operatorApp"), "op"));
  kindSel.value = kind;
  kindSel.addEventListener("change", () => {
    const k = kindSel.value;
    if (k === "lit") onChange({ lit: defaultFor(expected) });
    else if (k === "var") {
      const first = Object.keys(vars)[0];
      if (!first) {
        toast(t("notRunnable") + ": no name in scope", true);
        onChange({ lit: defaultFor(expected) });
      } else onChange({ var: first });
    } else {
      const ops = sortedOps((o) => o.kind === "pure");
      const first = ops.find((o) => compatible(o, expected)) ?? ops[0];
      if (first) onChange({ op: first.name, args: first.params.map((p) => ({ lit: defaultFor(p.ty) })) });
    }
  });
  row.append(kindSel);

  if (kind === "lit") {
    const litVal = (e as { lit: unknown }).lit;
    const curType = litType(litVal);
    const typeSel = h("select");
    for (const x of ["Int", "Text", "Bool", "List", "Record", "Unit"]) {
      const label = x === "Int" ? t("intLiteral") : x === "Text" ? t("textLiteral") : x === "Bool" ? t("boolLiteral") : x === "List" ? t("listLiteral") : x === "Record" ? t("recordLiteral") : "Unit";
      typeSel.append(new Option(label, x));
    }
    typeSel.value = curType;
    typeSel.addEventListener("change", () => onChange({ lit: defaultFor(typeSel.value) }));
    row.append(typeSel);
    wrap.append(literalEditor(litVal, curType, (v) => onChange({ lit: v })));
  } else if (kind === "var") {
    const vs = h("select");
    const cur = (e as { var: string }).var;
    const names = Object.keys(vars);
    if (!names.includes(cur)) names.unshift(cur);
    for (const n of names) vs.append(new Option(`${n} : ${vars[n] ?? ""}`, n));
    vs.value = cur;
    vs.addEventListener("change", () => onChange({ var: vs.value }));
    row.append(vs);
  } else {
    const opExpr = e as { op: string; args: Expr[] };
    const os = opGroups("pure");
    os.value = opExpr.op;
    os.addEventListener("change", () => {
      const def = S.registry?.ops.find((o) => o.name === os.value);
      if (!def) return;
      rememberOp(def.name);
      onChange({ op: def.name, args: def.params.map((p) => ({ lit: defaultFor(p.ty) })) });
    });
    row.append(os);
  }
  wrap.append(row);

  if (kind === "op" && depth < 4) {
    const opExpr = e as { op: string; args: Expr[] };
    const def = S.registry?.ops.find((o) => o.name === opExpr.op);
    if (def) {
      const sig = h("div", "op-sig", def.signature);
      wrap.append(sig);
      const kids = h("div", "kids");
      def.params.forEach((prm, i) => {
        const child = opExpr.args[i] ?? { lit: defaultFor(prm.ty) };
        const f = h("div", "field");
        f.append(h("label", "", `${prm.name} : ${prm.ty}`));
        f.append(exprEditorNode(child, prm.ty, vars, (next) => {
          const args = opExpr.args.slice();
          args[i] = next;
          onChange({ op: opExpr.op, args });
        }, depth + 1));
        kids.append(f);
      });
      wrap.append(kids);
    }
  }
  return wrap;
}

function taggedInt(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return Object.keys(o).length === 1 && typeof o.$int === "string" && /^-?\d+$/.test(o.$int) ? o.$int : null;
}

function litType(v: unknown): string {
  if (taggedInt(v) !== null) return "Int";
  if (v === null || v === undefined) return "Unit";
  if (Array.isArray(v)) return "List";
  if (typeof v === "boolean") return "Bool";
  if (typeof v === "number") return "Int";
  if (typeof v === "object") return "Record";
  return "Text";
}

function literalText(v: unknown, ty: string): string {
  const ti = taggedInt(v);
  if (ti !== null) return ti;
  if (v === null || v === undefined) return "";
  if (ty === "List" || Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === "string") return v;
  return String(v);
}

function intInputValue(text: string): unknown {
  const s = text.trim();
  if (!/^-?\d+$/.test(s)) return undefined;
  const n = Number(s);
  if (Number.isSafeInteger(n) && BigInt(s) === BigInt(n)) return n;
  return { $int: s };
}

function literalEditor(value: unknown, ty: string, onChange: (v: unknown) => void): HTMLElement {
  const wrap = h("div", "val-editor");
  if (ty === "Unit") {
    wrap.append(h("span", "meta mono", "·"));
    return wrap;
  }
  if (ty === "Bool") {
    const bs = h("select");
    bs.append(new Option("false", "false"), new Option("true", "true"));
    bs.value = value === true ? "true" : "false";
    bs.addEventListener("change", () => onChange(bs.value === "true"));
    wrap.append(bs);
    return wrap;
  }
  if (ty === "Int" || ty === "Text") {
    const inp = h("input");
    inp.className = "mono";
    inp.value = ty === "Int" ? literalText(value, "Int") : typeof value === "string" ? value : literalText(value, ty);
    const commit = (): void => {
      if (ty === "Text") {
        onChange(inp.value);
        return;
      }
      const parsed = intInputValue(inp.value);
      if (parsed === undefined) {
        toast(t("patchRejected", { message: "integer" }), true);
        inp.value = literalText(value, "Int");
        return;
      }
      onChange(parsed);
    };
    inp.addEventListener("change", commit);
    inp.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        commit();
      }
    });
    wrap.append(inp);
    return wrap;
  }
  if (ty === "List" || ty.startsWith("List ")) {
    const items: unknown[] = Array.isArray(value) ? value.slice() : [];
    let elemTy = ty.startsWith("List") ? ty.slice(4).trim() : "";
    if (elemTy.startsWith("(") && elemTy.endsWith(")")) elemTy = elemTy.slice(1, -1).trim();
    if (!elemTy || elemTy === "Any") elemTy = items.length ? litType(items[0]) : "Int";
    const box = h("div", "val-list");
    const emit = (): void => onChange(items.slice());
    items.forEach((item, idx) => {
      const row = h("div", "val-row");
      const itemTy = litType(item);
      const ts = h("select");
      for (const x of ["Int", "Text", "Bool", "List", "Record", "Unit"]) ts.append(new Option(x, x));
      ts.value = itemTy;
      ts.addEventListener("change", () => {
        items[idx] = defaultFor(ts.value);
        emit();
      });
      row.append(ts);
      row.append(literalEditor(item, itemTy, (next) => {
        items[idx] = next;
        emit();
      }));
      const rm = h("button", "ghost small danger", "×");
      rm.title = t("remove");
      rm.addEventListener("click", () => {
        items.splice(idx, 1);
        emit();
      });
      row.append(rm);
      box.append(row);
    });
    const add = h("button", "ghost small", t("addItem"));
    add.addEventListener("click", () => {
      items.push(defaultFor(elemTy));
      emit();
    });
    box.append(add);
    wrap.append(box);
    return wrap;
  }
  // Record: visual key/value rows, no JSON text.
  type Entry = { key: string; value: unknown };
  const entries: Entry[] = value && typeof value === "object" && !Array.isArray(value)
    ? Object.entries(value as Record<string, unknown>).map(([key, val]) => ({ key, value: val }))
    : [];
  const box = h("div", "val-record");
  const emit = (): void => {
    const out: Record<string, unknown> = {};
    for (const e of entries) if (e.key.trim()) out[e.key] = e.value;
    onChange(out);
  };
  entries.forEach((entry, idx) => {
    const row = h("div", "val-row");
    const keyIn = h("input");
    keyIn.className = "mono key";
    keyIn.value = entry.key;
    keyIn.addEventListener("change", () => {
      const k = keyIn.value.trim();
      if (!k || entries.some((e, i) => i !== idx && e.key === k)) {
        toast(t("patchRejected", { message: "key" }), true);
        keyIn.value = entry.key;
        return;
      }
      entry.key = k;
      emit();
    });
    row.append(keyIn);
    const itemTy = litType(entry.value);
    const ts = h("select");
    for (const x of ["Int", "Text", "Bool", "List", "Record", "Unit"]) ts.append(new Option(x, x));
    ts.value = itemTy;
    ts.addEventListener("change", () => {
      entry.value = defaultFor(ts.value);
      emit();
    });
    row.append(ts);
    row.append(literalEditor(entry.value, itemTy, (next) => {
      entry.value = next;
      emit();
    }));
    const rm = h("button", "ghost small danger", "×");
    rm.title = t("remove");
    rm.addEventListener("click", () => {
      entries.splice(idx, 1);
      emit();
    });
    row.append(rm);
    box.append(row);
  });
  const add = h("button", "ghost small", t("addKey"));
  add.addEventListener("click", () => {
    let n = entries.length + 1;
    while (entries.some((e) => e.key === "key" + n)) n += 1;
    entries.push({ key: "key" + n, value: defaultFor("Int") });
    emit();
  });
  box.append(add);
  wrap.append(box);
  return wrap;
}

function parseLiteralInput(text: string, ty?: string): unknown {
  const s = text.trim();
  if (ty === "Unit") return null;
  if (ty === "Int") return intInputValue(text);
  if (ty === "Bool") return s === "true";
  if (ty === "Text") return text;
  if (ty === "List") {
    try {
      const v = JSON.parse(s) as unknown;
      return Array.isArray(v) ? v : undefined;
    } catch {
      return undefined;
    }
  }
  if (ty === "Record") {
    try {
      const v = JSON.parse(s) as unknown;
      return v && typeof v === "object" && !Array.isArray(v) ? v : undefined;
    } catch {
      return undefined;
    }
  }
  if (/^-?\d+$/.test(s)) return intInputValue(s) ?? text;
  if (s === "true") return true;
  if (s === "false") return false;
  if (s.startsWith("[") || s.startsWith("\"")) {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      return text;
    }
  }
  return text;
}

function defaultFor(ty: string): unknown {
  if (ty.startsWith("List")) return [];
  switch (ty) {
    case "Int": return 0;
    case "Bool": return false;
    case "Text": return "";
    case "Record": return {};
    case "Any": return 0;
    default: return null;
  }
}

function compatible(op: RegistryOp, expected: string): boolean {
  if (!expected) return true;
  const r = op.result;
  if (r === expected) return true;
  if (expected === "Any") return true;
  if (r === "Any") return true;
  if (r.startsWith("List") && expected.startsWith("List")) return true;
  return false;
}

async function changeOp(block: string, name: string): Promise<void> {
  const op = S.registry?.ops.find((o) => o.name === name);
  if (!op) return;
  rememberOp(name);
  const args: Record<string, Expr> = {};
  for (const p of op.params) args[p.name] = { lit: defaultFor(p.ty) };
  const ops: Record<string, unknown>[] = [
    { op: "set-op", block, opName: name },
    { op: "set-args", block, args },
  ];
  if (op.result === "Unit") ops.push({ op: "set-into", block, name: null });
  else if (name === "core/set" && !S.explain?.into) ops.push({ op: "set-into", block, name: "x" });
  await patch(ops, t("operator"));
}

async function fillBlank(block: string, name: string): Promise<void> {
  const op = S.registry?.ops.find((o) => o.name === name);
  if (!op || !S.explain) return;
  const existing = S.explain.args ?? {};
  const args: Expr[] = op.params.map((p) => existing[p.name] ?? { lit: defaultFor(p.ty) });
  const effect = S.explain.into ? "core/set" : "core/print";
  const ops: Record<string, unknown>[] = [
    { op: "set-op", block, opName: effect },
    { op: "set-args", block, args: { value: { op: name, args } } },
    { op: "set-note", block, note: null },
  ];
  await patch(ops, t("fillBlank"));
}

function renderCall(box: HTMLDivElement, ex: Explain): void {
  if (!S.selected || !S.view || S.view.mode !== "unit") return;
  const s = section(t("operator"));
  const sel = h("select");
  for (const u of S.view.units) sel.append(new Option(`${u.id}(${u.params.map((p) => p.name + ": " + p.ty).join(", ")}) → ${u.result}`, u.id));
  sel.value = ex.callee ?? "";
  sel.addEventListener("change", () => {
    const callee = S.view?.units.find((u) => u.id === sel.value);
    if (!callee) return;
    const args: Record<string, Expr> = {};
    for (const p of callee.params) args[p.name] = { lit: defaultFor(p.ty) };
    const ops: Record<string, unknown>[] = [
      { op: "set-call", block: S.selected as string, unit: callee.id },
      { op: "set-args", block: S.selected as string, args },
    ];
    if (callee.result !== "Unit" && !ex.into) ops.push({ op: "set-into", block: S.selected as string, name: "r" });
    void patch(ops, t("operator"));
  });
  s.append(sel);
  box.append(s);
  const u = S.view.units.find((x) => x.id === ex.callee);
  if (u) {
    const a = section(t("arguments"));
    for (const p of u.params) {
      const f = h("div", "field");
      f.append(h("label", "", `${p.name} : ${p.ty}`));
      const cur = (ex.args ?? {})[p.name] ?? { lit: defaultFor(p.ty) };
      f.append(exprEditor(S.selected, p.name, cur, p.ty, ex.vars ?? {}, 0));
      a.append(f);
    }
    box.append(a);
  }
  renderIntoEditor(box, ex);
}

function renderStruct(box: HTMLDivElement, ex: Explain): void {
  if (!S.selected) return;
  const s = section(t("insertStep"));
  const row = h("div", "btn-row");
  const ins = h("button", "ghost small", ex.kind === "ret" ? t("insertBefore") : t("insertStep"));
  ins.addEventListener("click", () => openInsert({ mode: ex.kind === "ret" ? "before" : "after", block: S.selected as string }));
  row.append(ins);
  const ifb = h("button", "ghost small", t("wrapIf"));
  ifb.addEventListener("click", () => void patch([{ op: "wrap", block: S.selected as string, kind: "if", cond: { lit: false } }], t("wrapIf")));
  row.append(ifb);
  const lb = h("button", "ghost small", t("wrapLoop"));
  lb.addEventListener("click", () => void patch([{ op: "wrap", block: S.selected as string, kind: "loop", cond: { lit: false } }], t("wrapLoop")));
  row.append(lb);
  const cb = h("button", "ghost small", t("wrapCase"));
  cb.addEventListener("click", () => void patch([{ op: "wrap", block: S.selected as string, kind: "case", cond: { lit: 0 }, when: 0 }], t("wrapCase")));
  row.append(cb);
  const dup = h("button", "ghost small", t("duplicateIcon"));
  dup.addEventListener("click", () => {
    const base = (S.selected as string) + "-copy";
    let id = base;
    let n = 2;
    while (S.view?.mode === "unit" && S.view.laidOut.nodes.some((x) => x.block === id)) {
      id = base + "-" + n;
      n += 1;
    }
    void patch([{ op: "duplicate", block: S.selected as string, newId: id }], t("duplicateIcon"));
  });
  row.append(dup);
  const rm = h("button", "ghost small danger", t("remove"));
  rm.addEventListener("click", () => {
    void patch([{ op: "delete", block: S.selected as string }], t("remove"));
  });
  row.append(rm);
  s.append(row);
  box.append(s);
}

function renderLessonChecks(box: HTMLDivElement): void {
  if (!S.view?.task) return;
  const s = section(t("task"));
  const btn = h("button", "primary", t("runChecks"));
  btn.addEventListener("click", () => void runLessonChecks());
  s.append(btn);
  const res = S.lessonResult;
  if (res) {
    const head = h("div", "hint");
    head.textContent = res.pass ? t("checksPassed") : t("checksFailed");
    head.style.color = res.pass ? "var(--ok)" : "var(--bad)";
    s.append(head);
    for (const it of res.items) {
      const row = h("div", "check-row " + (it.pass ? "ok" : "bad"));
      row.append(h("span", "dot"));
      const wrap = h("span");
      wrap.append(h("span", "", `${JSON.stringify(it.args)} → ${showVal(it.got)}`));
      wrap.append(h("span", "why", `${t("expected")} ${showVal(it.expect)} · ${it.pass ? t("pass") : t("fail")}`));
      row.append(wrap);
      s.append(row);
    }
    if (res.reason) for (const d of res.reason) s.append(h("div", "hint", friendlyDiagnostic(d.rule, d.message)));
  }
  box.append(s);
}

async function runLessonChecks(): Promise<void> {
  if (!S.view) return;
  try {
    const r = await call<{ pass: boolean; items: { args: unknown[]; expect: unknown; got: unknown; output: string; status: string; pass: boolean }[]; reason?: Diagnostic[] }>("lesson.check", { id: S.programId });
    S.lessonResult = r;
    renderInspector();
    toast(r.pass ? t("checksPassed") : t("checksFailed"), !r.pass);
  } catch (e) {
    toast(e instanceof ApiErr ? e.message : (e as Error).message, true);
  }
}

/* ------------------------------------------------------------------ run */

async function followRun(): Promise<void> {
  // At L3 the diagram follows the frame that is actually running.
  if (!S.run || S.depth < 3) return;
  const running = S.run.current?.unit;
  if (!running || running === S.unit) return;
  S.unit = running;
  S.selected = null;
  S.explain = null;
  S.needFit = true;
  const top = S.run.frames[S.run.frames.length - 1];
  const u = S.view?.units.find((x) => x.id === running);
  if (top && u) {
    for (const prm of u.params) {
      const raw = top.vars[prm.name];
      if (raw === undefined) continue;
      S.params[prm.name] = typeof raw === "string" ? raw : JSON.stringify(raw);
    }
  }
  await refreshView();
}

function renderRun(): void {
  const status = S.run?.status ?? "idle";
  const chip = qs<HTMLElement>("#runStatus");
  chip.className = "chip " + status;
  chip.textContent = t(status);
  const stack = S.run && S.run.frames.length > 1 ? " · " + S.run.frames.map((f) => f.unit).join(" › ") : "";
  qs<HTMLElement>("#runSteps").textContent = S.run ? `${S.run.steps} ${t("steps")} · ${t("revision")} ${S.run.revision}${stack}` : "";
  const out = qs<HTMLElement>("#output");
  out.setAttribute("data-empty", t("noOutput"));
  const text = S.run ? S.run.output.map((o) => o.text).join("") : "";
  out.textContent = text;
  out.scrollTop = out.scrollHeight;
  qs<HTMLElement>("#result").textContent = S.run && S.run.status === "done" ? `${t("result")} ${showVal(S.run.result)}` : "";

  const vars = qs<HTMLDivElement>("#vars");
  vars.replaceChildren();
  const top = S.run?.frames[S.run.frames.length - 1];
  if (!top) {
    if (S.run && S.run.status === "done") vars.append(h("div", "empty", `${t("done")} · ${t("result")} ${showVal(S.run.result)}`));
    else vars.append(h("div", "empty", t("noRun")));
  } else {
    for (const [k, v] of Object.entries(top.vars)) {
      const row = h("div", "vrow");
      row.append(h("span", "vn", k));
      row.append(h("span", "vv", showVal(v)));
      vars.append(row);
    }
  }

  const params = qs<HTMLDivElement>("#params");
  params.replaceChildren();
  if (!S.view) return;
  const u = S.view.units.find((x) => x.id === S.unit);
  if (u && u.params.length) {
    params.append(h("span", "meta", t("runWith")));
    for (const p of u.params) {
      const label = h("div", "param-row");
      label.append(h("span", "mono", `${p.name}: ${p.ty}`));
      label.append(literalEditor(S.params[p.name] ?? defaultFor(p.ty), p.ty, (v) => {
        S.params[p.name] = v;
        S.run = null;
        S.runId = null;
        renderRun();
      }));
      params.append(label);
    }
  }
  const r = S.run;
  if (r && S.view.hash !== r.hash) {
    chip.className = "chip paused";
    chip.textContent = t("paused") + " · rev " + r.revision;
    chip.title = S.lang === "zh" ? "图已更新：重置后运行新版本" : "The graph changed; reset to run the new revision.";
  }
}

async function ensureRun(): Promise<boolean> {
  if (!S.view) return false;
  if (S.run && S.run.hash === S.view.hash && S.run.status !== "done" && S.run.status !== "error") return true;
  if (!S.view.runnable) {
    const d = S.view.diagnostics[0];
    toast(`${t("notRunnable")}${d ? " · " + d.message : ""}`, true);
    return false;
  }
  try {
    const args = paramValues();
    const r = await call<{ run: string; state: RunState }>("run.start", {
      id: S.programId,
      unit: S.unit,
      args,
    });
    S.runId = r.run;
    S.run = r.state;
    S.runArgs = args;
    return true;
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
    return false;
  }
}

function setBusy(busy: boolean): void {
  S.busy = busy;
  if (!busy) S.cancelRequested = false;
  for (const id of ["#next", "#step25", "#finish", "#reset", "#selfcheck"]) {
    const el = document.querySelector<HTMLButtonElement>(id);
    if (el) el.disabled = busy;
  }
  const cancel = document.querySelector<HTMLButtonElement>("#cancelRun");
  if (cancel) {
    cancel.hidden = !busy;
    cancel.disabled = !busy;
    cancel.textContent = t("stopRun");
  }
}

async function stepRun(n: number): Promise<void> {
  if (S.busy) return;
  if (!(await ensureRun())) return;
  setBusy(true);
  try {
    const r = await call<{ state: RunState; advanced: number }>("run.step", { run: S.runId, n });
    S.run = r.state;
    await followRun();
    renderCanvas();
    renderRun();
    renderInspector();
    saveSessionDebounced();
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  } finally {
    setBusy(false);
  }
}

async function finishRun(): Promise<void> {
  if (S.busy) return;
  if (!(await ensureRun())) return;
  setBusy(true);
  S.cancelRequested = false;
  let remaining = 2_000_000;
  try {
    while (S.run && S.run.status !== "done" && S.run.status !== "error" && !S.cancelRequested) {
      if (remaining <= 0) {
        toast(t("budget"), true);
        break;
      }
      const n = Math.min(20_000, remaining);
      const r = await call<{ state: RunState; advanced: number }>("run.step", { run: S.runId, n });
      S.run = r.state;
      remaining -= Math.max(0, r.advanced);
      await followRun();
      renderCanvas();
      renderRun();
      renderInspector();
      if (r.advanced === 0) break;
    }
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  } finally {
    setBusy(false);
    saveSessionDebounced();
  }
}

function resetRun(): void {
  if (S.busy) return;
  S.run = null;
  S.runId = null;
  S.runArgs = [];
  S.resume = null;
  if (S.session) S.session.lastRun = null;
  renderCanvas();
  renderRun();
  renderResume();
  void call<Session>("session.put", { lastRun: null }).then((s) => {
    S.session = s;
  }).catch(() => undefined);
}

async function resumeRun(): Promise<void> {
  if (!S.resume || S.busy) return;
  const step = S.resume.step;
  const degraded = !!S.resume.degraded;
  const lr = S.session?.lastRun;
  const unit = lr && lr.program === S.programId ? lr.unit : S.unit ?? undefined;
  const args = lr && lr.program === S.programId ? lr.args : paramValues();
  S.resume = null;
  renderResume();
  setBusy(true);
  try {
    const seek = degraded ? 0 : step;
    const r = await call<{ run: string; state: RunState }>("run.start", { id: S.programId, unit, args, seek });
    S.runId = r.run;
    S.run = r.state;
    S.runArgs = args;
    await refreshView();
    await followRun();
    renderCanvas();
    renderRun();
    toast(degraded ? t("resumeChanged") : t("resumeTitle"));
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  } finally {
    setBusy(false);
  }
}

function renderResume(): void {
  const box = qs<HTMLDivElement>("#resumeBox");
  if (!S.resume) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.replaceChildren();
  box.append(h("h3", "", S.resume.degraded ? t("resumeChangedTitle") : t("resumeTitle")));
  box.append(h("p", "", S.resume.degraded ? t("resumeChangedHint", { step: S.resume.step, program: S.programId }) : t("resumeHint", { step: S.resume.step, program: S.programId })));
  const savedNote = S.session?.note?.trim() ?? "";
  if (savedNote) box.append(h("p", "resume-note", `${t("resumeNote")}: ${trunc(savedNote, 120)}`));
  const row = h("div", "row");
  const go = h("button", "primary", t("resumeGo"));
  go.addEventListener("click", () => void resumeRun());
  const over = h("button", "ghost", t("startOver"));
  over.addEventListener("click", () => {
    S.resume = null;
    renderResume();
    resetRun();
  });
  row.append(go, over);
  box.append(row);
}

/* ------------------------------------------------------------------ actions */

async function setDepth(d: number): Promise<void> {
  S.depth = Math.max(0, Math.min(3, d));
  S.needFit = true;
  await refreshView();
  if (S.depth >= 3 && S.run?.current?.unit && S.run.current.unit !== S.unit) await followRun();
  saveSession();
}

async function setUnit(u: string): Promise<void> {
  S.unit = u;
  S.selected = null;
  S.explain = null;
  S.run = null;
  S.runId = null;
  S.runArgs = [];
  S.needFit = true;
  S.params = {};
  initParams();
  await refreshView();
  saveSession();
}

async function setLang(lang: Lang): Promise<void> {
  await loadLang(lang);
  await loadRegistry();
  S.explainCache.clear();
  if (S.view) await refreshView();
  renderAll();
  saveSession();
}

async function patch(ops: Record<string, unknown>[], note: string): Promise<void> {
  try {
    const r = await call<PatchResult>("graph.patch", { id: S.programId, ops, note, author: "human" });
    toast(t("patchApplied", { rev: r.revision, summary: r.diff.summary }));
    S.explainCache.clear();
    await loadPrograms();
    if (S.depth === 0) S.depth = 1;
    await refreshView();
    if (S.selected) await selectIcon(S.selected, true);
    saveSession();
  } catch (e) {
    const msg = e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message;
    toast(t("patchRejected", { message: msg }), true);
  }
}

async function selfcheck(): Promise<void> {
  const btn = qs<HTMLButtonElement>("#selfcheck");
  btn.disabled = true;
  btn.textContent = "…";
  try {
    S.checks = await call<{ ok: boolean; items: SelfCheckItem[] }>("system.selfcheck");
    renderRail();
  } catch (e) {
    toast(e instanceof ApiErr ? e.message : (e as Error).message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = t("runConformance");
  }
}

function saveSession(): void {
  if (!S.session) return;
  const body = {
    program: S.programId,
    unit: S.unit,
    depth: S.depth,
    lang: S.lang,
    note: qs<HTMLTextAreaElement>("#pauseNote").value,
    selected: S.selected,
    gentle: S.calm,
    theme: S.theme,
    lastRun: S.run
      ? { program: S.programId, unit: S.run.unit, args: S.runArgs, step: S.run.steps, status: S.run.status, hash: S.run.hash, replayable: S.view?.replayable ?? false }
      : S.session.lastRun,
  };
  void call<Session>("session.put", body)
    .then((s) => {
      S.session = s;
    })
    .catch(() => undefined);
}

let saveTimer = 0;
function saveSessionDebounced(): void {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveSession, 600);
}

function renderNoteSaved(): void {
  toast(t("noteSaved"));
}

async function undoLast(): Promise<void> {
  try {
    const rec = await call<{ history: HistoryEntry[]; revision: number }>("graph.read", { id: S.programId, lang: S.lang });
    if (rec.history.length < 2) {
      toast(t("nothingToUndo"));
      return;
    }
    const prev = rec.history[rec.history.length - 2];
    if (!prev) return;
    await call("graph.revert", { id: S.programId, revision: prev.rev });
    toast(t("undone"));
    S.explainCache.clear();
    await loadPrograms();
    await refreshView();
    saveSession();
  } catch (err) {
    toast(err instanceof ApiErr ? err.message : (err as Error).message, true);
  }
}

function renderNoteQuick(): void {
  const box = qs<HTMLDivElement>("#noteQuick");
  box.replaceChildren();
  for (const key of ["noteNextExercise", "noteContinue", "noteStuck"] as const) {
    const b = h("button", "ghost small", t(key));
    b.addEventListener("click", () => {
      const note = qs<HTMLTextAreaElement>("#pauseNote");
      note.value = t(key);
      saveSession();
      renderNoteSaved();
    });
    box.append(b);
  }
}

function showImportProject(): void {
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("importProject")));
  body.append(h("p", "hint", t("importProjectHint")));
  const file = h("input");
  file.type = "file";
  file.accept = ".ordpkg,.json,application/json";
  const ff = h("div", "field");
  ff.append(h("label", "", t("importFile")));
  ff.append(file);
  const cf = h("div", "field");
  cf.append(h("label", "", t("conflict")));
  const cs = h("select");
  for (const [val, key] of [["skip", "conflictSkip"], ["rename", "conflictRename"], ["replace", "conflictReplace"]] as [string, string][]) {
    cs.append(new Option(t(key), val));
  }
  cf.append(cs);
  body.append(ff, cf);
  const row = h("div", "btn-row");
  const go = h("button", "primary", t("importProject"));
  go.addEventListener("click", () => {
    const f = file.files?.[0];
    if (!f) {
      toast(t("chooseFile"), true);
      return;
    }
    void (async () => {
      try {
        const text = await f.text();
        let pkg: unknown;
        try {
          pkg = JSON.parse(text) as unknown;
        } catch {
          throw new Error("not valid JSON");
        }
        const res = await call<{ imported: string[]; skipped: string[]; renamed: string[]; replaced: string[] }>("project.import", { package: pkg, conflict: cs.value });
        closeModal();
        await loadPrograms();
        await openProgram(S.programId);
        toast(t("projectImported", { n: res.imported.length, s: res.skipped.length }));
      } catch (e) {
        toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
      }
    })();
  });
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(go, cancel);
  body.append(row);
  qs<HTMLDivElement>("#modal").hidden = false;
}

function showEmbedComponent(): void {
  const others = S.list.filter((p) => !p.derived && p.id !== S.programId);
  if (!others.length) {
    toast(t("chooseProgram"), true);
    return;
  }
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("embedComponent")));
  const cf = h("div", "field");
  cf.append(h("label", "", t("chooseProgram")));
  const ps = h("select");
  for (const p of others) ps.append(new Option(`${pick(p.title)} (${p.id})`, p.id));
  cf.append(ps);
  const nf = h("div", "field");
  nf.append(h("label", "", t("componentId")));
  const idIn = h("input");
  idIn.value = ps.value.replace(/[^a-z0-9-]/gi, "-").toLowerCase() || "component";
  idIn.placeholder = "component";
  nf.append(idIn);
  ps.addEventListener("change", () => {
    idIn.value = ps.value.replace(/[^a-z0-9-]/gi, "-").toLowerCase() || "component";
  });
  body.append(cf, nf);
  const row = h("div", "btn-row");
  const go = h("button", "primary", t("create"));
  go.addEventListener("click", () => {
    const sourceId = ps.value;
    const componentId = idIn.value.trim();
    if (!/^[a-z][a-z0-9-]*$/i.test(componentId)) {
      toast(t("patchRejected", { message: t("componentId") }), true);
      return;
    }
    void (async () => {
      try {
        const rec = await call<{ program: Record<string, unknown>; hash: string; revision: number }>("graph.read", { id: sourceId, lang: S.lang });
        closeModal();
        await patch([{ op: "add-component", componentId, program: rec.program, sourceId, sourceHash: rec.hash, sourceRevision: rec.revision }], t("embedComponent"));
        await loadPrograms();
        await refreshView();
        toast(t("embeddedComponent"));
      } catch (e) {
        toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
      }
    })();
  });
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(go, cancel);
  body.append(row);
  qs<HTMLDivElement>("#modal").hidden = false;
}

async function exportProject(): Promise<void> {
  try {
    const pkg = await call<Record<string, unknown>>("project.export", { title: { en: "ORDAXIS project", zh: "ORDAXIS 项目" } });
    const text = JSON.stringify(pkg, null, 2);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = String(pkg.id ?? "ordaxis-project") + ".ordpkg";
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast(t("projectExported"));
  } catch (e) {
    toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
  }
}

function showHistory(): void {
  void (async () => {
    try {
      const rec = await call<{ history: HistoryEntry[]; revision: number; historyTotal: number; historyOffset: number; historyHasMore: boolean }>("graph.read", { id: S.programId, lang: S.lang, historyLimit: 100 });
      const body = qs<HTMLDivElement>("#modalBody");
      body.replaceChildren();
      body.append(h("h2", "", t("history")));
      const list = h("div", "list");
      const appendEntries = (entries: HistoryEntry[]): void => {
        for (const e of entries.slice().reverse()) {
          const row = h("div", "op-item");
          const head = h("div", "on", `rev ${e.rev} · ${e.author} · ${e.summary}`);
          const meta = h("div", "os", `${e.time.slice(0, 19).replace("T", " ")} · ${e.hash.slice(0, 12)}`);
          const note = h("div", "od", e.note);
          row.append(head, meta, note);
          const btns = h("div", "btn-row");
          if (e.rev !== rec.revision) {
            const btn = h("button", "ghost small", t("revert"));
            btn.addEventListener("click", () => {
              closeModal();
              void (async () => {
                try {
                  await call("graph.revert", { id: S.programId, revision: e.rev });
                  toast(t("reverted"));
                  S.explainCache.clear();
                  await loadPrograms();
                  await refreshView();
                  saveSession();
                } catch (err) {
                  toast(err instanceof ApiErr ? err.message : (err as Error).message, true);
                }
              })();
            });
            btns.append(btn);
            const diffBtn = h("button", "ghost small", t("compareRevision"));
            diffBtn.addEventListener("click", () => {
              void (async () => {
                try {
                  const d = await call<{ summary: string; units: { added: string[]; removed: string[]; changed: string[] }; blocks: { added: string[]; removed: string[]; changed: string[] }; impact: { unit: string; block: string; target: string }[] }>("graph.diff", { id: S.programId, from: e.rev, to: rec.revision });
                  const prev = body.querySelector(".diff-list");
                  if (prev) prev.remove();
                  const box = h("div", "diff-list");
                  box.textContent = d.summary === "no structural change" ? t("diffNoChange") : `${d.summary}${d.impact.length ? "\n" + d.impact.map((x) => `${x.unit}/${x.block} → ${x.target}`).join(" · ") : ""}`;
                  body.insertBefore(box, list);
                } catch (err) {
                  toast(err instanceof ApiErr ? err.message : (err as Error).message, true);
                }
              })();
            });
            btns.append(diffBtn);
          }
          if (btns.childElementCount) row.append(btns);
          list.append(row);
        }
      };
      appendEntries(rec.history);
      body.append(list);
      if (rec.historyHasMore) {
        const more = h("button", "ghost small", t("olderRevisions"));
        let offset = rec.historyOffset + rec.history.length;
        more.addEventListener("click", () => {
          void (async () => {
            try {
              const next = await call<{ history: HistoryEntry[]; historyHasMore: boolean; historyOffset: number }>("graph.read", { id: S.programId, lang: S.lang, historyLimit: 100, historyOffset: offset });
              appendEntries(next.history);
              offset = next.historyOffset + next.history.length;
              if (!next.historyHasMore) more.remove();
            } catch (err) {
              toast(err instanceof ApiErr ? err.message : (err as Error).message, true);
            }
          })();
        });
        body.append(more);
      }
      const close = h("button", "primary", t("close"));
      close.addEventListener("click", closeModal);
      body.append(close);
      qs<HTMLDivElement>("#modal").hidden = false;
    } catch (e) {
      toast(e instanceof ApiErr ? e.message : (e as Error).message, true);
    }
  })();
}

type InsertTarget = {
  mode: "after" | "before" | "into";
  block?: string;
  owner?: string;
  arm?: "then" | "else" | "body" | "case-arm" | "case-else";
  when?: unknown;
};

function renderBranchEditor(box: HTMLDivElement, ex: Explain): void {
  if (!S.selected) return;
  if (ex.kind !== "if" && ex.kind !== "loop" && ex.kind !== "case") return;
  const owner = S.selected;
  const s = section(t("branches"));
  const addRow = (label: string, arm: "then" | "else" | "body" | "case-arm" | "case-else", count: number, when?: unknown): void => {
    const row = h("div", "branch-row");
    row.append(h("span", "", label));
    row.append(h("span", "meta", `${count} ${t("icons")}`));
    const add = h("button", "ghost small", t("addIcon"));
    add.addEventListener("click", () => openInsert({ mode: "into", owner, arm, when }));
    row.append(add);
    s.append(row);
  };
  if (ex.kind === "if") {
    addRow(t("yesArm"), "then", ex.thenCount ?? 0);
    addRow(t("noArm"), "else", ex.elseCount ?? 0);
  } else if (ex.kind === "loop") {
    addRow(t("body"), "body", ex.bodyCount ?? 0);
  } else if (ex.kind === "case") {
    for (const a of ex.arms ?? []) addRow(literalText(a.when, ""), "case-arm", a.count, a.when);
    addRow(t("elseArm"), "case-else", ex.elseCount ?? 0);
  }
  box.append(s);
}

function openInsert(target: InsertTarget): void {
  if (!S.view || S.view.mode !== "unit") return;
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("insertStep")));
  const kindSel = h("select");
  for (const [val, label] of [["action", t("action")], ["call", t("call")], ["return", t("returnIcon")], ["question", t("question")], ["loop", t("loopIcon")], ["case", t("caseIcon")]] as [string, string][]) {
    kindSel.append(new Option(label, val));
  }
  const kindField = h("div", "field");
  kindField.append(h("label", "", t("iconKind")));
  kindField.append(kindSel);
  body.append(kindField);
  const list = h("div", "op-list");
  const insertBlock = async (block: Record<string, unknown>): Promise<void> => {
    closeModal();
    const ops: Record<string, unknown>[] =
      target.mode === "into"
        ? [{ op: "insert-into", owner: target.owner, arm: target.arm, when: target.when, block }]
        : target.mode === "before"
          ? [{ op: "insert-before", unit: S.unit, before: target.block, block }]
          : [{ op: "insert", unit: S.unit, after: target.block, block }];
    await patch(ops, t("insertStep"));
    await selectIcon(String(block.id), true);
  };
  const newId = (): string => "n" + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
  const draw = (): void => {
    list.replaceChildren();
    const kind = kindSel.value;
    if (kind === "action") {
      const search = h("input");
      search.placeholder = t("operator");
      let showAll = false;
      const addGroup = (title: string, ops: RegistryOp[]): void => {
        if (!ops.length) return;
        list.append(h("div", "meta", title));
        for (const o of ops) {
          const b = h("button", "op-item");
          b.append(h("div", "on", opLabel(o)));
          b.append(h("div", "os", `${o.name} · ${o.signature}`));
          b.append(h("div", "od", o.doc));
          b.addEventListener("click", () => {
            rememberOp(o.name);
            const id = newId();
            const args: Record<string, Expr> = {};
            for (const p of o.params) args[p.name] = { lit: defaultFor(p.ty) };
            const block: Record<string, unknown> = { k: "act", id, op: o.name, args };
            if (o.name === "core/set") block.into = "x";
            void insertBlock(block);
          });
          list.append(b);
        }
      };
      const drawOps = (): void => {
        list.replaceChildren();
        list.append(search);
        const q = search.value.trim().toLowerCase();
        const all = sortedOps((x) => x.kind === "effect" && (q === "" || x.name.includes(q) || opLabel(x).toLowerCase().includes(q) || x.doc.toLowerCase().includes(q)));
        if (q) {
          addGroup(t("intentOther"), all);
          return;
        }
        const fav = S.favorites.map((n) => all.find((o) => o.name === n)).filter((o): o is RegistryOp => !!o);
        const rec = S.recents.map((n) => all.find((o) => o.name === n)).filter((o): o is RegistryOp => !!o);
        addGroup(t("intentFavorites"), fav);
        addGroup(t("intentRecent"), rec);
        if (!showAll) {
          addGroup(t("commonOperators"), COMMON_OPS.map((n) => all.find((o) => o.name === n)).filter((o): o is RegistryOp => !!o));
        } else {
          for (const intent of INTENT_ORDER) addGroup(intentTitle(intent), all.filter((o) => intentOf(o) === intent));
        }
        const more = h("button", "ghost small", showAll ? t("commonOperators") : t("showAllOperators"));
        more.addEventListener("click", () => {
          showAll = !showAll;
          drawOps();
        });
        list.append(more);
      };
      search.addEventListener("input", drawOps);
      drawOps();
      body.append(list);
      return;
    }
    if (kind === "call") {
      for (const u of S.view?.units ?? []) {
        const b = h("button", "op-item");
        b.append(h("div", "on", `${u.id}(${u.params.map((x) => x.name + ": " + x.ty).join(", ")}) → ${u.result}`));
        b.append(h("div", "od", pick(u.title)));
        b.addEventListener("click", () => {
          const id = newId();
          const args: Record<string, Expr> = {};
          for (const p of u.params) args[p.name] = { lit: defaultFor(p.ty) };
          const block: Record<string, unknown> = { k: "call", id, unit: u.id, args };
          if (u.result !== "Unit") block.into = "r";
          void insertBlock(block);
        });
        list.append(b);
      }
      body.append(list);
      return;
    }
    if (kind === "return") {
      const u = S.view?.units.find((x) => x.id === S.unit);
      const b = h("button", "op-item");
      b.append(h("div", "on", `${t("returnIcon")} → ${u?.result ?? "Unit"}`));
      b.addEventListener("click", () => {
        const block = { k: "ret", id: newId(), value: { lit: defaultFor(u?.result ?? "Unit") } };
        void insertBlock(block);
      });
      list.append(b);
      body.append(list);
      return;
    }
    const defs: Record<string, { label: string; block: () => Record<string, unknown> }> = {
      question: { label: t("question"), block: () => ({ k: "if", id: newId(), cond: { lit: false }, then: [], else: [] }) },
      loop: { label: t("loopIcon"), block: () => ({ k: "loop", id: newId(), while: { lit: false }, body: [] }) },
      case: { label: t("caseIcon"), block: () => ({ k: "case", id: newId(), on: { lit: 0 }, arms: [], else: [] }) },
    };
    const def = defs[kind];
    if (def) {
      const b = h("button", "op-item");
      b.append(h("div", "on", def.label));
      b.addEventListener("click", () => void insertBlock(def.block()));
      list.append(b);
    }
    body.append(list);
  };
  kindSel.addEventListener("change", draw);
  draw();
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  body.append(cancel);
  qs<HTMLDivElement>("#modal").hidden = false;
}

function typeEditor(current: string, onChange: (ty: string) => void, depth = 0): HTMLElement {
  const wrap = h("div", "type-editor");
  const sel = h("select");
  const base = ["Int", "Text", "Bool", "Record", "Unit", "List", "Any"];
  for (const x of base) sel.append(new Option(x, x));
  const isList = current.startsWith("List");
  let inner = isList ? current.slice(4).trim() : "Text";
  if (inner.startsWith("(") && inner.endsWith(")")) inner = inner.slice(1, -1).trim();
  if (!inner) inner = "Text";
  sel.value = isList ? "List" : base.includes(current) ? current : "Any";
  const innerHost = h("span", "type-inner");
  const emit = (): void => {
    rebuild();
    onChange(sel.value === "List" ? "List " + inner : sel.value);
  };
  const rebuild = (): void => {
    innerHost.replaceChildren();
    if (sel.value === "List" && depth < 4) {
      innerHost.append(h("span", "meta", t("listOf")));
      innerHost.append(typeEditor(inner, (v) => {
        inner = v;
        emit();
      }, depth + 1));
    }
  };
  sel.addEventListener("change", () => {
    if (sel.value === "List") inner = "Text";
    emit();
  });
  wrap.append(sel, innerHost);
  rebuild();
  return wrap;
}

function showUnitEditor(u: UnitSummary | null): void {
  if (!S.view) return;
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", u ? t("editUnit") : t("newUnit")));
  const idf = h("div", "field");
  idf.append(h("label", "", t("unitId")));
  const idIn = h("input");
  idIn.value = u?.id ?? "";
  idIn.disabled = !!u;
  idIn.placeholder = "helper";
  idf.append(idIn);
  const enf = h("div", "field");
  enf.append(h("label", "", t("titleEn")));
  const enIn = h("input");
  enIn.value = u ? u.title.en : "";
  enf.append(enIn);
  const zhf = h("div", "field");
  zhf.append(h("label", "", t("titleZh")));
  const zhIn = h("input");
  zhIn.value = u ? u.title.zh : "";
  zhf.append(zhIn);
  let resultTy = u?.result ?? "Unit";
  const rf = h("div", "field");
  rf.append(h("label", "", t("resultType")));
  const resultHost = h("div", "type-host");
  const drawResult = (): void => {
    resultHost.replaceChildren(typeEditor(resultTy, (v) => {
      resultTy = v;
    }));
  };
  drawResult();
  rf.append(resultHost);
  const params: { name: string; ty: string }[] = u ? u.params.map((p) => ({ name: p.name, ty: p.ty })) : [];
  const pf = h("div", "field");
  pf.append(h("label", "", t("paramsLabel")));
  const paramsHost = h("div", "params-editor");
  const drawParams = (): void => {
    paramsHost.replaceChildren();
    params.forEach((prm, idx) => {
      const row = h("div", "param-edit-row");
      const nameIn = h("input");
      nameIn.value = prm.name;
      nameIn.placeholder = "name";
      nameIn.addEventListener("change", () => {
        prm.name = nameIn.value.trim();
      });
      row.append(nameIn);
      row.append(typeEditor(prm.ty, (v) => {
        prm.ty = v;
      }));
      const rm = h("button", "ghost small danger", "×");
      rm.title = t("remove");
      rm.addEventListener("click", () => {
        params.splice(idx, 1);
        drawParams();
      });
      row.append(rm);
      paramsHost.append(row);
    });
    const add = h("button", "ghost small", t("addParameter"));
    add.addEventListener("click", () => {
      let n = params.length + 1;
      while (params.some((p) => p.name === "p" + n)) n += 1;
      params.push({ name: "p" + n, ty: "Int" });
      drawParams();
    });
    paramsHost.append(add);
  };
  drawParams();
  pf.append(paramsHost);
  body.append(idf, enf, zhf, rf, pf);
  const row = h("div", "btn-row");
  const save = h("button", "primary", u ? t("save") : t("create"));
  save.addEventListener("click", () => {
    const id = (u?.id ?? idIn.value.trim());
    const en = enIn.value.trim() || id;
    const zh = zhIn.value.trim() || en;
    const result = resultTy || "Unit";
    const cleaned = params.filter((p) => p.name.trim());
    if (!/^[a-z][a-z0-9-]*$/i.test(id)) {
      toast(t("patchRejected", { message: "id" }), true);
      return;
    }
    if (cleaned.some((p) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.name))) {
      toast(t("patchRejected", { message: t("paramsLabel") }), true);
      return;
    }
    if (new Set(cleaned.map((p) => p.name)).size !== cleaned.length) {
      toast(t("patchRejected", { message: t("paramsLabel") }), true);
      return;
    }
    const ops: Record<string, unknown>[] = u
      ? [
          { op: "set-title", unit: id, title: { en, zh } },
          { op: "set-params", unit: id, params: cleaned },
          { op: "set-result", unit: id, result },
        ]
      : [
          {
            op: "add-unit",
            unit: {
              id,
              title: { en, zh },
              params: cleaned,
              result,
              body: [{ k: "ret", id: "ret-" + id + "-" + Date.now().toString(36), value: { lit: defaultFor(result) } }],
            },
          },
        ];
    closeModal();
    void (async () => {
      if (u && result !== u.result) {
        try {
          const rec = await call<{ program: { units: { id: string; body: unknown[] }[] } }>("graph.read", { id: S.programId, lang: S.lang });
          const pu = rec.program.units.find((x) => x.id === id);
          const walk = (seq: unknown[]): void => {
            for (const item of seq) {
              if (!item || typeof item !== "object") continue;
              const b = item as Record<string, unknown>;
              if (b.k === "ret" && b.value && typeof b.value === "object" && "lit" in (b.value as Record<string, unknown>)) {
                const val = (b.value as { lit: unknown }).lit;
                if (val === null && result !== "Unit") ops.push({ op: "set-ret", block: String(b.id), expr: { lit: defaultFor(result) } });
              }
              for (const key of ["then", "else", "body"]) {
                if (Array.isArray(b[key])) walk(b[key] as unknown[]);
              }
              if (Array.isArray(b.arms)) {
                for (const arm of b.arms) {
                  if (arm && typeof arm === "object" && Array.isArray((arm as Record<string, unknown>).body)) walk((arm as Record<string, unknown>).body as unknown[]);
                }
              }
            }
          };
          if (pu) walk(pu.body);
        } catch {
          /* the patch validation will report any remaining mismatch */
        }
      }
      await patch(ops, u ? t("editUnit") : t("newUnit"));
      if (!u && S.programId) await openProgram(S.programId, { unit: id });
    })();
  });
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(save, cancel);
  body.append(row);
  qs<HTMLDivElement>("#modal").hidden = false;
  if (!u) idIn.focus();
}

function showNewProgram(): void {
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("newProgramTitle")));
  const idf = h("div", "field");
  idf.append(h("label", "", t("idLabel")));
  const idIn = h("input");
  idIn.placeholder = "my-program";
  idf.append(idIn);
  const tf = h("div", "field");
  tf.append(h("label", "", t("titleEn")));
  const tIn = h("input");
  tf.append(tIn);
  const zf = h("div", "field");
  zf.append(h("label", "", t("titleZh")));
  const zIn = h("input");
  zf.append(zIn);
  body.append(idf, tf, zf);
  const row = h("div", "btn-row");
  const create = h("button", "primary", t("create"));
  create.addEventListener("click", () => {
    const id = idIn.value.trim();
    if (!id) return;
    const en = tIn.value.trim() || id;
    const zh = zIn.value.trim() || en;
    void (async () => {
      try {
        await call("graph.create", { id, title: { en, zh } });
        closeModal();
        await loadPrograms();
        await openProgram(id);
      } catch (e) {
        toast(e instanceof ApiErr ? (S.lang === "zh" ? e.zh : e.message) : (e as Error).message, true);
      }
    })();
  });
  const cancel = h("button", "ghost", t("cancel"));
  cancel.addEventListener("click", closeModal);
  row.append(create, cancel);
  body.append(row);
  qs<HTMLDivElement>("#modal").hidden = false;
  idIn.focus();
}

function showHelp(): void {
  const body = qs<HTMLDivElement>("#modalBody");
  body.replaceChildren();
  body.append(h("h2", "", t("helpTitle")));
  const ul = h("ul");
  for (const k of ["helpKeys", "helpDepth", "helpCalm", "helpTheme", "helpInvariant", "helpLessons", "helpMCP"]) ul.append(h("li", "", t(k)));
  body.append(ul);
  const p = h("p", "hint", t("whatText"));
  body.append(p);
  const close = h("button", "primary", t("closeHelp"));
  close.addEventListener("click", closeModal);
  body.append(close);
  qs<HTMLDivElement>("#modal").hidden = false;
}

function closeModal(): void {
  qs<HTMLDivElement>("#modal").hidden = true;
}

/* ------------------------------------------------------------------ wiring */

function wire(): void {
  qs<HTMLButtonElement>("#next").addEventListener("click", () => void stepRun(1));
  qs<HTMLButtonElement>("#step25").addEventListener("click", () => void stepRun(25));
  qs<HTMLButtonElement>("#finish").addEventListener("click", () => void finishRun());
  qs<HTMLButtonElement>("#reset").addEventListener("click", () => resetRun());
  qs<HTMLButtonElement>("#cancelRun").addEventListener("click", () => {
    S.cancelRequested = true;
  });
  qs<HTMLButtonElement>("#selfcheck").addEventListener("click", () => void selfcheck());
  qs<HTMLButtonElement>("#help").addEventListener("click", showHelp);
  qs<HTMLButtonElement>("#fontToggle").addEventListener("click", () => {
    S.largeText = !S.largeText;
    document.body.classList.toggle("big-text", S.largeText);
    savePrefs();
    renderChrome();
  });
  qs<HTMLButtonElement>("#calmToggle").addEventListener("click", () => {
    S.calm = !S.calm;
    document.body.classList.toggle("gentle", S.calm);
    savePrefs();
    renderChrome();
    if (S.calm && S.depth !== 1) void setDepth(1);
    else saveSession();
    toast(S.calm ? t("calmEnabled") : t("calmDisabled"));
  });
  qs<HTMLButtonElement>("#focus").addEventListener("click", () => {
    S.focus = !S.focus;
    document.body.classList.toggle("focus", S.focus);
    renderChrome();
  });
  qs<HTMLSelectElement>("#lang").addEventListener("change", () => void setLang(qs<HTMLSelectElement>("#lang").value === "zh" ? "zh" : "en"));
  qs<HTMLSelectElement>("#theme").addEventListener("change", () => {
    const value = qs<HTMLSelectElement>("#theme").value as Theme;
    void setTheme(value);
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>("#depth button")) {
    b.addEventListener("click", () => void setDepth(Number(b.dataset.depth ?? 1)));
  }
  qs<HTMLButtonElement>("#saveNote").addEventListener("click", () => {
    saveSession();
    renderNoteSaved();
  });
  qs<HTMLTextAreaElement>("#pauseNote").addEventListener("blur", () => saveSessionDebounced());
  qs<HTMLButtonElement>("#zoomIn").addEventListener("click", () => {
    const apply = (): void => {
      const world = document.querySelector(".world");
      if (world) world.setAttribute("transform", `translate(${S.pan.x} ${S.pan.y}) scale(${S.zoom})`);
    };
    zoomAt(window.innerWidth / 2, window.innerHeight / 2, 1.15, apply);
  });
  qs<HTMLButtonElement>("#zoomOut").addEventListener("click", () => {
    const apply = (): void => {
      const world = document.querySelector(".world");
      if (world) world.setAttribute("transform", `translate(${S.pan.x} ${S.pan.y}) scale(${S.zoom})`);
    };
    zoomAt(window.innerWidth / 2, window.innerHeight / 2, 1 / 1.15, apply);
  });
  qs<HTMLButtonElement>("#zoomFit").addEventListener("click", () => {
    if (!S.view) return;
    const w = S.view.mode === "overview" ? S.view.overview.width : S.view.laidOut.width;
    const hh = S.view.mode === "overview" ? S.view.overview.height : S.view.laidOut.height;
    fit(w, hh);
    const world = document.querySelector(".world");
    if (world) world.setAttribute("transform", `translate(${S.pan.x} ${S.pan.y}) scale(${S.zoom})`);
  });
  qs<HTMLDivElement>("#modal").addEventListener("click", (ev) => {
    if (ev.target === qs<HTMLDivElement>("#modal")) closeModal();
  });
  document.addEventListener("keydown", (ev) => {
    const tgt = ev.target as HTMLElement;
    if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT")) return;
    if (ev.key === "Escape") {
      if (!qs<HTMLDivElement>("#modal").hidden) closeModal();
      else if (S.selected) clearSelection();
      return;
    }
    if (!qs<HTMLDivElement>("#modal").hidden) return;
    const k = ev.key.toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && k === "z") {
      ev.preventDefault();
      void undoLast();
      return;
    }
    if (k === "n") void stepRun(1);
    else if (k === "f") void finishRun();
    else if (k === "r") resetRun();
    else if (k === "g") qs<HTMLButtonElement>("#focus").click();
    else if (k === "c") qs<HTMLButtonElement>("#calmToggle").click();
    else if (k === "l") void setLang(S.lang === "en" ? "zh" : "en");
    else if (k === "t") {
      const order: Theme[] = ["minimal", "dark", "system", "contrast"];
      const next = order[(order.indexOf(S.theme) + 1) % order.length] as Theme;
      void setTheme(next);
    }
    else if (ev.key === "?") showHelp();
    else if (/^[0-3]$/.test(ev.key)) void setDepth(Number(ev.key));
    else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      if (!S.view || S.view.mode !== "unit") return;
      const blocks = S.view.laidOut.nodes.filter((n) => n.block).slice().sort((a, b) => a.y - b.y || a.x - b.x);
      const i = blocks.findIndex((n) => n.block === S.selected);
      const next = ev.key === "ArrowDown" ? blocks[Math.min(blocks.length - 1, i + 1)] : blocks[Math.max(0, i - 1)];
      if (next?.block) void selectIcon(next.block);
      ev.preventDefault();
    }
  });
}

function watchEvents(): void {
  try {
    const es = new EventSource("/api/events");
    window.addEventListener("pagehide", () => {
      try {
        es.close();
      } catch {
        /* already closed */
      }
    });
    es.addEventListener("message", (ev) => {
      const msg = JSON.parse((ev as MessageEvent).data as string) as { type: string; id: string; revision?: number; author?: string };
      if (msg.type === "revision" && msg.id === S.programId) {
        if (msg.author === "graph") toast(t("patched"));
        else if (msg.author === "agent") toast(t("agentEdit", { author: msg.author ?? "?", rev: msg.revision ?? 0 }));
        void (async () => {
          await loadPrograms();
          if (S.depth === 0) S.depth = 1;
          await refreshView();
          if (S.selected) await selectIcon(S.selected, true);
        })();
      } else if (msg.type === "deleted") {
        if (msg.id === S.programId) {
          toast(t("deletedElsewhere"));
          void (async () => {
            await loadPrograms();
            const next = S.list.find((p) => !p.derived);
            if (next) await openProgram(next.id);
            else window.location.reload();
          })();
        } else {
          void loadPrograms();
        }
      }
    });
  } catch {
    /* the workspace still works without live updates */
  }
}

function fatal(e: unknown): void {
  const el = document.getElementById("canvas");
  const msg = e instanceof Error ? e.stack ?? e.message : String(e);
  if (el) {
    el.textContent = "ORDAXIS could not render: " + msg;
    el.setAttribute("style", "padding:20px;font-family:monospace;font-size:12px;white-space:pre-wrap;color:#7a4a40");
  }
  // Kept in the page so a headless check can see it.
  document.body.dataset.error = msg.slice(0, 500);
}
window.addEventListener("error", (ev) => fatal(ev.error ?? ev.message));
window.addEventListener("unhandledrejection", (ev) => fatal(ev.reason));

void boot().catch(fatal);
