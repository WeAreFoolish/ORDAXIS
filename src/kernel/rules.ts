// The named rules of the system. One table, three consumers: the checker
// (which discharges each rule), the self-model (which describes them), and the
// inspector (which shows the rule under an icon).

export interface RuleDef {
  id: string;
  kind: "structure" | "type" | "runtime";
  en: string;
  zh: string;
}

export const WF_RULES: RuleDef[] = [
  { id: "W1", kind: "structure", en: "unit ids are distinct and the entry unit exists", zh: "过程名互不相同，且入口过程存在" },
  { id: "W2", kind: "structure", en: "icon ids are unique across the program", zh: "图标编号在整个程序中唯一" },
  { id: "W3", kind: "structure", en: "every unit body contains at least one icon", zh: "每个过程体至少包含一个图标" },
  { id: "W4", kind: "structure", en: "an end icon is the last icon of its sequence", zh: "结束图标是其序列中的最后一个图标" },
  { id: "W5", kind: "structure", en: "every path reaches an end icon or provably diverges", zh: "每条路径都到达结束图标，或可证明其发散" },
  { id: "W6", kind: "structure", en: "every named operator exists and appears in the right position", zh: "引用的算子存在，且出现在正确的位置" },
  { id: "W7", kind: "structure", en: "every call resolves, matches its callee and binds its result", zh: "每个调用可解析、实参与形参匹配并正确绑定结果" },
  { id: "W8", kind: "type", en: "every expression is well typed by unification", zh: "每个表达式都通过合一而良类型" },
  { id: "W9", kind: "type", en: "a name is bound before use on every path", zh: "名字在每条路径上使用前均已绑定" },
  { id: "W10", kind: "type", en: "case arms have distinct literals of the scrutinee's type", zh: "分支字面量互不相同且与受检值同类型" },
  { id: "W11", kind: "type", en: "no unfilled blanks remain (a draft is not runnable)", zh: "没有未填写的空白（草稿不可运行）" },
];

export const T_RULES: RuleDef[] = [
  { id: "T-LIT", kind: "type", en: "a literal has the type of its value", zh: "字面量的类型即其值的类型" },
  { id: "T-VAR", kind: "type", en: "a name has the type bound in the environment", zh: "名字的类型即环境中绑定的类型" },
  { id: "T-OP", kind: "type", en: "operator parameters unify with arguments; the result is substituted", zh: "算子形参与实参合一，结果代换后即为表达式类型" },
  { id: "T-OPT", kind: "runtime", en: "constant folding evaluates a pure operator by its law only when every argument is a literal; a faulting expression is left intact", zh: "常量折叠只对全部实参均为字面量的纯算子按其定律求值；可能出错的表达式保持原样" },
];

export const MACHINE_STEPS: { id: string; en: string; zh: string }[] = [
  { id: "m1", en: "select the cursor icon of the running frame", zh: "选取当前运行帧的游标图标" },
  { id: "m2", en: "decode the icon into an operator and typed arguments", zh: "把图标解码为算子与带类型的实参" },
  { id: "m3", en: "evaluate pure expressions under the frame environment", zh: "在帧环境下求值纯表达式" },
  { id: "m4", en: "apply the effect, if the icon has one", zh: "若图标有副作用则施加该副作用" },
  { id: "m5", en: "advance the cursor along the icon's outgoing port", zh: "沿图标的出端口推进游标" },
  { id: "m6", en: "record the observation (trace, counts, values)", zh: "记录观测（轨迹、计数、值）" },
];


export interface MethodDef {
  name: string;
  en: string;
  zh: string;
  agent: boolean;
}

/** The one dispatcher shared by the workspace, the CLI and MCP. */
export const API_METHODS: MethodDef[] = [
  { name: "system.info", en: "version, platform, languages and data location", zh: "版本、平台、语言与数据位置", agent: true },
  { name: "system.kernel", en: "live kernel tables (values, kinds, rules, operators, cycle)", zh: "实时内核表（值、图标种类、规则、算子、周期）", agent: true },
  { name: "system.selfcheck", en: "run the conformance suite against the live system", zh: "对实时系统运行一致性检查", agent: true },
  { name: "system.registry", en: "the operator registry with signatures", zh: "带签名的算子注册表", agent: true },
  { name: "graph.list", en: "list programs and revisions", zh: "列出程序与版本", agent: true },
  { name: "graph.read", en: "read the authoritative graph", zh: "读取权威图", agent: true },
  { name: "graph.layout", en: "derive the DRAKON drawing of one unit", zh: "推导一个过程的 DRAKON 图形", agent: true },
  { name: "graph.view", en: "progressive observation payload at depth L0–L3", zh: "L0–L3 的渐进式观测载荷", agent: true },
  { name: "graph.explain", en: "the rule, types and signature under one icon", zh: "一个图标所遵循的规则、类型与签名", agent: true },
  { name: "graph.validate", en: "check a program (or a candidate program)", zh: "检查一个程序（或候选程序）", agent: true },
  { name: "graph.optimize", en: "traceable mathematics-based optimization of a program", zh: "基于数学定义、可追踪的程序优化", agent: true },
  { name: "graph.patch", en: "apply validated, atomic graph edits", zh: "应用经过校验的原子图编辑", agent: true },
  { name: "graph.revert", en: "restore an earlier revision", zh: "恢复到较早的版本", agent: true },
  { name: "graph.delete", en: "delete a program and its revisions/session references (requires confirm:true; optional trash)", zh: "删除程序及其版本/会话引用（需 confirm:true；可选移入回收站）", agent: true },
  { name: "graph.create", en: "create an empty program", zh: "新建空程序", agent: true },
  { name: "graph.diff", en: "structural diff and call-site impact between revisions", zh: "两个版本之间的结构差异与调用点影响", agent: true },
  { name: "graph.rename", en: "rename a program id and/or title", zh: "重命名程序编号和/或标题", agent: true },
  { name: "project.info", en: "project id, title and version metadata", zh: "项目编号、标题与版本信息", agent: true },
  { name: "project.search", en: "search programs, units, icons and expressions across the project", zh: "在整个项目中搜索程序、过程、图标与表达式", agent: true },
  { name: "project.refactor", en: "preview or apply project-wide unit/variable renames", zh: "预览或应用跨项目的单元/变量重命名", agent: true },
  { name: "project.export", en: "export a portable project package with revisions", zh: "导出包含版本历史的可移植项目包", agent: true },
  { name: "project.import", en: "import a project package into the store", zh: "把项目包导入存储", agent: true },
  { name: "run.start", en: "start a run", zh: "开始运行", agent: true },
  { name: "run.step", en: "advance a run by steps and observe", zh: "推进运行并观测", agent: true },
  { name: "run.finish", en: "run to completion within a budget", zh: "在预算内运行至结束", agent: true },
  { name: "run.state", en: "current state, values and trace of a run", zh: "运行的当前状态、值与轨迹", agent: true },
  { name: "lesson.list", en: "algorithm-assignment exercises", zh: "算法答题练习", agent: true },
  { name: "lesson.check", en: "grade an exercise by running its checks", zh: "运行检查以评定练习", agent: true },
  { name: "session.get", en: "restore the human's working position", zh: "恢复人的工作位置", agent: true },
  { name: "session.put", en: "save the human's working position", zh: "保存人的工作位置", agent: true },
];

export const METHOD_NAMES: string[] = API_METHODS.map((m) => m.name);

export type Theme = "minimal" | "dark" | "system" | "contrast";
export const THEMES: Theme[] = ["minimal", "dark", "system", "contrast"];
export function isTheme(v: unknown): v is Theme {
  return typeof v === "string" && (THEMES as string[]).includes(v);
}

export const SPEC_NOTES: { id: string; en: string; zh: string }[] = [
  {
    id: "vision",
    en: "V5.4.2 positioning: idea = algorithm immediately; intuitive graph editing replaces low-velocity text coding and simplifies project creation, maintenance and large-scale refactoring.",
    zh: "V5.4.2 定位：让“想法 = 算法”即时落地；用直观的图编辑替代低效的文本编码，简化项目创建、维护与大规模重构。",
  },
  {
    id: "social-good",
    en: "Social-good initiative: a tailor-made path for people with bipolar disorder; reduce cognitive and interaction burden, support manageable segments, and make interrupted work easy to resume.",
    zh: "社会公益使命：为躁郁症人群提供量身定制的编程路径；降低认知与交互负担，支持分段工作，并让中断的工作易于恢复。",
  },
];

export function specTable(): { id: string; en: string; zh: string }[] {
  return [
    ...characteristicTable().map((c) => ({ id: String(c.n), en: c.en, zh: c.zh })),
    ...SPEC_NOTES,
  ];
}

export function characteristicTable(): { n: number; en: string; zh: string }[] {
  return [
    { n: 1, en: "algorithm-assignment-style visual graph programming", zh: "答题式可视化图形编程" },
    { n: 2, en: "mathematics-native", zh: "数学原生" },
    { n: 3, en: "progressive observability", zh: "渐进式可观测性" },
    { n: 4, en: "Turing completeness", zh: "图灵完备" },
    { n: 5, en: "visual self-representation and live self-modification", zh: "图形化自描述与实时自修改" },
    { n: 6, en: "human–agent collaboration", zh: "人机协同" },
    { n: 7, en: "controlled TypeScript base", zh: "受控 TypeScript 基础" },
    { n: 8, en: "graph-native design and unified semantics", zh: "图形原生与统一语义" },
    { n: 9, en: "Debian-only", zh: "仅支持 Debian" },
    { n: 10, en: "bipolar-friendly", zh: "躁郁症友好" },
  ];
}

export type Lang = "en" | "zh";


/** The nine node kinds of the explicit control-flow graph, with their ports. */
export const KIND_TABLE: { kind: string; ports: string[]; en: string; zh: string }[] = [
  { kind: "begin", ports: ["next"], en: "entry of a unit", zh: "过程的入口" },
  { kind: "end", ports: [], en: "shared exit of a unit", zh: "过程共享的出口" },
  { kind: "act", ports: ["next"], en: "action: one operator and its arguments", zh: "动作：一个算子及其实参" },
  { kind: "call", ports: ["next"], en: "call: enter another unit", zh: "调用：进入另一个过程" },
  { kind: "question", ports: ["yes", "no"], en: "two-way decision", zh: "两路判断" },
  { kind: "case", ports: ["case:…", "else"], en: "multi-way decision on literal values", zh: "按字面量分多路" },
  { kind: "loopHead", ports: ["body", "exit"], en: "loop test; body or exit", zh: "循环测试；进入循环体或退出" },
  { kind: "loopEnd", ports: ["back"], en: "loop return", zh: "循环返回" },
  { kind: "ret", ports: [], en: "end icon: deliver the unit result", zh: "结束图标：交付过程结果" },
];

export const VALUE_TABLE: { name: string; en: string; zh: string }[] = [
  { name: "Unit", en: "exactly one value, ·", zh: "恰有一个值 ·" },
  { name: "Bool", en: "true or false", zh: "真或假" },
  { name: "Int", en: "arbitrary-precision integer", zh: "任意精度整数" },
  { name: "Text", en: "UTF-8 text", zh: "UTF-8 文本" },
  { name: "List", en: "homogeneous list (mathematically unbounded; runtime budgeted)", zh: "齐次列表（数学上无界；运行时受预算约束）" },
  { name: "Record", en: "finite map from text keys to values", zh: "从文本键到值的有限映射" },
];
